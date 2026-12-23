// SPDX-License-Identifier: AGPL-3.0-or-later
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { chatType, messageType, pathTo, unsentType } from "../chats/chat";
import { connectionType, knownType, usualType } from "../models/records";
import { newPersona, type Persona } from "../personas/persona";
import { memoryStorage } from "../storage/memory";
import type { Storage } from "../storage/records";
import { type Asked, fakeOllama } from "../test/models";
import { beginChat, chooseForChat, deleteChat, loadAllMessages, openByPersona, openChat, quiet, renameChat, rewrite, send, setUnsent, showVersion, stopAnswer, tryAgain, useChats } from "./chats";
import { addPersona, deletePersona, keepAll, startData } from "./data";
import { connect, disconnect, loadOffers, useModels } from "./models";
import { addNote, addVault, changeVault, useNotes } from "./notes";
import { setHidePrivate } from "./privacy";

let storage: Storage;
let asked: Asked[];
let persona: Persona;
const settle = () => vi.waitFor(() => expect(useModels.getState().checks.size).toBe(0));
const words = (id = useChats.getState().chats[0]!.id) => {
  const { chats, messages } = useChats.getState();
  return pathTo(messages, chats.find((c) => c.id === id)!.tip).map((m) => m.text);
};
/** A begun chat's id. */
const begin = () => {
  beginChat(persona.id);
  return useChats.getState().begun.get(persona.id)!.id;
};
const isTitle = (a: Asked) => a.messages.at(-1)!.content.startsWith("Generate a short");

beforeEach(async () => {
  asked = fakeOllama((a) => (isTitle(a) ? '"Eggs and rice"' : `Answer to ${a.messages.at(-1)!.content}`));
  storage = memoryStorage();
  await startData(storage);
  persona = { ...newPersona(), name: "Ren", timeAwareness: false };
  await addPersona(persona);
  await connect("localhost:11434", "");
});
afterEach(async () => {
  await quiet();
  vi.unstubAllGlobals();
});

describe("a chat", () => {
  it("is kept with its first message, answered, named and gone on with after a new start", async () => {
    const id = begin();
    expect(await storage.list(chatType)).toEqual([]);
    await send(id, persona, "What about eggs?");
    expect(words()).toEqual(["What about eggs?", "Answer to What about eggs?"]);
    await vi.waitFor(() => expect(useChats.getState().chats[0]).toMatchObject({ title: "Eggs and rice", named: "model" }));
    await startData(storage);
    expect(useChats.getState().messages.size).toBe(0);
    await openChat(id);
    expect(words()).toHaveLength(2);
    await send(id, persona, "And rice?");
    expect(words()).toHaveLength(4);
    expect(asked.at(-1)!.messages.map((m) => m.role)).toEqual(["system", "user", "assistant", "user"]);
    expect(asked.filter(isTitle)).toHaveLength(1);
  });

  it("has its model checked afterwards, and then thinks as it was told", async () => {
    const id = begin();
    await send(id, persona, "Hi");
    expect(asked[0]!.think).toBeUndefined();
    await vi.waitFor(async () => expect(await storage.list(knownType)).toHaveLength(1));
    await send(id, { ...persona, effort: "off" }, "Again");
    expect(asked.at(-1)).toMatchObject({ think: false, options: { temperature: 0.85 } });
    await settle();
  });

  it("keeps the first answer beside another one, and what was written before a change", async () => {
    const id = begin();
    let n = 0;
    asked = fakeOllama((a) => (isTitle(a) ? "T" : `Answer ${++n}`));
    await send(id, persona, "One");
    await tryAgain(id, persona);
    expect(words()).toEqual(["One", "Answer 2"]);
    const [question, second] = pathTo(useChats.getState().messages, useChats.getState().chats[0]!.tip);
    const first = [...useChats.getState().messages.values()].find((m) => m.text === "Answer 1")!;
    await showVersion(id, first.id);
    expect(words()).toEqual(["One", "Answer 1"]);
    await rewrite(question!.id, persona, "Uno");
    expect(words()).toEqual(["Uno", "Answer 3"]);
    expect(asked.filter((a) => !isTitle(a)).at(-1)!.messages).toHaveLength(2);
    await showVersion(id, question!.id);
    expect(words()).toEqual(["One", second!.text]);
    expect(await storage.list(messageType)).toHaveLength(5);
  });

  it("keeps what came before it was stopped, and before the connection broke", async () => {
    const id = begin();
    let go = () => {};
    fakeOllama(() => ({ text: "Half a", hold: new Promise<void>((r) => (go = r)) }));
    const running = send(id, persona, "Tell");
    await vi.waitFor(() => expect(useChats.getState().coming.get(id)?.text).toBe("Half a"));
    stopAnswer(id);
    await running;
    go();
    const last = () => pathTo(useChats.getState().messages, useChats.getState().chats[0]!.tip).at(-1);
    expect(last()).toMatchObject({ text: "Half a", end: "stopped" });
    fakeOllama(() => ({ text: "Then", broken: true }));
    await send(id, persona, "More");
    expect(last()).toMatchObject({ text: "Then", end: "failed" });
    expect(useChats.getState().failed.get(id)?.trouble).toBe("unreachable");
  });

  it("says why there is no answer, and gets one the next time", async () => {
    const id = begin();
    fakeOllama(() => ({ status: 500, error: "out of memory" }));
    await send(id, persona, "Hi");
    expect(words()).toEqual(["Hi"]);
    expect(useChats.getState().failed.get(id)).toEqual({ trouble: "refused", detail: "out of memory" });
    fakeOllama(() => ({ thinking: "Hm" }));
    await tryAgain(id, persona);
    expect(useChats.getState().failed.get(id)?.trouble).toBe("silent");
    fakeOllama(() => "There");
    await tryAgain(id, persona);
    expect(words()).toEqual(["Hi", "There"]);
    expect(useChats.getState().failed.size).toBe(0);
  });

  it("is opened by a persona that does so", async () => {
    persona = { ...persona, roleplay: true, greeting: true, greetingInstructions: "Offer tea." };
    asked = fakeOllama(() => "*pours tea*");
    const id = begin();
    openByPersona(id, persona);
    openByPersona(id, persona);
    await quiet();
    expect(words()).toEqual(["*pours tea*"]);
    expect(asked).toHaveLength(1);
    expect(asked[0]!.messages[1]!.content).toContain("Offer tea.");
    expect(useChats.getState().chats[0]!.title).toBe("");
  });

  it("keeps the name somebody gave it", async () => {
    const id = begin();
    await send(id, persona, "Hi");
    await renameChat(id, " Supper ");
    await send(id, persona, "Again");
    await settle();
    expect(useChats.getState().chats[0]!.title).toBe("Supper");
  });
});

