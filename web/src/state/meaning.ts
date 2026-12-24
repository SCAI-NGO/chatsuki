// SPDX-License-Identifier: AGPL-3.0-or-later
import { type Engine, hashOf, type Hit, indexDocument, isCurrent, modelId, search, startEngine } from "@chatsuki/embeddings";
import { create } from "zustand";
import { type Meaning, meaningType } from "../meaning/records";
import { isMemoryVault, type Note, noteType, titleOf } from "../notes/note";
import type { Storage } from "../storage/records";
import { startWorker } from "../workers";
import { useNotes } from "./notes";

/*
 * Finding notes by what they mean. A model on this device turns every note into vectors, once and again when it was
 * changed, and a question into another one (packages/embeddings). Only the model itself is loaded, from where the app
 * comes from.
 */

interface MeaningState {
  /** Chosen on this device: the model is large, and a phone may not want it. */
  on: boolean;
  /** Whether the app's server has the model. Undefined: nobody has asked yet. */
  offered: boolean | undefined;
  /** How much of the model is loaded, 0 to 1, while it is. */
  loading: number | undefined;
  /** How many notes are still to be read. */
  left: number;
  /** "crashed": the page ended several times while the model was started, most likely for want of memory. */
  failed: { why: "crashed" | "broken"; detail: string } | undefined;
}
export const useMeaning = create<MeaningState>(() => ({ on: false, offered: undefined, loading: undefined, left: 0, failed: undefined }));

/**
 * Below this a passage has nothing to do with the question. Measured with the real model on eight questions and notes in
 * two languages (packages/embeddings/smoke): the right ones from 0.15, mostly above 0.24, the wrong ones up to 0.18.
 */
const least = 0.2;
const pauses = { afterChange: 4_000, untilAsleep: 180_000 };
const modelPath = "/model/";

const storageKey = "chatsuki.meaning";
/** "yes", or how often in a row the model was started without anybody hearing how it ended. */
const kept = () => {
  try {
    return localStorage.getItem(storageKey);
  } catch {
    return null;
  }
};
function keep(value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(storageKey);
    else localStorage.setItem(storageKey, value);
  } catch {
    // It still applies for this visit.
  }
}

let storage: Storage;
let engine: { ready: Promise<Engine>; stop: AbortController } | undefined;
let sleepTimer: ReturnType<typeof setTimeout> | undefined;
let readTimer: ReturnType<typeof setTimeout> | undefined;
/** The notes' vectors, once somebody has needed them. */
let meanings: Promise<Map<string, Meaning>> | undefined;
/** Notes whose vectors are known to be those of this text. */
let read = new WeakSet<Note>();
let reading: Promise<void> | undefined;
let again = false;

const startReal = (onLoading: (share: number) => void, signal: AbortSignal): Promise<Engine> =>
  startEngine({
    signal,
    worker: startWorker("meaning"),
    modelPath,
    // The other files are small.
    onLoading: (file, share) => file.endsWith(".onnx") && onLoading(share),
  });
let start = startReal;

const documentOf = (note: Note) => ({ title: titleOf(note), text: note.text, note });

/** The engine, started if it sleeps. It holds several hundred megabytes, so it goes to sleep again soon. */
function awake(): Promise<Engine> {
  clearTimeout(sleepTimer);
  sleepTimer = setTimeout(() => (reading ? void awake() : sleep()), pauses.untilAsleep);
  if (engine) return engine.ready;
  const tries = Number(kept());
  keep(String((Number.isFinite(tries) ? tries : 0) + 1));
  useMeaning.setState({ loading: 0, failed: undefined });
  const stop = new AbortController();
  const mine = { stop, ready: start((share) => engine === mine && useMeaning.setState({ loading: share }), stop.signal) };
  engine = mine;
  mine.ready.then(
    () => {
      if (useMeaning.getState().on) keep("yes");
      if (engine === mine) useMeaning.setState({ loading: undefined });
    },
    (e: unknown) => {
      if (engine !== mine) return;
      keep("yes");
      engine = undefined;
      useMeaning.setState({ loading: undefined, failed: { why: "broken", detail: e instanceof Error ? e.message : String(e) } });
    },
  );
  return mine.ready;
}

function sleep(): void {
  clearTimeout(sleepTimer);
  const mine = engine;
  engine = undefined;
  mine?.stop.abort();
  useMeaning.setState({ loading: undefined });
}

const allMeanings = () =>
  (meanings ??= storage.list(meaningType).then(
    (all) => new Map(all.map((m) => [m.id, m])),
    (e: unknown) => {
      meanings = undefined;
      throw e;
    },
  ));

