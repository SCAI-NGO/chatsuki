// SPDX-License-Identifier: AGPL-3.0-or-later
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type Message, messageType, chatType } from "../chats/chat";
import { memoryVaultId, places } from "../memory/memory";
import { memoryVaultName, noteType, vaultType } from "../notes/note";
import { newPersona, type Persona } from "../personas/persona";
import { memoryStorage } from "../storage/memory";
import type { Storage } from "../storage/records";
import { type Asked, fakeOllama } from "../test/models";
import { beginChat, openChat, quiet, send, useChats } from "./chats";
import { addPersona, changePersona, deletePersona, saveNow, startData } from "./data";
import { lookThroughAll, stopLearning, unlooked, useMemory, workInNow } from "./memory";
import { connect, useModels } from "./models";
import { changeNote } from "./notes";
import { forgetAll, keepFact, rememberedOf, replaceMemory, writeMemory } from "./remembered";

let storage: Storage;
let asked: Asked[];
let persona: Persona;
const looks = (a: Asked) => a.messages[0]!.content.startsWith("You are a memory extraction");
const works = (a: Asked) => a.messages[0]!.content.startsWith("EXISTING MEMORY BODY");
const facts = () => rememberedOf(persona.id).facts.map((f) => f.text);
const settled = () => vi.waitFor(() => expect(useMemory.getState().busy.size + useModels.getState().checks.size).toBe(0));
type Reply = Parameters<typeof fakeOllama>[0];
const answers = (more: Partial<Record<"look" | "work", NonNullable<Reply>>> = {}, options?: { tools?: boolean }) =>
  (asked = fakeOllama((a) => (looks(a) ? (more.look ?? (() => '[{"content": "Keeps hens"}]'))(a) : works(a) ? (more.work ?? (() => "Keeps hens and has a boat."))(a) : "Answer"), options));

/** A chat in which the user wrote so many messages. */
async function chat(id: string, messages: number, change = {}): Promise<void> {
  let before: string | null = null;
  for (let i = 1; i <= messages; i++) {
    const m: Message = { ...messageType.fresh(`${id}-${i}`), chat: id, before, by: "user", text: `Line ${i} of ${id}`, createdAt: i };
    await storage.put(messageType, m);
    before = m.id;
  }
  await storage.put(chatType, { ...chatType.fresh(id), persona: persona.id, title: id, named: "user" as const, tip: before, usedAt: messages, ...change });
}
const reload = () => startData(storage);

beforeEach(async () => {
  storage = memoryStorage();
  await startData(storage);
  answers();
  persona = { ...newPersona(), name: "Ren", timeAwareness: false };
  await addPersona(persona);
  await connect("localhost:11434", "");
});
afterEach(async () => {
  await quiet();
  await stopLearning();
  vi.unstubAllGlobals();
});

