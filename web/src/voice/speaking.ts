// SPDX-License-Identifier: AGPL-3.0-or-later
import { speak, SpeechError } from "@chatsuki/voice";
import { create } from "zustand";
import type { Message } from "../chats/chat";
import type { Step } from "../chats/step";
import type { Persona } from "../personas/persona";
import { chatOf, useChats } from "../state/chats";
import { showersIn } from "../shower/find";
import { rain } from "../shower/rain";
import { useData } from "../state/data";
import { VoiceGone, type VoiceFailure, voiceFailure } from "./failure";
import { pauseOutput, play, resumeOutput, UnreadableSound, wakeOutput } from "./output";
import { type SpeechSegment, segmentsOf } from "./segments";
import { listOf, type Speaking, useSpeech, voiceOf, type Voices } from "./services";
import { holdScreen, letScreen } from "./wakeLock";

interface Reading {
  /** The message that is read; while an answer comes, the one it will be. */
  message: string | null;
  chat: string | null;
  /** "loading": the sound isn't there yet. "waiting": what is there has been read, and more is being written. "failed": it stopped at one piece and waits to be told what to do. */
  phase: "idle" | "loading" | "playing" | "paused" | "waiting" | "failed";
  failure: VoiceFailure | null;
  /** How many pieces the service didn't want to read. */
  skipped: number;
}
const idle: Reading = { message: null, chat: null, phase: "idle", failure: null, skipped: 0 };
export const useSpeaking = create<Reading>(() => idle);

/** What is to be read, as far as it is there. Null: nothing will come. */
interface Text {
  id: string | null;
  text: string;
  steps: readonly Step[];
  done: boolean;
}

interface Run {
  stop: AbortController;
  paused: boolean;
  /** What goes on underneath a pause. */
  phase: Reading["phase"];
  /** Set while it waits after a failure. */
  decide?: (what: "again" | "skip") => void;
}
let run: Run | undefined;

const show = (mine: Run, change: Partial<Reading>) => {
  if (run !== mine) return;
  if (change.phase) mine.phase = change.phase;
  useSpeaking.setState({ ...change, phase: mine.paused && mine.phase !== "failed" ? "paused" : mine.phase });
};

// What was spoken once is heard again without asking. In memory only: nothing that was said is written to the disk.
const sounds = new Map<string, Blob>();
const mostBytes = 40_000_000;
function keep(name: string, sound: Blob): void {
  sounds.set(name, sound);
  let size = [...sounds.values()].reduce((sum, s) => sum + s.size, 0);
  for (const [old, s] of sounds) {
    if (size <= mostBytes) break;
    sounds.delete(old);
    size -= s.size;
  }
}

const nameOf = ({ speaker, voice }: Speaking, text: string) => JSON.stringify([speaker.id, voice, text]);

async function soundOf(who: Speaking, text: string, signal: AbortSignal, anew = false): Promise<Blob> {
  const name = nameOf(who, text);
  const before = sounds.get(name);
  if (before && !anew) return before;
  const ask = async () => {
    // A voice that a service took away, or that must not be offered, isn't used because an old setting names it.
    if (!(await listOf(who.speaker)).voices.some((v) => v.id === who.voice)) throw new VoiceGone();
    return speak(who.speaker, who.access, who.voice, text, signal);
  };
  let sound: Blob;
  try {
    sound = await ask();
  } catch (e) {
    if (signal.aborted || !(e instanceof SpeechError) || (e.trouble !== "busy" && e.trouble !== "unreachable")) throw e;
    await wait(1000, signal);
    sound = await ask();
  }
  keep(name, sound);
  return sound;
}

const wait = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => (clearTimeout(timer), resolve()), { once: true });
  });
/** Settled when the chats change, or it is over. */
const nextChange = (signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const end = useChats.subscribe(() => done());
    const done = () => {
      end();
      signal.removeEventListener("abort", done);
      resolve();
    };
    signal.addEventListener("abort", done, { once: true });
  });

