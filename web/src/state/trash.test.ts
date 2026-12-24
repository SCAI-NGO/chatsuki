// SPDX-License-Identifier: AGPL-3.0-or-later
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type Chat, chatType, type Message, messageType } from "../chats/chat";
import { memoryVaultName, noteType, vaultType } from "../notes/note";
import { newPersona, type Persona, personaType } from "../personas/persona";
import { memoryStorage } from "../storage/memory";
import type { Storage } from "../storage/records";
import { chatOf, deleteChat, quiet, restoreChat, trashChat, useChats } from "./chats";
import { useConnection } from "./connection";
import { addPersona, changePersona, emptyDue, restorePersona, startData, trashPersona, useData } from "./data";
import { addNote, addVault, restoreNote, restoreVault, trashNote, trashVault, useNotes } from "./notes";
import { trashDays, useTrash } from "./trash";
import { startTrashDuty } from "./trashDuty";

let storage: Storage;
let persona: Persona;
const chat = async (id: string, more: Partial<Chat> = {}) => {
  await storage.put(messageType, { ...messageType.fresh(`${id}-1`), chat: id, text: "Hello" } satisfies Message);
  await storage.put(chatType, { ...chatType.fresh(id), persona: persona.id, title: id, tip: `${id}-1`, ...more });
};
const later = (days: number) => Date.now() + days * 86_400_000;

beforeEach(async () => {
  storage = memoryStorage();
  persona = { ...newPersona(), name: "Ren" };
  await storage.put(personaType, persona);
});
afterEach(quiet);

describe("the trash", () => {
  it("takes a chat, keeps it over a new start and gives it back as it was", async () => {
    await chat("a");
    await startData(storage);
    await trashChat("a");
    expect(useChats.getState().chats).toEqual([]);
    expect(chatOf("a")).toBeUndefined();
    await startData(storage);
    expect(useChats.getState().chats).toEqual([]);
    expect(useTrash.getState().chats).toMatchObject([{ id: "a" }]);
    await restoreChat("a");
    expect(useTrash.getState().chats).toEqual([]);
    expect(await storage.get(chatType, "a")).toMatchObject({ title: "a", tip: "a-1", deletedAt: null });
    expect(await storage.list(messageType)).toHaveLength(1);
  });

  it("takes a persona with everything and leaves its chats as they are", async () => {
    await chat("a");
    await startData(storage);
    await trashPersona(persona.id);
    expect(useData.getState().personas).toEqual([]);
    expect((await storage.get(personaType, persona.id))!.deletedAt).toBeGreaterThan(0);
    await restorePersona(persona.id);
    expect(useData.getState().personas).toMatchObject([{ name: "Ren", deletedAt: null }]);
    expect(useChats.getState().chats).toHaveLength(1);
  });

  it("gives a note and a vault back under another name where theirs is taken", async () => {
    await startData(storage);
    const vault = await addVault("Kitchen");
    const note = await addNote(vault.id, "Sweets/Cake.md", "Butter");
    await trashNote(note.id);
    expect(useNotes.getState().notes).toEqual([]);
    await addNote(vault.id, "Sweets/Cake.md");
    await restoreNote(note.id);
    expect(useNotes.getState().notes.find((n) => n.id === note.id)).toMatchObject({ path: "Sweets/Cake 2.md", text: "Butter", deletedAt: null, writtenAt: note.writtenAt });
    await trashVault(vault.id);
    await addVault("kitchen");
    await restoreVault(vault.id);
    expect(useNotes.getState().vaults.map((v) => v.name).sort()).toEqual(["Kitchen (2)", "kitchen"]);
  });

  it("is emptied of what was in it for 30 days, and of all that belongs to it", async () => {
    await chat("a");
    await chat("b", { deletedAt: Date.now() });
    await startData(storage);
    const kitchen = await addVault("Kitchen");
    await storage.put(vaultType, { ...vaultType.fresh("m"), name: memoryVaultName(persona.id) });
    await storage.put(noteType, { ...noteType.fresh("n"), vault: "m" });
    const other = { ...newPersona(), name: "Ilse", vaults: [{ vault: kitchen.id, access: "read" as const }] };
    await addPersona(other);
    await trashNote((await addNote(kitchen.id, "Cake.md")).id);
    await trashVault(kitchen.id);
    await trashPersona(persona.id);
    await emptyDue(later(trashDays - 1));
    expect(await storage.list(chatType)).toHaveLength(2);
    expect((await storage.get(personaType, other.id))!.vaults).toHaveLength(1);
    await emptyDue(later(trashDays));
    expect(await storage.list(personaType)).toMatchObject([{ name: "Ilse", vaults: [] }]);
    for (const type of [chatType, messageType, vaultType, noteType] as const) expect(await storage.list(type as typeof chatType)).toEqual([]);
    expect(useTrash.getState()).toEqual({ personas: [], vaults: [], notes: [], chats: [] });
  });

  it("goes by what is kept and by what was just brought back, not by what is shown", async () => {
    await chat("a", { deletedAt: 1 });
    await storage.put(personaType, { ...persona, deletedAt: 1 });
    await startData(storage);
    await storage.change(chatType, "a", { deletedAt: null });
    await restorePersona(persona.id);
    await emptyDue();
    expect(await storage.list(chatType)).toHaveLength(1);
    expect(await storage.list(personaType)).toHaveLength(1);
  });

  it("holds nothing of what is deleted for good", async () => {
    await chat("a", { deletedAt: 1 });
    await startData(storage);
    await deleteChat("a");
    expect(useTrash.getState().chats).toEqual([]);
    expect(await storage.list(messageType)).toEqual([]);
  });

  it("still lets a persona in use be changed", async () => {
    await startData(storage);
    changePersona(persona.id, { name: "Rena" });
    expect(useData.getState().personas).toMatchObject([{ name: "Rena" }]);
  });
});

describe("the trash is emptied", () => {
  let stop = () => {};
  afterEach(() => {
    stop();
    vi.useRealTimers();
    useConnection.setState({ state: { kind: "none" } });
  });

  it("at the start and again after hours, on a device of its own", () => {
    vi.useFakeTimers();
    useConnection.setState({ state: { kind: "off" } });
    const empty = vi.fn(async () => {});
    stop = startTrashDuty(empty);
    expect(empty).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(5 * 3_600_000);
    expect(empty).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(2 * 3_600_000);
    expect(empty).toHaveBeenCalledTimes(2);
  });

  it("on one of several devices only once it knows what the others did", () => {
    const empty = vi.fn(async () => {});
    useConnection.setState({ state: { kind: "on", sync: { kind: "working" } } });
    stop = startTrashDuty(empty);
    useConnection.setState({ state: { kind: "on", sync: { kind: "stopped", problem: "unreachable" } } });
    useConnection.setState({ state: { kind: "arriving", question: { ask: "wait" } } });
    expect(empty).not.toHaveBeenCalled();
    useConnection.setState({ state: { kind: "on", sync: { kind: "synced", at: 1, tooLarge: [] } as never } });
    expect(empty).toHaveBeenCalledTimes(1);
  });
});