/** The notes whose vectors are missing or those of an older text, the one written last first. */
async function unread(): Promise<Note[]> {
  const known = await allMeanings();
  const left: Note[] = [];
  const { notes, vaults } = useNotes.getState();
  // Nobody searches a memory.
  const memories = new Set(vaults.filter(isMemoryVault).map((v) => v.id));
  for (const note of notes) {
    if (memories.has(note.vault) || read.has(note) || note.text.trim() === "") continue;
    const meaning = known.get(note.id);
    if (meaning && isCurrent(meaning, await hashOf(documentOf(note)))) read.add(note);
    else left.push(note);
  }
  return left.sort((a, b) => b.writtenAt - a.writtenAt);
}

/** Only one of the app's tabs reads; the others hear of what it wrote. */
const alone = (work: () => Promise<void>): Promise<void> =>
  navigator.locks ? navigator.locks.request("chatsuki-meaning", { ifAvailable: true }, async (lock) => void (lock && (await work()))) : work();

async function readNotes(): Promise<void> {
  for (;;) {
    const [note, ...more] = await unread();
    if (!note || !useMeaning.getState().on) break;
    useMeaning.setState({ left: more.length + 1 });
    const now = () => useNotes.getState().notes.find((n) => n.id === note.id);
    // Somebody goes on writing in it: what comes out would be out of date.
    const bundle = await indexDocument(await awake(), documentOf(note), () => useMeaning.getState().on && now() === note);
    if (!bundle || now() !== note) {
      if (now()) again = true;
      if (more.length === 0) break;
      continue;
    }
    const meaning = { id: note.id, ...bundle };
    await storage.put(meaningType, meaning);
    // Deleted for good in that moment. One in the trash keeps its vectors, as it may come back.
    if (!(await storage.get(noteType, note.id))) await storage.delete(meaningType, note.id);
    else (await allMeanings()).set(note.id, meaning);
    read.add(note);
  }
}

/** Reads what is new or changed, after a pause: whoever writes is left in peace. */
function readSoon(pause = pauses.afterChange): void {
  if (!useMeaning.getState().on) return;
  clearTimeout(readTimer);
  readTimer = setTimeout(() => {
    if (reading) {
      again = true;
      return;
    }
    again = false;
    reading = alone(readNotes)
      .catch((e: unknown) => {
        const { on, failed } = useMeaning.getState();
        if (on && !failed) useMeaning.setState({ failed: { why: "broken", detail: e instanceof Error ? e.message : String(e) } });
      })
      .finally(() => {
        reading = undefined;
        useMeaning.setState({ left: 0 });
        if (again && !useMeaning.getState().failed) readSoon();
      });
  }, pause);
}

/** Whether this device could: asked once, as the answer doesn't change while the page is open. Without a connection there is none. */
export async function lookForModel(): Promise<void> {
  if (useMeaning.getState().offered !== undefined) return;
  // An address that isn't there may well answer with the app's page.
  const offered = await fetch(`${modelPath}${modelId}/config.json`, { method: "HEAD" }).then((r) => r.ok && (r.headers.get("content-type") ?? "").includes("json"), () => undefined);
  useMeaning.setState({ offered });
}

/** Turns it on, which loads the model and reads all notes, or off, which takes both away again. */
export async function setMeaning(on: boolean): Promise<void> {
  clearTimeout(readTimer);
  useMeaning.setState({ on, failed: undefined });
  if (on) {
    keep("yes");
    void awake().then(() => readSoon(0), () => {});
    return;
  }
  keep(null);
  sleep();
  await reading;
  await forgetModel();
}

/** What the vectors cost to make stays, for the next time and for the other devices; the model goes. */
export async function forgetModel(): Promise<void> {
  if ("caches" in globalThis) await caches.delete("transformers-cache").catch(() => false);
}

/** Follows the notes. `real`: how the engine starts, for tests another. */
export function startMeaning(from: Storage, real = startReal): () => void {
  storage = from;
  start = real;
  sleep();
  meanings = undefined;
  read = new WeakSet();
  const before = kept();
  const crashed = Number(before) >= 3;
  if (crashed) keep(null);
  useMeaning.setState({ on: before !== null && !crashed, offered: undefined, loading: undefined, left: 0, failed: crashed ? { why: "crashed", detail: "" } : undefined });
  storage.watch(meaningType.collection, () => {
    meanings = undefined;
    read = new WeakSet();
  });
  readSoon();
  const unfollow = useNotes.subscribe((now, then) => now.notes !== then.notes && readSoon());
  return () => {
    unfollow();
    clearTimeout(readTimer);
    clearTimeout(sleepTimer);
  };
}

/** The notes nearest to what was asked, best first, each with the passage that says it. Nothing where it is off. */
export async function findByMeaning(notes: readonly Note[], question: string, most: number): Promise<Hit<{ title: string; text: string; note: Note }>[]> {
  if (!useMeaning.getState().on || !question.trim() || notes.length === 0) return [];
  const known = await allMeanings();
  const documents = notes.flatMap((note) => {
    const meaning = known.get(note.id);
    return meaning ? [[documentOf(note), meaning] as const] : [];
  });
  return documents.length === 0 ? [] : search(await awake(), question, documents, most, least);
}
