// SPDX-License-Identifier: AGPL-3.0-or-later
// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { bookmarkType } from "../chats/bookmark";
import { type Chat, chatType, messageType } from "../chats/chat";
import { memoryVaultId } from "../memory/memory";
import { isMemoryVault, memoryVaultName, noteType, vaultType } from "../notes/note";
import { newPersona, personaType, portraitType } from "../personas/persona";
import { openChat, useChats } from "../state/chats";
import { changeGeneral, keepImport, saveNow, startData, trashPersona, useData } from "../state/data";
import { trashNote, trashVault, useNotes } from "../state/notes";
import { rememberedOf, writeMemory } from "../state/remembered";
import { useTrash } from "../state/trash";
import { pictureType, sightType } from "../pictures/picture";
import { memoryStorage } from "../storage/memory";
import type { Storage } from "../storage/records";
import { entryType } from "../sync/entry";
import { fixture } from "../test/archives";
import { parcelFrom } from "./foreign";
import { openExport } from "./open";
import { addTalk, emptyParcel, type Parcel } from "./parcel";
import { keepParcel } from "./write";

const drawPicture = vi.hoisted(() => vi.fn());
vi.mock("../pictures/draw", () => ({ drawPicture, drawPortrait: async () => ({ type: "image/webp", bytes: new Uint8Array([1]) }) }));

let storage: Storage;
beforeEach(async () => {
  drawPicture.mockReset().mockResolvedValue({ type: "image/jpeg", bytes: new Uint8Array([2]), width: 4, height: 3 });
  storage = memoryStorage();
  await startData(storage);
});
const account = async (name = "account.tar.gz"): Promise<Parcel> => {
  const opened = await openExport(fixture(name));
  if (opened.kind !== "parcel") throw new Error(opened.kind);
  return opened.parcel;
};
const bring = (parcel: Parcel) => keepImport(parcel, () => {});
const none = { personas: 0, chats: 0, messages: 0, pictures: 0, vaults: 0, notes: 0 };
/** A parcel with one chat of so many messages. */
const chatOf = (n: number, chat: Partial<Chat> = {}): Parcel => {
  const parcel = emptyParcel("Chatsundere");
  addTalk(parcel, { id: "c", persona: "p", title: "Tea", ...chat }, Array.from({ length: n }, (_, i) => ({ id: `m${i}`, by: i % 2 ? "persona" : "user", text: `Line ${i}`, createdAt: i + 1 })), [{ message: "m0", name: "Start" }]);
  return parcel;
};

