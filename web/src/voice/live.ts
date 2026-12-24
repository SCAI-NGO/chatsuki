// SPDX-License-Identifier: AGPL-3.0-or-later
import { create } from "zustand";
import { chatOf, send, stopAnswer, useChats } from "../state/chats";
import { useData } from "../state/data";
import { stillUsed } from "../state/vault";
import type { Spoken } from "./cutter";
import { dropDictation } from "./dictation";
import { type VoiceFailure, voiceFailure } from "./failure";
import { type Microphone, openMicrophone } from "./microphone";
import { outputAnalyser, wakeOutput } from "./output";
import { useSpeech, wordsOf, wordStream } from "./services";
import { pauseSpeaking, resumeSpeaking, speakAlong, stopSpeaking, useSpeaking } from "./speaking";
import { setUnseen } from "../tools/mcp/asking";
import { holdScreen, letScreen } from "./wakeLock";

interface Live {
  chat: string | null;
  /** Whose turn it is. "failed": something with the microphone or with writing down; it goes on when it is told to. */
  phase: "off" | "opening" | "listening" | "hearing" | "transcribing" | "thinking" | "speaking" | "failed";
  /** Somebody asked it to wait: the microphone is off and nothing is said. */
  held: boolean;
  failure: VoiceFailure | null;
  /** How much of the silence has passed that ends one's turn, 0 to 1. */
  pause: number;
  /** What is being said, word by word, if the service can do that. */
  words: string;
}
const off: Live = { chat: null, phase: "off", held: false, failure: null, pause: 0, words: "" };
export const useLive = create<Live>(() => off);
setUnseen(() => useLive.getState().phase !== "off");

/** So long nobody says anything before it holds by itself: no microphone stays on in an empty room. */
const silence = 5 * 60_000;

interface Session {
  chat: string;
  stop: AbortController;
  microphone?: Microphone;
  opening: boolean;
  /** What was said and isn't written down yet. */
  said?: Float32Array<ArrayBuffer>;
  /** What somebody has just begun to talk over. */
  over?: Live["phase"];
  /** The answer that is, or was last, spoken. */
  answer?: string;
  /** Counts turns, so that what comes too late is noticed. */
  turn: number;
  quiet?: ReturnType<typeof setTimeout>;
  unwatch: (() => void)[];
}
let session: Session | undefined;

const show = (mine: Session, change: Partial<Live>) => session === mine && useLive.setState(change);
const barge = () => useSpeech.getState().settings.barge;

function shut(mine: Session): void {
  clearTimeout(mine.quiet);
  // What it hears now is thrown away: closing it counts as the end of what somebody says.
  mine.microphone?.close(true);
  mine.microphone = undefined;
}

/** The user's turn. */
async function listen(mine: Session): Promise<void> {
  if (session !== mine) return;
  const turn = ++mine.turn;
  mine.said = undefined;
  show(mine, { phase: mine.microphone || useLive.getState().held ? "listening" : "opening", failure: null, pause: 0 });
  await openEars(mine);
  if (session !== mine || mine.turn !== turn || !mine.microphone) return;
  show(mine, { phase: "listening" });
  waitForWords(mine);
}

function waitForWords(mine: Session): void {
  clearTimeout(mine.quiet);
  mine.quiet = setTimeout(() => session === mine && holdLive(), silence);
}

async function openEars(mine: Session): Promise<void> {
  if (mine.microphone || mine.opening || useLive.getState().held) return;
  mine.opening = true;
  const { sensitivity, pauseMs } = useSpeech.getState().settings;
  try {
    const microphone = await openMicrophone(
      {
        mode: "speech",
        sensitivity,
        pauseMs,
        words: wordStream(),
        onWords: (words) => useLive.getState().phase === "hearing" && show(mine, { words }),
        onStart: () => {
          stillUsed();
          clearTimeout(mine.quiet);
          const { phase } = useLive.getState();
          // Only silent for now: it may be a cough.
          mine.over = phase === "listening" ? undefined : phase;
          if (mine.over) pauseSpeaking();
          show(mine, { phase: "hearing", pause: 0, words: "" });
        },
        onMisfire: () => {
          if (mine.over) resumeSpeaking();
          else waitForWords(mine);
          show(mine, { phase: mine.over ?? "listening", pause: 0 });
          mine.over = undefined;
        },
        onPause: (pause) => show(mine, { pause }),
        onEnd: (spoken) => {
          stillUsed();
          if (mine.over) interrupt(mine);
          mine.over = undefined;
          if (!barge()) shut(mine);
          void write(mine, spoken);
        },
        onLost: () => {
          mine.microphone = undefined;
          fail(mine, { trouble: "lost", detail: "" });
        },
      },
      mine.stop.signal,
    );
    const { phase, held } = useLive.getState();
    // It may be somebody else's turn by now, or no one's.
    if (session !== mine || held || (phase !== "opening" && !barge())) microphone.close(true);
    else mine.microphone = microphone;
  } catch (e) {
    if (session === mine && !mine.stop.signal.aborted) fail(mine, voiceFailure(e));
  } finally {
    mine.opening = false;
  }
}