describe("after an answer", () => {
  it("looks once there are six new messages, and tells the persona what it found", async () => {
    beginChat(persona.id);
    const { id } = useChats.getState().begun.get(persona.id)!;
    for (let i = 1; i <= 5; i++) await send(id, persona, `Line ${i}`);
    await settled();
    expect(asked.some(looks)).toBe(false);
    await send(id, persona, "Line 6");
    await vi.waitFor(() => expect(facts()).toEqual(["Keeps hens"]));
    await settled();
    expect(asked.filter(looks)).toHaveLength(1);
    expect(asked.find(looks)!.messages[0]!.content).toMatch(/\[1\] Line 1\n.*\[6\] Line 6\n/s);
    expect(await storage.list(vaultType)).toMatchObject([{ id: memoryVaultId(persona.id), name: memoryVaultName(persona.id) }]);
    await send(id, persona, "Line 7");
    expect(asked.findLast((a) => !looks(a))!.messages[0]!.content).toContain("<usermemory>\n- Keeps hens\n</usermemory>");
    await settled();
    expect(asked.filter(looks)).toHaveLength(1);
  });

  it("does nothing for a persona that isn't to remember", async () => {
    await keepFact(persona.id, { text: "Has a boat", correction: false });
    changePersona(persona.id, { memory: false });
    await chat("c", 9);
    await reload();
    persona = { ...persona, memory: false };
    await openChat("c");
    await send("c", persona, "Hello");
    await settled();
    expect(asked.some(looks)).toBe(false);
    expect(asked.some((a) => a.messages[0]!.content.includes("Has a boat"))).toBe(false);
  });

  it("looks again the next time if the model said nothing or didn't answer", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await chat("c", 6);
    await reload();
    await openChat("c");
    for (const look of [() => ({ thinking: "Hm" }), () => ({ status: 500, error: "no" })]) {
      answers({ look });
      await send("c", persona, "Hello");
      await vi.waitFor(() => expect(asked.some(looks)).toBe(true));
      await settled();
      expect((await storage.get(chatType, "c"))!.learnedUntil).toBe(0);
    }
    answers();
    await send("c", persona, "Hello");
    await vi.waitFor(() => expect(facts()).toEqual(["Keeps hens"]));
  });

  it("works the older facts into one text when there are many, and keeps how it was", async () => {
    await writeMemory(persona.id, "Lives by the sea.");
    for (let i = 1; i <= 17; i++) await keepFact(persona.id, { text: `Fact ${i}`, correction: i === 2 });
    beginChat(persona.id);
    await send(useChats.getState().begun.get(persona.id)!.id, persona, "Hello");
    await vi.waitFor(() => expect(facts()).toHaveLength(5));
    const { text, earlier } = rememberedOf(persona.id);
    expect(text).toBe("Keeps hens and has a boat.");
    expect(earlier).toHaveLength(1);
    expect(earlier[0]!.text.split("\n").sort()).toEqual(["", "Lives by the sea.", ...Array.from({ length: 12 }, (_, i) => `- Fact ${i + 1}`)].sort());
    expect(asked.find(works)!.messages[0]!.content).toContain("- [CORRECTION] Fact 2\n");
  });

  it("doesn't ask again and again what the model can't do", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    answers({ work: () => "word ".repeat(5_000) });
    for (let i = 1; i <= 17; i++) await keepFact(persona.id, { text: `Fact ${i}`, correction: false });
    beginChat(persona.id);
    const { id } = useChats.getState().begun.get(persona.id)!;
    await send(id, persona, "Hello");
    await vi.waitFor(() => expect(asked.filter(works)).toHaveLength(1));
    await settled();
    await send(id, persona, "Hello again");
    await settled();
    expect(asked.filter(works)).toHaveLength(1);
    expect(facts()).toHaveLength(17);
  });
});

describe("when somebody asks for it", () => {
  it("looks through every chat, at most twenty messages at once, and only this persona's", async () => {
    const other = { ...newPersona(), name: "Mirei" };
    await addPersona(other);
    await chat("long", 25);
    await chat("short", 2);
    await chat("seen", 3, { learnedUntil: 3 });
    await chat("hers", 4, { persona: other.id });
    await reload();
    expect((await unlooked(persona.id)).reduce((n, c) => n + c.messages, 0)).toBe(27);
    await lookThroughAll(persona);
    expect(asked.filter(looks).map((a) => a.messages[0]!.content.match(/^\[\d+\] Line/gm)!.length).sort((a, b) => a - b)).toEqual([2, 5, 20]);
    expect(asked.some((a) => a.messages[0]!.content.includes("hers"))).toBe(false);
    expect(await unlooked(persona.id)).toEqual([]);
    expect(facts()).toEqual(["Keeps hens"]);
  });

  it("says why it didn't work, and forgets nothing", async () => {
    answers({ work: () => ({ status: 500, error: "out of memory" }) });
    await keepFact(persona.id, { text: "Has a boat", correction: false });
    await workInNow(persona);
    expect(useMemory.getState().failed.get(persona.id)).toEqual({ trouble: "refused", detail: "out of memory" });
    expect(facts()).toEqual(["Has a boat"]);
    answers();
    await workInNow(persona);
    expect(useMemory.getState().failed.size).toBe(0);
    expect(facts()).toEqual([]);
  });

  it("lets the word of somebody who changes the text meanwhile stand", async () => {
    let go = () => {};
    answers({ work: () => ({ text: "The model's", hold: new Promise<void>((r) => (go = r)) }) });
    await writeMemory(persona.id, "Old");
    await keepFact(persona.id, { text: "Has a boat", correction: false });
    const working = workInNow(persona);
    await vi.waitFor(() => expect(asked.some(works)).toBe(true));
    await writeMemory(persona.id, "My own words");
    go();
    await working;
    expect(rememberedOf(persona.id)).toMatchObject({ text: "My own words", earlier: [] });
    expect(facts()).toEqual(["Has a boat"]);
  });

  it("stops, and nothing of a persona deleted meanwhile comes back", async () => {
    answers({ look: () => ({ text: "[", hold: new Promise<void>(() => {}) }) });
    await chat("c", 6);
    await reload();
    const looking = lookThroughAll(persona);
    await vi.waitFor(() => expect(asked.some(looks)).toBe(true));
    await deletePersona(persona);
    await looking;
    expect(useMemory.getState()).toMatchObject({ busy: new Map(), failed: new Map() });
    expect(await storage.list(vaultType)).toEqual([]);
    expect(await storage.list(noteType)).toEqual([]);
  });
});

