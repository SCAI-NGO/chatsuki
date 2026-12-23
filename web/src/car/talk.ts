// SPDX-License-Identifier: AGPL-3.0-or-later
import { stripTeal } from "@chatsuki/voice";
import { pathTo } from "../chats/chat";
import type { Persona } from "../personas/persona";
import { rewrite, send, stopAnswer, tryAgain, useChats } from "../state/chats";
import { stillUsed } from "../state/vault";
import type { Spoken } from "../voice/cutter";
import { dropDictation } from "../voice/dictation";
import { endLive } from "../voice/live";
import { type Microphone, openMicrophone } from "../voice/microphone";
import { outputAnalyser, wakeOutput } from "../voice/output";
import { useSpeech, wordsOf, wordStream } from "../voice/services";
import { pauseSpeaking, resumeSpeaking, speakAlong, stopSpeaking, tryPieceAgain, useSpeaking } from "../voice/speaking";
import { useCarSettings } from "./settings";
import { playSign } from "./signs";
import { tuning } from "./tuning";
import { type Sign, Turns } from "./turns";

/** The app's own analysers are made for a few bars. This one hangs behind them and sees more, and without delay. */
class Ear {
  private from: AnalyserNode | undefined;
  private own: AnalyserNode | null = null;

  behind(from: AnalyserNode | undefined): AnalyserNode | null {
    if (from === this.from) return this.own;
    this.leave();
    this.from = from;
    if (!from) return null;
    this.own = from.context.createAnalyser();
    this.own.fftSize = 2048;
    this.own.smoothingTimeConstant = 0;
    from.connect(this.own);
    return this.own;
  }

  leave(): void {
    if (this.own) this.from?.disconnect(this.own);
    this.own = null;
    this.from = undefined;
  }
}

/** The sound, and where the service can stream, the words that came while it was said. */
type Piece = Pick<Spoken, "pcm" | "words">;

/** One conversation without hands: the turns, tied to the microphone, the chat and the persona's voice. */
export interface Talk {
  turns: Turns<Piece>;
  /** Call it in a tap: the browser lets nothing sound before one. */
  start(): void;
  leave(): void;
  mine(): AnalyserNode | null;
  theirs(): AnalyserNode | null;
}

export function talkIn(chatId: string, persona: () => Persona, changed: () => void): Talk {
  let microphone: Microphone | undefined;
  let opening: AbortController | undefined;
  let signs: AudioContext | undefined;
  const [mine, theirs] = [new Ear(), new Ear()];

  /** Counts the replies: what an earlier one still reports is nobody's business any more. */
  let reply = 0;
  let writing: Promise<void> = Promise.resolve();
  let held = false;
  let started = false;
  let stopWatching = () => {};

  const messages = () => {
    const { chats, begun, messages } = useChats.getState();
    const chat = chats.find((c) => c.id === chatId) ?? [...begun.values()].find((c) => c.id === chatId);
    return pathTo(messages, chat?.tip ?? null);
  };

  /** Has the chat write a reply and the voice read it while it comes, and tells the turns what becomes of it. */
  const answer = (write: () => Promise<void>) => {
    const own = ++reply;
    const before = writing;
    // It may have been withdrawn before there was anything to stop.
    stopAnswer(chatId);
    stopWatching();
    started = held = false;
    let failures = 0;
    writing = before.then(async () => {
      if (own !== reply) return;
      const unwatch = useSpeaking.subscribe(({ chat, phase }, was) => {
        if (own !== reply || chat !== chatId || phase === was.phase) return;
        if (phase === "playing") {
          started = true;
          if (held) pauseSpeaking();
          else turns.sound();
        } else if (phase === "failed") {
          // Once by itself: it may be a tunnel.
          if (failures++ === 0) setTimeout(() => own === reply && tryPieceAgain(), 1_500);
          else turns.failed();
        }
      });
      stopWatching = unwatch;
      void speakAlong(chatId).then(() => {
        unwatch();
        if (own !== reply) return;
        if (useChats.getState().failed.has(chatId)) turns.failed();
        else turns.finished();
      });
      await write();
    });
  };

  const ports = {
    open() {
      opening = new AbortController();
      const { signal } = opening;
      openMicrophone(
        {
          mode: "speech",
          sensitivity: useSpeech.getState().settings.sensitivity,
          pauseMs: tuning.turns.breath,
          onStart: () => turns.started(),
          words: wordStream(),
          onEnd: (spoken) => turns.closed(spoken),
          onMisfire: () => turns.misfired(),
          onLost: () => {
            microphone = undefined;
            turns.lost();
          },
        },
        signal,
      ).then(
        (m) => {
          if (signal.aborted) m.close(true);
          else microphone = m;
          changed();
        },
        () => signal.aborted || turns.lost(),
      );
    },
    close() {
      opening?.abort();
      microphone?.close(true);
      microphone = undefined;
      mine.leave();
    },
    flush() {
      const { phase } = turns.state;
      microphone?.close();
      microphone = undefined;
      mine.leave();
      // Nothing came of it: it was a noise.
      if (turns.state.phase === phase) turns.misfired();
      ports.open();
    },
    transcribe: wordsOf,
    say(text: string, again: boolean) {
      answer(async () => {
        const last = again ? messages().findLast((m) => m.by === "user") : undefined;
        await (last ? rewrite(last.id, persona(), text) : send(chatId, persona(), text));
      });
    },
    retry() {
      // The reply is there and only its sound is missing.
      if (useSpeaking.getState().chat === chatId && useSpeaking.getState().phase === "failed") tryPieceAgain();
      else answer(() => tryAgain(chatId, persona()));
    },
    hold() {
      held = true;
      if (started) pauseSpeaking();
    },
    go() {
      held = false;
      if (started) resumeSpeaking();
    },
    quiet() {
      reply++;
      stopWatching();
      stopSpeaking();
    },
    withdraw() {
      ports.quiet();
      stopAnswer(chatId);
    },
    spoken: () => stripTeal(useChats.getState().coming.get(chatId)?.text ?? messages().findLast((m) => m.by === "persona")?.text ?? ""),
    sign(kind: Sign) {
      if (signs && useCarSettings.getState().signs) playSign(signs, signs.destination, kind, tuning.signs);
    },
  };

  const turns = new Turns<Piece>(
    ports,
    () => {
      const { pause, mayBarge } = useCarSettings.getState();
      return { ...tuning.turns, pause, mayBarge };
    },
    () => {
      // Nobody touches the screen, but somebody is using the app: the lock has to know.
      stillUsed();
      changed();
    },
  );

  return {
    turns,
    start() {
      // One conversation at a time: the chat may have been speaking or listening.
      endLive();
      dropDictation();
      stopSpeaking();
      wakeOutput();
      signs ??= new AudioContext();
      void signs.resume().catch(() => {});
      turns.start();
    },
    leave() {
      turns.leave();
      theirs.leave();
      void signs?.close().catch(() => {});
      signs = undefined;
    },
    mine: () => mine.behind(microphone?.analyser),
    theirs: () => theirs.behind(outputAnalyser()),
  };
}