describe("open vaults", () => {
  let world: string;
  const isCheck = (a: Asked) => !a.messages.some((m) => m.role === "system");
  const chats = () => asked.filter((a) => !isTitle(a) && !isCheck(a));
  /** Looks up, writes, then answers. */
  const works = (a: Asked) => {
    if (isTitle(a) || isCheck(a)) return "It is 42.";
    const told = a.messages.filter((m) => m.role === "tool").length;
    if (!a.tools) return "I can't look.";
    if (told % 3 === 0 && a.messages.at(-1)!.role === "user") return { text: "Let me look.", calls: [{ name: "search_notes", arguments: { words: "pier" } }] };
    if (told % 3 === 1) return { calls: [{ name: "append_to_note", arguments: { vault: "World", path: "Harbour.md", text: "Rebuilt." } }, { name: "read_note", arguments: { vault: "Diary", path: "Today.md" } }] };
    return "It was rebuilt.";
  };
  beforeEach(async () => {
    asked = fakeOllama(works, { tools: true });
    world = (await addVault("World")).id;
    await addNote(world, "Harbour.md", "The pier burnt down.");
    const diary = await addVault("Diary");
    await addNote(diary.id, "Today.md", "Nobody may know of the pier.");
    persona = { ...persona, vaults: [{ vault: world, access: "write" }] };
  });

  it("are used at once: the model is looked at first, and every step is kept", async () => {
    const id = begin();
    await send(id, persona, "What of the pier?");
    expect(words()).toEqual(["What of the pier?", "Let me look.\n\nIt was rebuilt."]);
    const steps = pathTo(useChats.getState().messages, useChats.getState().chats[0]!.tip).at(-1)!.steps;
    expect(steps.map((s) => [s.tool, s.ok, s.at])).toEqual([["search_notes", true, 12], ["append_to_note", true, 12], ["read_note", false, 12]]);
    expect(steps[0]!.result).toContain("World/Harbour.md");
    expect(JSON.stringify(asked)).not.toContain("Nobody may know");
    expect(useNotes.getState().notes.find((n) => n.vault === world)!.text).toBe("The pier burnt down.\n\nRebuilt.");
    expect(chats()[0]!.messages[0]!.content).toContain("- World (read and write)");
    // The next time it still knows what it found.
    await send(id, persona, "Sure?");
    const roles = chats().at(-1)!.messages.map((m) => m.role);
    expect(roles.slice(0, 7)).toEqual(["system", "user", "assistant", "tool", "tool", "tool", "assistant"]);
    await settle();
  });

  it("are used at once though somebody else is just asking for the models", async () => {
    useModels.setState({ offered: new Map() });
    void loadOffers(useModels.getState().connections[0]!.id);
    await send(begin(), persona, "What of the pier?");
    expect(words().at(-1)).toContain("It was rebuilt.");
  });

  it("can be the chat's own, for reading only", async () => {
    const id = begin();
    persona = { ...persona, vaults: [] };
    await chooseForChat(id, { vaults: [{ vault: world, access: "read" }] });
    await send(id, persona, "What of the pier?");
    const last = pathTo(useChats.getState().messages, useChats.getState().chats[0]!.tip).at(-1)!;
    expect(last.steps.map((s) => s.ok)).toEqual([true, false, false]);
    expect(useNotes.getState().notes.find((n) => n.vault === world)!.text).toBe("The pier burnt down.");
    expect(useChats.getState().chats[0]!.vaults).toEqual([{ vault: world, access: "read" }]);
  });

  it("stay closed while private things are hidden, and to a model without tools", async () => {
    changeVault(world, { adult: true });
    setHidePrivate(true);
    await send(begin(), persona, "One");
    expect(asked.every((a) => !a.tools)).toBe(true);
    setHidePrivate(false);
    await disconnect(useModels.getState().connections[0]!.id);
    asked = fakeOllama(works);
    await connect("localhost:11434", "");
    await send(useChats.getState().chats[0]!.id, persona, "Two");
    expect(chats().at(-1)!.messages[0]!.content).not.toContain("World");
    expect(words().at(-1)).toBe("I can't look.");
  });

  it("don't keep a model going round for ever", async () => {
    asked = fakeOllama((a) => (isTitle(a) || isCheck(a) ? "It is 42." : { calls: [{ name: "list_notes", arguments: { vault: "World" } }] }), { tools: true });
    await send(begin(), persona, "Go");
    expect(chats().length).toBe(14);
    expect(useChats.getState().failed.size).toBe(1);
  });

  it("don't keep the app from locking while the model is looked at", async () => {
    const real = fetch;
    vi.stubGlobal("fetch", (to: string, init: RequestInit) => (String(init?.body).includes("get_weather") ? new Promise((_, no) => init.signal?.addEventListener("abort", () => no(new DOMException("Aborted", "AbortError")))) : real(to, init)));
    const id = begin();
    void send(id, persona, "Hi");
    await vi.waitFor(() => expect(useChats.getState().coming.get(id)?.checks).toBe(true));
    await keepAll();
    expect(words()).toEqual(["Hi"]);
  });
});