describe("an import", () => {
  it("brings all that is in the file, and shows it", async () => {
    const shares: number[] = [];
    const report = await keepImport(await account(), (s) => shares.push(s));
    expect(report).toMatchObject({ added: { personas: 2, chats: 2, messages: 3, pictures: 1, vaults: 4, notes: 9 }, whole: true, unread: 0, general: "taken" });
    expect(report.added).toEqual(report.held);
    expect(shares).toEqual([...shares].sort((a, b) => a - b));
    expect(shares.at(-1)).toBe(1);
    expect(useData.getState().general).toMatchObject({ instructions: "Be brief.", aboutMe: "Likes lighthouses." });
    const mara = (await storage.get(personaType, "mara"))!;
    expect(await storage.get(portraitType, mara.portrait!)).toBeDefined();
    expect((await storage.get(noteType, "tides"))!.path).toBe("Tides basics.md");
    expect(await storage.list(bookmarkType)).toHaveLength(1);
  });

  it("lets a persona go on with what it remembers, unless it has begun to here", async () => {
    await bring(await account());
    expect(rememberedOf("mara")).toMatchObject({ text: "Robin has a boat.", facts: [{ text: "The boat is green." }, { text: "May sell it." }] });
    expect(useNotes.getState().vaults.filter(isMemoryVault)).toMatchObject([{ id: memoryVaultId("mara"), name: memoryVaultName("mara") }]);
    await writeMemory("mara", "Robin has sold it.");
    await saveNow();
    await bring(await account());
    expect(rememberedOf("mara")).toMatchObject({ text: "Robin has sold it.", facts: [{ text: "The boat is green." }, { text: "May sell it." }] });
  });

  it("changes nothing the second time, not even what was changed here since", async () => {
    await bring(await account());
    await storage.change(personaType, "mara", { name: "Maren" });
    await storage.change(noteType, "tides", { text: "My own words" });
    await storage.delete(bookmarkType, "h2");
    const report = await bring(await account());
    expect(report).toMatchObject({ added: none, whole: true, general: "taken" });
    expect(await storage.get(personaType, "mara")).toMatchObject({ name: "Maren" });
    expect(await storage.get(noteType, "tides")).toMatchObject({ text: "My own words" });
    expect(await storage.list(bookmarkType)).toEqual([]);
  });

  it("leaves texts about the person that are here already", async () => {
    changeGeneral({ aboutMe: "Something else" });
    await saveNow();
    expect((await bring(await account())).general).toBe("kept");
    expect(useData.getState().general).toMatchObject({ instructions: "Be brief.", aboutMe: "Something else" });
  });

  it("gives a chat that has grown its new messages, and shows its end", async () => {
    await bring(chatOf(2));
    expect((await bring(chatOf(4))).added).toEqual({ ...none, messages: 2 });
    expect(await storage.get(chatType, "c")).toMatchObject({ tip: "m3", usedAt: 4 });
    expect(useChats.getState().chats[0]).toMatchObject({ tip: "m3" });
  });

  it("doesn't move a chat in which somebody wrote on here", async () => {
    await bring(chatOf(2));
    await storage.put(messageType, { ...messageType.fresh("own"), chat: "c", before: "m1", text: "Written here" });
    await storage.change(chatType, "c", { tip: "own" });
    await bring(chatOf(4));
    expect(await storage.get(chatType, "c")).toMatchObject({ tip: "own" });
    expect(await storage.get(messageType, "m3")).toBeDefined();
  });

  it("brings a chat back under other ids if its deletion is on its way to other devices", async () => {
    await storage.put(entryType, { ...entryType.fresh("chats/c"), rev: 3, seen: 3 });
    expect(await bring(chatOf(2))).toMatchObject({ added: { chats: 1, messages: 2 }, whole: true });
    const [back] = await storage.list(chatType);
    expect(back!.id).not.toBe("c");
    expect((await storage.list(messageType)).every((m) => m.chat === back!.id)).toBe(true);
    expect(await storage.get(messageType, back!.tip!)).toMatchObject({ text: "Line 1" });
    expect((await bring(chatOf(2))).added).toEqual(none);
  });

  it("takes what is in the file back out of the trash", async () => {
    await bring(await account());
    await trashPersona("odo");
    await trashVault("novel");
    await trashNote("tides");
    await storage.change(chatType, "harbour", { deletedAt: 5 });
    await storage.put(noteType, { ...noteType.fresh("mine"), vault: "coast", path: "Tides basics.md" });
    await storage.put(vaultType, { ...vaultType.fresh("other"), name: "Novel" });
    const report = await bring(await account());
    expect(report).toMatchObject({ added: { personas: 1, chats: 1, messages: 0, vaults: 1, notes: 1 }, whole: true });
    expect(useTrash.getState()).toEqual({ personas: [], vaults: [], notes: [], chats: [] });
    expect(useNotes.getState().notes.find((n) => n.id === "tides")).toMatchObject({ path: "Tides basics 2.md" });
    expect(useNotes.getState().vaults.find((v) => v.id === "novel")).toMatchObject({ name: "Novel 2" });
  });

  it("knows the persona of an older file by its chats", async () => {
    await bring(await account());
    expect((await bring(await account("persona.tar.gz"))).added).toMatchObject({ personas: 0, chats: 0, messages: 0 });
    // One that doesn't say whose chats it holds.
    const parcel = { ...chatOf(2, { id: "harbour", persona: "somebody" }), personas: [{ ...newPersona(), id: "somebody" }], guessed: true };
    addTalk(parcel, { id: "later", persona: "somebody" }, [{ id: "l", by: "user", text: "Later" }]);
    expect((await bring(parcel)).added).toMatchObject({ personas: 0, chats: 1 });
    expect(await storage.get(chatType, "later")).toMatchObject({ persona: "mara" });
    expect(await storage.list(personaType)).toHaveLength(2);
  });

  it("keeps two things of one name apart", async () => {
    await storage.put(vaultType, { ...vaultType.fresh("own"), name: "coast" });
    await bring(await account());
    expect((await storage.get(vaultType, "coast"))!.name).toBe("Coast 2");
  });

  it("gives chats to a persona that is here", async () => {
    const p = { ...newPersona(), name: "Ilse" };
    await storage.put(personaType, p);
    const foreign = { from: "Grok" as const, broken: 0, chats: [{ id: "g", title: "Stars", createdAt: 1, usedAt: 2, left: {}, said: [{ id: "g1", by: "user" as const, text: "Hello" }] }] };
    expect((await bring(parcelFrom(foreign, new Set(["g"]), p.id))).added).toMatchObject({ personas: 0, chats: 1 });
    expect(await storage.get(chatType, "g")).toMatchObject({ persona: p.id });
  });

  it("goes on without a picture the browser can't read, and says when something didn't arrive", async () => {
    const parcel = await account();
    const lossy: Storage = { ...storage, add: (type, records, done) => storage.add(type, type.collection === "messages" ? records.slice(1) : records, done) };
    const report = await keepParcel(parcel, lossy, { instructions: "", aboutMe: "" }, () => {}, undefined, { portrait: () => Promise.reject(new Error("no picture")), picture: drawPicture });
    expect(report).toMatchObject({ unread: 1, whole: false });
    expect(await storage.get(personaType, "mara")).toMatchObject({ portrait: null });
  });

  it("keeps a picture as the chat's own, with what was seen in it", async () => {
    await bring(await account());
    const { pictures, files } = (await storage.get(messageType, "h1"))!;
    expect(pictures).toMatchObject([{ name: "pier.jpg", width: 4, height: 3 }]);
    expect(pictures[0]!.id).toMatch(/^harbour\//);
    expect(files.map((f) => f.name)).toEqual(["boats.txt", "lost.jpg"]);
    expect(await storage.get(pictureType, pictures[0]!.id)).toBeDefined();
    expect(await storage.get(sightType, pictures[0]!.id)).toMatchObject({ text: "A pier at dawn.", model: "Chatsundere" });
    expect((await bring(await account())).added).toEqual(none);
    expect(drawPicture).toHaveBeenCalledTimes(1);
  });

  it("gives a message that is here the pictures it had to do without, also where it is shown", async () => {
    drawPicture.mockRejectedValueOnce(new Error("unreadable"));
    expect(await bring(await account())).toMatchObject({ added: { pictures: 0 }, unread: 1, whole: true });
    expect(await storage.get(messageType, "h1")).toMatchObject({ pictures: [], files: [{ name: "boats.txt" }, { name: "lost.jpg" }, { name: "pier.jpg", text: "A pier at dawn." }] });
    await openChat("harbour");
    expect((await bring(await account())).added).toEqual({ ...none, pictures: 1 });
    expect(await storage.get(messageType, "h1")).toMatchObject({ pictures: [{ name: "pier.jpg" }], files: [{ name: "boats.txt" }, { name: "lost.jpg" }] });
    expect(useChats.getState().messages.get("h1")!.pictures).toHaveLength(1);
  });

  it("gives the pictures of a chat that comes back under other ids to that one", async () => {
    await storage.put(entryType, { ...entryType.fresh("chats/harbour"), rev: 3, seen: 3 });
    expect(await bring(await account())).toMatchObject({ added: { pictures: 1 }, whole: true });
    const [picture] = await storage.list(pictureType);
    expect(picture!.id).not.toMatch(/^harbour\//);
    expect((await storage.list(chatType)).some((c) => picture!.id.startsWith(`${c.id}/`))).toBe(true);
  });

  it("stops when there is no room for a picture, and goes on from there", async () => {
    const full: Storage = { ...storage, put: (type, record) => (type.collection === "pictures" ? Promise.reject(new Error("full")) : storage.put(type, record)) };
    const parcel = await account();
    await expect(keepParcel(parcel, full, { instructions: "", aboutMe: "" }, () => {})).rejects.toThrow("full");
    expect(await bring(parcel)).toMatchObject({ added: { pictures: 1 }, whole: true });
  });
});