describe("a memory", () => {
  it("keeps five earlier versions, and one comes back with all it held", async () => {
    for (let i = 1; i <= 8; i++) {
      await replaceMemory(persona.id, `Text ${i}`, []);
      await new Promise((r) => setTimeout(r, 2));
    }
    const { earlier } = rememberedOf(persona.id);
    expect(earlier.map((e) => e.text)).toEqual(["Text 7", "Text 6", "Text 5", "Text 4", "Text 3"]);
    await replaceMemory(persona.id, earlier[4]!.text, []);
    expect(rememberedOf(persona.id)).toMatchObject({ text: "Text 3", earlier: [{ text: "Text 8" }, {}, {}, {}, {}] });
    await saveNow();
    await reload();
    expect(rememberedOf(persona.id).text).toBe("Text 3");
  });

  it("is forgotten on request, but not what another kind of memory may keep there", async () => {
    await keepFact(persona.id, { text: "Has a boat", correction: false });
    await replaceMemory(persona.id, "Text", []);
    await replaceMemory(persona.id, "Text 2", []);
    await storage.put(noteType, { ...noteType.fresh("other"), vault: memoryVaultId(persona.id), path: "Rounds/1.md", text: "Stays" });
    await reload();
    await forgetAll(persona.id);
    expect(rememberedOf(persona.id)).toMatchObject({ text: "", facts: [], earlier: [] });
    expect((await storage.list(noteType)).map((n) => [n.path, n.text]).sort()).toEqual([[places.text, ""], ["Rounds/1.md", "Stays"]]);
  });

  it("takes what a persona wants to keep at once, and only once", async () => {
    const name = "write_memory_entry";
    asked = fakeOllama((a) => (a.messages.at(-1)!.role === "user" && a.tools?.some((t) => t.function.name === name) ? { calls: [{ name, arguments: { content: "Has a boat", correction: true } }] } : "Noted."), { tools: true });
    beginChat(persona.id);
    const { id } = useChats.getState().begun.get(persona.id)!;
    await send(id, persona, "Hello");
    await vi.waitFor(() => expect(useModels.getState().known.size).toBe(1));
    await settled();
    await send(id, persona, "I sold the hens for a boat. Remember that.");
    await send(id, persona, "Do you?");
    expect(rememberedOf(persona.id).facts).toMatchObject([{ text: "Has a boat", correction: true }]);
    expect([...useChats.getState().messages.values()].flatMap((m) => m.steps.map((s) => s.result)).sort()).toEqual(["Already remembered.", "Saved to memory."]);
  });

  it("begins once, however fast somebody types", async () => {
    const put = vi.spyOn(storage, "put");
    await Promise.all(["H", "He", "Hen", "Hens"].map((t) => writeMemory(persona.id, t)));
    await keepFact(persona.id, { text: "Has a boat", correction: false });
    expect(put).toHaveBeenCalledTimes(3);
    expect(rememberedOf(persona.id).text).toBe("Hens");
  });

  it("can be put right by hand", async () => {
    await keepFact(persona.id, { text: "Has a boat: red?", correction: false });
    await keepFact(persona.id, { text: "???", correction: false });
    changeNote(rememberedOf(persona.id).facts[0]!.note.id, { text: "Has a red boat" });
    expect(facts()).toContain("Has a red boat");
  });
});
