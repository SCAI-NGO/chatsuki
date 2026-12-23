// SPDX-License-Identifier: AGPL-3.0-or-later
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { chatType, messageType, pathTo, unsentType } from "../chats/chat";
import { connectionType, knownType, usualType } from "../models/records";
import { newPersona, type Persona } from "../personas/persona";
import { memoryStorage } from "../storage/memory";
import type { Storage } from "../storage/records";
import { type Asked, fakeOllama } from "../test/models";
import { beginChat, deleteChat, loadAllMessages, openByPersona, openChat, quiet, renameChat, rewrite, send, setUnsent, showVersion, stopAnswer, tryAgain, useChats } from "./chats";
import { addPersona, deletePersona, keepAll, startData } from "./data";
import { connect, disconnect, useModels } from "./models";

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