/** Reads to the end of a text that may still be growing. */
async function read(mine: Run, persona: Voices & Pick<Persona, "roleplay">, source: () => Text | null): Promise<void> {
  const { signal } = mine.stop;
  const { reading } = useSpeech.getState().settings;
  /** The piece that is loaded while the one before it is heard. */
  let ahead: { at: number; sound: Promise<Blob> } | undefined;
  const load = (piece: SpeechSegment, anew = false) => {
    const who = voiceOf(persona, piece.voice);
    return who ? soundOf(who, piece.spokenText, signal, anew) : Promise.reject(new VoiceGone());
  };
  let fallen = 0;
  /** What has been heard up to here lets its emojis fall. */
  const fall = (text: string, upTo?: number) => {
    const due = showersIn(text).slice(fallen, upTo);
    fallen += due.length;
    due.forEach(rain);
  };
  for (let at = 0; !signal.aborted; ) {
    const now = source();
    if (!now) return;
    const pieces = segmentsOf(now.text, now.steps, now.done, { mode: reading, roleplay: persona.roleplay });
    if (now.id) show(mine, { message: now.id });
    const piece = pieces[at];
    if (!piece) {
      if (now.done) return fall(now.text);
      show(mine, { phase: "waiting" });
      await nextChange(signal);
      continue;
    }
    show(mine, { phase: "loading" });
    try {
      let sound = await (ahead?.at === at ? ahead.sound : load(piece));
      if (signal.aborted) return;
      const next = pieces[at + 1];
      if (next) {
        ahead = { at: at + 1, sound: load(next) };
        // It is dealt with when its turn comes.
        ahead.sound.catch(() => {});
      }
      const highpass = voiceOf(persona, piece.voice)?.speaker.highpass;
      show(mine, { phase: "playing" });
      fall(now.text, piece.showers);
      try {
        await play(sound, { highpass, signal });
      } catch (e) {
        if (!(e instanceof UnreadableSound)) throw e;
        // Cut off on its way, perhaps.
        sound = await load(piece, true);
        await play(sound, { highpass, signal });
      }
      at++;
    } catch (e) {
      if (signal.aborted) return;
      // A service that doesn't want to read one sentence reads the next one.
      if (e instanceof UnreadableSound || (e instanceof SpeechError && e.trouble === "refused" && at < pieces.length - 1)) {
        show(mine, { skipped: useSpeaking.getState().skipped + 1 });
        at++;
        continue;
      }
      show(mine, { phase: "failed", failure: voiceFailure(e) });
      const what = await new Promise<"again" | "skip" | "stop">((resolve) => {
        mine.decide = resolve;
        signal.addEventListener("abort", () => resolve("stop"), { once: true });
      });
      mine.decide = undefined;
      ahead = undefined;
      show(mine, { failure: null });
      if (what === "skip") at++;
    }
  }
}

function begin(chat: string, message: string | null, persona: Voices & Pick<Persona, "roleplay">, source: () => Text | null): Promise<void> {
  stopSpeaking();
  wakeOutput();
  const mine: Run = { stop: new AbortController(), paused: false, phase: "loading" };
  run = mine;
  useSpeaking.setState({ ...idle, chat, message, phase: message ? "loading" : "waiting" });
  holdScreen("reading");
  return read(mine, persona, source).finally(() => {
    if (run !== mine) return;
    run = undefined;
    letScreen("reading");
    useSpeaking.setState(idle);
  });
}

/** Reads a message aloud, in place of what was being read. Settled when it has ended, however it did. */
export const readAloud = (message: Pick<Message, "id" | "chat" | "text" | "steps">, persona: Voices & Pick<Persona, "roleplay">): Promise<void> =>
  begin(message.chat, message.id, persona, () => ({ id: message.id, text: message.text, steps: message.steps, done: true }));

/**
 * Reads the answer that is coming, or about to come, as it is written. Settled when it has been read, was stopped, or
 * didn't come. Call it in the tap that asks for the answer.
 */
export function speakAlong(chatId: string): Promise<void> {
  const persona = useData.getState().personas.find((p) => p.id === chatOf(chatId)?.persona);
  if (!persona) return Promise.resolve();
  const failedBefore = useChats.getState().failed.get(chatId);
  let id: string | null = null;
  return begin(chatId, null, persona, () => {
    const { coming, messages, failed: failures } = useChats.getState();
    const now = coming.get(chatId);
    if (now && (!id || now.id === id)) {
      id = now.id;
      return { id, text: now.text, steps: now.steps, done: false };
    }
    const why = failures.get(chatId);
    if (!id) return why && why !== failedBefore ? null : { id, text: "", steps: [], done: false };
    const message = messages.get(id);
    // Whoever stops an answer has read or heard enough.
    return message && message.end !== "stopped" ? { id, text: message.text, steps: message.steps, done: true } : null;
  });
}

/** Silent at once. */
export function stopSpeaking(): void {
  if (!run) return;
  const { stop, paused } = run;
  run = undefined;
  stop.abort();
  if (paused) void resumeOutput();
  letScreen("reading");
  useSpeaking.setState(idle);
}

export function pauseSpeaking(): void {
  if (!run || run.paused) return;
  run.paused = true;
  show(run, {});
  void pauseOutput();
}

/** Goes on where it was paused. */
export function resumeSpeaking(): void {
  if (!run?.paused) return;
  run.paused = false;
  show(run, {});
  void resumeOutput();
}

/** After a failure: the same piece again, or the next one. */
export const tryPieceAgain = (): void => run?.decide?.("again");
export const skipPiece = (): void => run?.decide?.("skip");
