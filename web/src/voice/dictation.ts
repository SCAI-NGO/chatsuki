// SPDX-License-Identifier: AGPL-3.0-or-later
import { create } from "zustand";
import { chatOf, setUnsent, unsentKey, useChats } from "../state/chats";
import { type VoiceFailure, voiceFailure } from "./failure";
import { type Microphone, openMicrophone } from "./microphone";
import { useSpeech, wordsOf, wordStream } from "./services";
import { stopSpeaking } from "./speaking";

interface Dictation {
  chat: string | null;
  /** "writing": the microphone is off, and the last words are being written down. */
  phase: "off" | "opening" | "listening" | "hearing" | "writing";
  /** The microphone is on for as long as the button is held. */
  hold: boolean;
  /** What is being said, word by word, if the service can do that. */
  words: string;
  /** Stays until the next attempt or until it is put away. */
  failure: VoiceFailure | null;
}
const off: Dictation = { chat: null, phase: "off", hold: false, words: "", failure: null };
export const useDictation = create<Dictation>(() => off);

/** So long nobody says anything before the microphone goes off by itself. */
const silence = 60_000;

interface Session {
  chat: string;
  stop: AbortController;
  /** What is written down, one after the other, so that the words stay in order. */
  written: Promise<void>;
  microphone?: Microphone;
  /** The button was let go before the browser had answered. */
  finished: boolean;
  quiet?: ReturnType<typeof setTimeout>;
}
let session: Session | undefined;

/** Puts what was said behind what stands in the chat's field. */
function addTo(chatId: string, said: string): void {
  const chat = chatOf(chatId);
  if (!chat || !said) return;
  const key = unsentKey(chat);
  const before = useChats.getState().unsent.get(key) ?? "";
  setUnsent(key, before && !/\s$/.test(before) ? `${before} ${said}` : before + said);
}

/** Turns the microphone on; what is said goes into the chat's field. "speech" goes on until it is told to end. */
export async function dictate(chat: string, mode: "speech" | "hold"): Promise<void> {
  dropDictation();
  // It would write down what the persona says.
  stopSpeaking();
  const mine: Session = { chat, stop: new AbortController(), written: Promise.resolve(), finished: false };
  session = mine;
  const { signal } = mine.stop;
  const show = (change: Partial<Dictation>) => session === mine && useDictation.setState(change);
  const fail = (e: unknown) => {
    if (session !== mine) return;
    dropDictation();
    useDictation.setState({ chat, failure: voiceFailure(e) });
  };
  const waitForWords = () => {
    clearTimeout(mine.quiet);
    if (mode === "speech") mine.quiet = setTimeout(() => void (session === mine && finishDictation()), silence);
  };
  useDictation.setState({ chat, phase: "opening", hold: mode === "hold", words: "", failure: null });
  try {
    const { sensitivity, pauseMs } = useSpeech.getState().settings;
    const microphone = await openMicrophone(
      {
        mode,
        sensitivity,
        pauseMs,
        words: wordStream(),
        onWords: (words) => show({ words }),
        onStart: () => {
          clearTimeout(mine.quiet);
          show({ phase: "hearing" });
        },
        onMisfire: () => {
          waitForWords();
          show({ phase: "listening" });
        },
        onEnd: (spoken) => {
          if (!mine.finished) {
            waitForWords();
            show({ phase: "listening" });
          }
          // A button touched by mistake.
          if (spoken.seconds < 0.3) return;
          const text = wordsOf(spoken, signal);
          text.catch(() => {});
          mine.written = mine.written
            .then(async () => {
              addTo(chat, await text);
              show({ words: "" });
            })
            .catch(fail);
        },
        onLost: () => fail(null),
      },
      signal,
    );
    if (session !== mine) return microphone.close(true);
    mine.microphone = microphone;
    waitForWords();
    show({ phase: "listening" });
    if (mine.finished) void finishDictation();
  } catch (e) {
    fail(e);
  }
}

/** Turns the microphone off. What was said until now is still written down; true: it stands in the field then. */
export async function finishDictation(): Promise<boolean> {
  const mine = session;
  if (!mine) return true;
  mine.finished = true;
  clearTimeout(mine.quiet);
  // Nothing was heard yet; it goes off when the browser has turned it on.
  if (!mine.microphone) return true;
  mine.microphone.close();
  useDictation.setState({ phase: "writing" });
  await mine.written;
  if (session !== mine) return false;
  session = undefined;
  useDictation.setState(off);
  return true;
}

/** Turns the microphone off and forgets what isn't written down yet; also puts a failure away. */
export function dropDictation(): void {
  const mine = session;
  session = undefined;
  clearTimeout(mine?.quiet);
  mine?.microphone?.close(true);
  mine?.stop.abort();
  useDictation.setState(off);
}
/** Level of what is heard now. */
export const dictationAnalyser = (): AnalyserNode | undefined => session?.microphone?.analyser;
