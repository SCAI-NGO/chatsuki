// SPDX-License-Identifier: AGPL-3.0-or-later
import { create } from "zustand";

/** A tool somebody has to allow before it runs. */
export interface Question {
  server: string;
  /** What the server is called, and where it really is. */
  name: string;
  host: string;
  /** Its own name at the server, and the one for people. */
  tool: string;
  title: string;
  input: Record<string, unknown>;
}
type Answer = "yes" | "chat" | "no";

/** What is asked at the moment, by chat. An answer asks one thing after the other. */
export const useAsking = create<{ open: ReadonlyMap<string, Question & { answer: (answer: Answer) => void }> }>(() => ({ open: new Map() }));

/** What was allowed for a whole chat, until the app is closed. */
const allowed = new Set<string>();

let unseen = () => false;
/** Whoever leads a conversation in which nobody looks at the screen says so here. */
export const setUnseen = (is: () => boolean): void => void (unseen = is);

/** Asks, and waits for as long as it takes. "unseen": nobody could see the question. */
export function mayRun(chat: string, question: Question, signal: AbortSignal): Promise<"yes" | "no" | "unseen"> {
  const key = JSON.stringify([chat, question.server, question.host, question.tool]);
  if (allowed.has(key)) return Promise.resolve("yes");
  if (unseen()) return Promise.resolve("unseen");
  signal.throwIfAborted();
  return new Promise((done, stop) => {
    const close = () => {
      signal.removeEventListener("abort", aborted);
      useAsking.setState(({ open }) => ({ open: new Map([...open].filter(([id]) => id !== chat)) }));
    };
    const aborted = () => {
      close();
      stop(signal.reason);
    };
    signal.addEventListener("abort", aborted);
    const answer = (a: Answer) => {
      if (a === "chat") allowed.add(key);
      close();
      done(a === "no" ? "no" : "yes");
    };
    useAsking.setState(({ open }) => ({ open: new Map(open).set(chat, { ...question, answer }) }));
  });
}