function fail(mine: Session, failure: VoiceFailure): void {
  mine.turn++;
  shut(mine);
  show(mine, { phase: "failed", failure, pause: 0 });
}

/** Writes down what was said and sends it. */
async function write(mine: Session, spoken: Pick<Spoken, "pcm" | "words">): Promise<void> {
  const turn = ++mine.turn;
  const late = () => session !== mine || mine.turn !== turn;
  mine.said = spoken.pcm;
  show(mine, { phase: "transcribing", failure: null, pause: 0 });
  let text: string;
  try {
    text = await wordsOf(spoken, mine.stop.signal);
  } catch (e) {
    if (!late()) fail(mine, voiceFailure(e));
    return;
  }
  if (late()) return;
  if (!text) return listen(mine);
  // An answer that was interrupted ends before the next question is asked.
  await answered(mine);
  const persona = useData.getState().personas.find((p) => p.id === chatOf(mine.chat)?.persona);
  if (late()) return;
  if (!persona) return endLive();
  mine.said = undefined;
  show(mine, { phase: "thinking" });
  await send(mine.chat, persona, text);
  // No answer ever began: there is no model, or nothing can be kept. The chat says why.
  if (!late()) await listen(mine);
}

const answered = (mine: Session) =>
  new Promise<void>((resolve) => {
    const free = () => !useChats.getState().coming.has(mine.chat) || mine.stop.signal.aborted;
    if (free()) return resolve();
    const end = useChats.subscribe(() => {
      if (!free()) return;
      end();
      resolve();
    });
  });

/** The persona's turn: any answer in this chat is spoken, also one to something that was typed. */
async function follow(mine: Session, answer: string): Promise<void> {
  mine.answer = answer;
  const turn = ++mine.turn;
  if (barge()) void openEars(mine);
  else shut(mine);
  show(mine, { phase: "thinking", failure: null, pause: 0 });
  const spoken = speakAlong(mine.chat);
  if (useLive.getState().held) pauseSpeaking();
  await spoken;
  if (session === mine && mine.turn === turn) await listen(mine);
}

function interrupt(mine: Session): void {
  mine.turn++;
  stopSpeaking();
  stopAnswer(mine.chat);
}

/** Begins to talk in a chat. Call it in a tap: without one the browser gives no sound. */
export function startLive(chat: string): void {
  endLive();
  dropDictation();
  stopSpeaking();
  wakeOutput();
  const mine: Session = { chat, stop: new AbortController(), opening: false, turn: 0, unwatch: [] };
  session = mine;
  useLive.setState({ ...off, chat, phase: "opening" });
  holdScreen("live");
  const heed = () => {
    const now = useChats.getState().coming.get(chat);
    if (now && now.id !== mine.answer) void follow(mine, now.id);
  };
  mine.unwatch.push(
    useChats.subscribe(heed),
    useSpeaking.subscribe(({ phase, chat: at }) => {
      if (phase !== "playing" || at !== chat) return;
      stillUsed();
      if (useLive.getState().phase === "thinking") show(mine, { phase: "speaking" });
    }),
    useSpeech.subscribe(({ settings }) => {
      mine.microphone?.setPause(settings.pauseMs);
      mine.microphone?.setSensitivity(settings.sensitivity);
    }),
  );
  if (useChats.getState().coming.has(chat)) heed();
  else void listen(mine);
}

export function endLive(): void {
  const mine = session;
  if (!mine) return;
  session = undefined;
  mine.unwatch.forEach((end) => end());
  shut(mine);
  mine.stop.abort();
  stopSpeaking();
  letScreen("live");
  useLive.setState(off);
}

/** Stops the persona, its answer too, and listens. */
export function interruptLive(): void {
  const mine = session;
  if (!mine) return;
  interrupt(mine);
  if (useLive.getState().held) resumeLive();
  else void listen(mine);
}

/** The microphone goes off and the persona is silent until somebody goes on. */
export function holdLive(): void {
  const mine = session;
  if (!mine || useLive.getState().held) return;
  shut(mine);
  pauseSpeaking();
  letScreen("live");
  const { phase } = useLive.getState();
  show(mine, { held: true, pause: 0, ...(phase === "hearing" && { phase: "listening" }) });
}

export function resumeLive(): void {
  const mine = session;
  if (!mine) return;
  holdScreen("live");
  show(mine, { held: false });
  resumeSpeaking();
  const { phase } = useLive.getState();
  if (phase === "listening" || phase === "opening") void listen(mine);
  else if (barge() && phase !== "failed") void openEars(mine);
}

/** After a failure: writes down once more what was said, or listens again. */
export function tryLiveAgain(): void {
  const mine = session;
  if (mine && useLive.getState().phase === "failed") void (mine.said ? write(mine, { pcm: mine.said }) : listen(mine));
}
/** After a failure: forgets what was said and listens. */
export function listenAnew(): void {
  if (session) void listen(session);
}

/** Level and spectrum of whoever speaks now. */
export const liveAnalyser = (): AnalyserNode | undefined => (useLive.getState().phase === "speaking" ? outputAnalyser() : session?.microphone?.analyser);