describe("what goes", () => {
  it("takes every version of its messages along, and a running answer", async () => {
    const id = begin();
    await send(id, persona, "Hi");
    await tryAgain(id, persona);
    fakeOllama(() => ({ text: "Half", hold: new Promise(() => {}) }));
    void send(id, persona, "More");
    await vi.waitFor(() => expect(useChats.getState().coming.get(id)?.text).toBe("Half"));
    await deleteChat(id);
    expect([await storage.list(chatType), await storage.list(messageType)]).toEqual([[], []]);
    expect(useChats.getState().messages.size).toBe(0);
  });
  it("goes with its persona, and a connection with what was found out", async () => {
    await send(begin(), persona, "Hi");
    await vi.waitFor(async () => expect(await storage.list(knownType)).toHaveLength(1));
    await deletePersona(persona);
    expect([await storage.list(chatType), await storage.list(messageType)]).toEqual([[], []]);
    await disconnect(useModels.getState().connections[0]!.id);
    expect([await storage.list(connectionType), await storage.list(knownType)]).toEqual([[], []]);
    expect((await storage.get(usualType, "model"))!.model).toBeNull();
  });
});

it("keeps an answer that is coming and what was being typed when the app locks", async () => {
  const id = begin();
  fakeOllama(() => ({ text: "Half", hold: new Promise(() => {}) }));
  void send(id, persona, "Hi");
  await vi.waitFor(() => expect(useChats.getState().coming.get(id)?.text).toBe("Half"));
  setUnsent(id, "And th");
  await keepAll();
  await startData(storage);
  await loadAllMessages();
  expect(words()).toEqual(["Hi", "Half"]);
  expect(useChats.getState().unsent.get(id)).toBe("And th");
  setUnsent(id, "");
  await keepAll();
  expect(await storage.list(unsentType)).toEqual([]);
});

it("shows in an open chat what another device has written, and deletes that too", async () => {
  const heard = new Set<() => void>();
  storage = { ...storage, watch: (collection, changed) => (collection === "chats" && heard.add(changed), () => {}) };
  await startData(storage);
  const id = begin();
  await send(id, persona, "Hi");
  await settle();
  const last = useChats.getState().chats[0]!.tip;
  await storage.put(messageType, { ...messageType.fresh("a"), chat: id, before: last, text: "From the phone" });
  await storage.put(messageType, { ...messageType.fresh("b"), chat: id, before: "a", by: "persona", text: "Hello, phone" });
  await storage.change(chatType, id, { tip: "b" });
  for (const h of heard) h();
  await vi.waitFor(() => expect(words(id).slice(-2)).toEqual(["From the phone", "Hello, phone"]));
  await storage.put(messageType, { ...messageType.fresh("c"), chat: id, before: "b", text: "Unseen" });
  await deleteChat(id);
  expect(await storage.list(messageType)).toEqual([]);
});
