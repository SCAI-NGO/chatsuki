// SPDX-License-Identifier: AGPL-3.0-or-later
import { dimensions, type Engine } from "@chatsuki/embeddings";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { meaningType } from "../meaning/records";
import { memoryStorage } from "../storage/memory";
import type { Storage } from "../storage/records";
import { saveNow, startData } from "./data";
import { findByMeaning, setMeaning, startMeaning, useMeaning } from "./meaning";
import { addNote, addVault, changeNote, deleteNote, useNotes } from "./notes";

/** Knows two subjects, and in which words they come. */
const subjects = [/ship|vessel|boat/i, /bread|bake|oven/i];
let embedded: string[];
let started: number;
let stopped: number;
let hold: Promise<void> | undefined;
const engine: Engine = {
  threads: 1,
  async embed(texts) {
    await hold;
    embedded.push(...texts);
    return texts.map((t) => {
      const v = new Float32Array(dimensions);
      subjects.forEach((s, i) => s.test(t) && (v[i] = 1));
      v[dimensions - 1] = 0.1;
      return v;
    });
  },
};
const start = async (_: (share: number) => void, signal: AbortSignal) => {
  started++;
  signal.addEventListener("abort", () => stopped++);
  return engine;
};
const never = (_: (share: number) => void, signal: AbortSignal) => new Promise<Engine>((_done, fail) => signal.addEventListener("abort", () => fail(new Error("closed"))));

let storage: Storage;
let stop: () => void;
let vault: string;
const texts = (word: string) => embedded.filter((t) => t.includes(word)).length;
const ids = async () => (await storage.list(meaningType)).map((m) => m.id).sort();
const notes = () => useNotes.getState().notes;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  localStorage.clear();
  [embedded, started, stopped, hold] = [[], 0, 0, undefined];
  storage = memoryStorage();
  await startData(storage);
  vault = (await addVault("Harbour")).id;
  await addNote(vault, "Arrivals.md", "Three vessels came in.");
  await addNote(vault, "Kitchen.md", "The oven is too hot.");
  stop = startMeaning(storage, start);
});
afterEach(async () => {
  await setMeaning(false);
  stop();
  vi.useRealTimers();
});
/** Lets the pause pass, and waits until as many notes have been read. */
const settle = async (count: number) => {
  await vi.advanceTimersByTimeAsync(5_000);
  await vi.waitFor(async () => {
    expect(await ids()).toHaveLength(count);
    expect(useMeaning.getState().left).toBe(0);
  });
};

describe("finding by meaning", () => {
  it("does nothing until it is turned on", async () => {
    await vi.advanceTimersByTimeAsync(60_000);
    expect(await findByMeaning(notes(), "ship", 5)).toEqual([]);
    expect([started, embedded]).toEqual([0, []]);
  });

  it("reads all notes once, and finds one in other words, with the passage", async () => {
    await setMeaning(true);
    await settle(2);
    const hits = await findByMeaning(notes(), "Which ship?", 5);
    expect(hits.map((h) => [h.document.note.path, h.chunk.text])).toEqual([["Arrivals.md", "Three vessels came in."]]);
    expect(await findByMeaning(notes().slice(1), "Which ship?", 5)).toEqual([]);
    // The next visit asks for no vector again.
    stop();
    embedded = [];
    stop = startMeaning(storage, start);
    expect(useMeaning.getState().on).toBe(true);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(embedded).toEqual([]);
  });

  it("reads a changed note again and forgets a deleted one", async () => {
    await setMeaning(true);
    await settle(2);
    const kitchen = notes().find((n) => n.path === "Kitchen.md")!.id;
    changeNote(kitchen, { text: "A boat in a bottle." });
    await saveNow();
    await vi.advanceTimersByTimeAsync(5_000);
    await vi.waitFor(async () => expect((await findByMeaning(notes(), "ship", 5)).map((h) => h.document.note.path).sort()).toEqual(["Arrivals.md", "Kitchen.md"]));
    expect([texts("vessels"), texts("bottle")]).toEqual([1, 1]);
    await deleteNote(kitchen);
    expect(await ids()).toEqual([notes()[0]!.id]);
  });

  it("keeps no vector of a note that was deleted while it was read", async () => {
    let go = () => {};
    hold = new Promise((r) => (go = r));
    await setMeaning(true);
    await vi.advanceTimersByTimeAsync(10);
    await vi.waitFor(() => expect(useMeaning.getState().left).toBe(2));
    for (const n of notes()) await deleteNote(n.id);
    go();
    await vi.waitFor(() => expect(useMeaning.getState().left).toBe(0));
    expect(await ids()).toEqual([]);
  });

  it("can be turned off while the model loads, and ends it", async () => {
    stop();
    stop = startMeaning(storage, never);
    await setMeaning(true);
    expect(useMeaning.getState().loading).toBe(0);
    await setMeaning(false);
    expect(useMeaning.getState()).toMatchObject({ on: false, loading: undefined, failed: undefined });
    expect(localStorage.getItem("chatsuki.meaning")).toBeNull();
  });

  it("gives the memory back after a while, and starts again for a question", async () => {
    await setMeaning(true);
    await settle(2);
    await vi.advanceTimersByTimeAsync(400_000);
    expect([started, stopped]).toEqual([1, 1]);
    expect(await findByMeaning(notes(), "ship", 5)).toHaveLength(1);
    expect(started).toBe(2);
  });

  it("says what went wrong, and goes on once it is tried again", async () => {
    stop();
    stop = startMeaning(storage, async () => Promise.reject(new Error("no memory")));
    await setMeaning(true);
    await vi.waitFor(() => expect(useMeaning.getState().failed).toEqual({ why: "broken", detail: "no memory" }));
    expect(useMeaning.getState().on).toBe(true);
  });

  it("is turned off once the page ended three times while the model started", async () => {
    for (let visit = 0; visit < 3; visit++) {
      stop();
      stop = startMeaning(storage, never);
      if (visit === 0) await setMeaning(true);
      else await vi.advanceTimersByTimeAsync(5_000);
      await vi.waitFor(() => expect(localStorage.getItem("chatsuki.meaning")).toBe(String(visit + 1)));
    }
    stop();
    stop = startMeaning(storage, never);
    expect(useMeaning.getState()).toMatchObject({ on: false, failed: { why: "crashed" } });
  });
});
