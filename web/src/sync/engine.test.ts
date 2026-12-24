// SPDX-License-Identifier: AGPL-3.0-or-later
// @vitest-environment node
import "fake-indexeddb/auto";
import type { Kdf } from "@chatsuki/crypto";
import { afterEach, describe, expect, it } from "vitest";
import { type Chat, chatType, type Message, messageType, pathTo } from "../chats/chat";
import { connectionType, knownId, knownType, usualId, usualType } from "../models/records";
import { type Note, noteType, type NoteVault, vaultType } from "../notes/note";
import { newPersona, personaType, portraitType } from "../personas/persona";
import { pictureType, sightType } from "../pictures/picture";
import { generalType } from "../state/data";
import { openStorage, type Vaulted } from "../storage/sealed";
import { SyncEngine } from "./engine";
import { entryType } from "./entry";
import { FakeServer } from "./fakeRemote";
import { syncedTypes } from "./types";

const kdf: Kdf = async () => new Uint8Array(32);
const open: { storage: Vaulted; engine: SyncEngine }[] = [];
let number = 0;
async function device(server: FakeServer, trouble?: (when: "before" | "after") => void) {
  const storage = (await openStorage(`sync-${++number}`, undefined, kdf))!;
  const made = { storage, engine: new SyncEngine(storage, server.connect(trouble), syncedTypes) };
  open.push(made);
  return { ...made, sync: () => made.engine.run() };
}
type Device = Awaited<ReturnType<typeof device>>;
afterEach(() => {
  for (const { storage, engine } of open.splice(0)) {
    engine.stop();
    storage.close();
  }
});

const harbour: NoteVault = { ...vaultType.fresh("harbour"), name: "Harbour" };
const pier: Note = { ...noteType.fresh("pier"), vault: "harbour", path: "Pier.md", text: "It stands.", writtenAt: 1 };
const notes = async (d: Device) => (await d.storage.list(noteType)).sort((a, b) => a.path.localeCompare(b.path));

/** Two devices that both have the vault and the note. */
async function pair() {
  const server = new FakeServer();
  const [a, b] = [await device(server), await device(server)];
  await a.storage.put(vaultType, harbour);
  await a.storage.put(noteType, pier);
  await a.sync();
  await b.sync();
  return { server, a, b };
}
async function settle(...devices: Device[]) {
  for (let i = 0; i < 3; i++) for (const d of devices) await d.sync();
}

describe("syncing", () => {
  it("brings everything to a new device, bytes and unknown fields included", async () => {
    const server = new FakeServer();
    const [a, b] = [await device(server), await device(server)];
    const portrait = { id: "face", type: "image/webp", bytes: new Uint8Array([0, 255, 7]) };
    const ren = { ...newPersona(), name: "Ren", portrait: "face", fromLater: { x: 1 } };
    await a.storage.put(portraitType, portrait);
    await a.storage.put(personaType, ren);
    await a.storage.put(generalType, { ...generalType.fresh("general"), aboutMe: "Likes ships" });
    for (let i = 0; i < 8; i++) await a.storage.put(noteType, { ...pier, id: `n${i}`, path: `${i}.md` });
    await a.sync();
    await b.sync();
    expect(await b.storage.list(personaType)).toEqual([ren]);
    expect(await b.storage.list(portraitType)).toEqual([portrait]);
    expect((await b.storage.get(generalType, "general"))!.aboutMe).toBe("Likes ships");
    expect(await b.storage.list(noteType)).toHaveLength(8);
  });

  it("leaves on the device what isn't synced", async () => {
    const server = new FakeServer();
    const a = await device(server);
    await a.storage.put(generalType, generalType.fresh("lock"));
    await a.storage.put({ ...personaType, collection: "drafts" }, newPersona());
    await a.sync();
    expect(server.stored.size).toBe(0);
  });

  it("sends nothing twice", async () => {
    const { server, a, b } = await pair();
    const before = [...server.stored.values()].map((s) => s.rev);
    await settle(a, b);
    expect([...server.stored.values()].map((s) => s.rev)).toEqual(before);
  });

  it("puts into the trash everywhere, and brings back everywhere with what was changed meanwhile", async () => {
    const { a, b } = await pair();
    await a.storage.change(noteType, "pier", { deletedAt: 5 });
    await b.storage.change(noteType, "pier", { text: "It burnt down.", writtenAt: 9 });
    await settle(a, b);
    for (const d of [a, b]) expect(await notes(d)).toMatchObject([{ text: "It burnt down.", deletedAt: 5 }]);
    await b.storage.change(noteType, "pier", { deletedAt: null });
    await settle(a, b);
    expect(await notes(a)).toMatchObject([{ text: "It burnt down.", deletedAt: null }]);
  });

  it("brings a chat back from the trash with what was said elsewhere at the same time", async () => {
    const server = new FakeServer();
    const [a, b] = [await device(server), await device(server)];
    const ren = { ...newPersona(), name: "Ren" };
    await a.storage.put(personaType, ren);
    await a.storage.put(messageType, { ...messageType.fresh("m1"), chat: "c" });
    await a.storage.put(chatType, { ...chatType.fresh("c"), persona: ren.id, tip: "m1", usedAt: 1 });
    await settle(a, b);
    await a.storage.change(chatType, "c", { deletedAt: 5 });
    await b.storage.put(messageType, { ...messageType.fresh("m2"), chat: "c", before: "m1" });
    await b.storage.change(chatType, "c", { tip: "m2", usedAt: 6 });
    await settle(a, b);
    await a.storage.change(chatType, "c", { deletedAt: null });
    await settle(a, b);
    for (const d of [a, b]) {
      expect(await d.storage.list(chatType)).toMatchObject([{ tip: "m2", deletedAt: null }]);
      expect(await d.storage.list(messageType)).toHaveLength(2);
    }
  });

  it("deletes everywhere", async () => {
    const { a, b } = await pair();
    await a.storage.delete(noteType, "pier");
    await a.storage.delete(vaultType, "harbour");
    await settle(a, b);
    expect(await b.storage.list(noteType)).toEqual([]);
    expect(await b.storage.list(vaultType)).toEqual([]);
  });

  it("deletes a vault with hundreds of notes without bringing it back, whatever a device has read so far", async () => {
    const { server, a, b } = await pair();
    for (let i = 0; i < 150; i++) await a.storage.put(noteType, { ...pier, id: `n${i}`, path: `${i}.md` });
    await settle(a, b);
    for (const n of await a.storage.list(noteType)) await a.storage.delete(noteType, n.id);
    await a.storage.delete(vaultType, "harbour");
    await settle(a, b);
    expect(await b.storage.list(vaultType)).toEqual([]);
    expect([...server.stored.values()].filter((s) => s.value !== undefined)).toEqual([]);
  });

  it("keeps a record that is too large here, and says so", async () => {
    const { server, a } = await pair();
    await a.storage.put(noteType, { ...pier, id: "long", path: "Long.md", text: "x".repeat(1_100_000) });
    expect((await a.sync()).tooLarge).toEqual([{ collection: "notes", id: "long" }]);
    expect(server.stored.has("notes/long")).toBe(false);
    await a.storage.change(noteType, "long", { text: "short" });
    expect((await a.sync()).tooLarge).toEqual([]);
    expect(server.stored.has("notes/long")).toBe(true);
  });

  it("sends what is changed while it is sending", async () => {
    const { server, a, b } = await pair();
    let once = true;
    const c = await device(server, (when) => {
      if (when === "after" && once && server.stored.has("vaults/second")) {
        once = false;
        void c.storage.change(vaultType, "second", { about: "typed meanwhile" });
      }
    });
    await c.storage.put(vaultType, { ...harbour, id: "second" });
    await c.sync();
    await settle(c, a, b);
    expect((await b.storage.get(vaultType, "second"))!.about).toBe("typed meanwhile");
  });
});

describe("changed on two devices", () => {
  it("keeps changes of different fields", async () => {
    const { a, b } = await pair();
    await a.storage.change(vaultType, "harbour", { about: "Docks" });
    await b.storage.change(vaultType, "harbour", { adult: true });
    await settle(a, b);
    for (const d of [a, b]) expect(await d.storage.list(vaultType)).toEqual([{ ...harbour, about: "Docks", adult: true }]);
  });

  it("lets the last one to arrive win for a short field", async () => {
    const { a, b } = await pair();
    await a.storage.change(vaultType, "harbour", { name: "Port" });
    await b.storage.change(vaultType, "harbour", { name: "Haven" });
    await settle(a, b);
    for (const d of [a, b]) expect((await d.storage.get(vaultType, "harbour"))!.name).toBe("Haven");
  });

  it("keeps both texts of a note, the later one in its place", async () => {
    const { a, b } = await pair();
    await a.storage.change(noteType, "pier", { text: "It burnt down.", writtenAt: 9 });
    await b.storage.change(noteType, "pier", { text: "It was sold.", writtenAt: 5 });
    await settle(a, b);
    for (const d of [a, b]) {
      const [first, second, ...more] = await notes(d);
      expect(more).toEqual([]);
      expect(first).toMatchObject({ text: "It was sold.", vault: "harbour" });
      expect(first!.path).toMatch(/^Pier \(conflict, .+\)\.md$/);
      expect(second).toEqual({ ...pier, text: "It burnt down.", writtenAt: 9 });
    }
  });

  it("makes no copy where one text holds the other", async () => {
    const { a, b } = await pair();
    await a.storage.change(noteType, "pier", { text: "It stands. Still.", writtenAt: 5 });
    await b.storage.change(noteType, "pier", { text: "It stands. Still. Really.", writtenAt: 4 });
    await settle(a, b);
    expect(await notes(a)).toEqual([{ ...pier, text: "It stands. Still. Really.", writtenAt: 5 }]);
    expect(await notes(b)).toEqual(await notes(a));
  });

  it("puts both texts about the person below each other", async () => {
    const { a, b } = await pair();
    await a.storage.put(generalType, { ...generalType.fresh("general"), aboutMe: "Likes ships" });
    await b.storage.put(generalType, { ...generalType.fresh("general"), aboutMe: "Plays the cello", instructions: "Be brief" });
    await settle(a, b);
    for (const d of [a, b]) expect(await d.storage.get(generalType, "general")).toMatchObject({ aboutMe: "Likes ships\n\nPlays the cello", instructions: "Be brief" });
  });

  it("copies a persona whose instructions were changed twice", async () => {
    const { a, b } = await pair();
    const ren = { ...newPersona(), name: "Ren", instructions: "Calm" };
    await a.storage.put(personaType, ren);
    await settle(a, b);
    await a.storage.change(personaType, ren.id, { instructions: "Loud", tagline: "Shouts" });
    await b.storage.change(personaType, ren.id, { instructions: "Silent" });
    await settle(a, b);
    for (const d of [a, b]) {
      const all = (await d.storage.list(personaType)).sort((x, y) => x.name.length - y.name.length);
      expect(all.map((p) => p.instructions).sort()).toEqual(["Loud", "Silent"]);
      expect(all[0]).toMatchObject({ id: ren.id, name: "Ren", tagline: "Shouts" });
      expect(all[1]!.name).toMatch(/^Ren \(conflict/);
    }
  });

  it.each(["deleted first", "written first"])("keeps a note that was deleted here and written there, with its vault (%s)", async (order) => {
    const { a, b } = await pair();
    await a.storage.delete(noteType, "pier");
    await a.storage.delete(vaultType, "harbour");
    await b.storage.change(noteType, "pier", { text: "It burnt down.", writtenAt: 5 });
    await settle(...(order === "deleted first" ? [a, b] : [b, a]));
    for (const d of [a, b]) {
      expect((await notes(d)).map((n) => n.text)).toEqual(["It burnt down."]);
      expect(await d.storage.list(vaultType)).toEqual([harbour]);
    }
  });

  it("keeps a portrait whose persona was changed elsewhere", async () => {
    const { a, b } = await pair();
    const ren = { ...newPersona(), name: "Ren", portrait: "face" };
    await a.storage.put(portraitType, { id: "face", type: "image/webp", bytes: new Uint8Array([1]) });
    await a.storage.put(personaType, ren);
    await settle(a, b);
    await a.storage.delete(personaType, ren.id);
    await a.storage.delete(portraitType, "face");
    await b.storage.change(personaType, ren.id, { tagline: "Stays" });
    await settle(a, b);
    for (const d of [a, b]) {
      expect(await d.storage.list(personaType)).toHaveLength(1);
      expect(await d.storage.list(portraitType)).toHaveLength(1);
    }
  });

  it("keeps a text another tab or device wrote while somebody was typing", async () => {
    const { a } = await pair();
    await a.storage.change(noteType, "pier", { text: "Arrived meanwhile" });
    await a.storage.change(noteType, "pier", { text: "It stands. I typed", writtenAt: 5 }, { text: "It stands.", writtenAt: 1 });
    expect((await notes(a)).map((n) => n.text).sort()).toEqual(["Arrived meanwhile", "It stands. I typed"]);
  });
});

describe("a device that had data, or was disconnected", () => {
  it("adds its data to what is there and keeps both texts", async () => {
    const { server, a } = await pair();
    const c = await device(server);
    await c.storage.put(vaultType, { ...harbour, id: "own", name: "Own" });
    await c.storage.put(noteType, { ...pier, text: "Something else", writtenAt: 0 });
    await settle(c, a);
    for (const d of [a, c]) {
      expect((await d.storage.list(vaultType)).map((v) => v.name).sort()).toEqual(["Harbour", "Own"]);
      expect((await notes(d)).map((n) => n.text).sort()).toEqual(["It stands.", "Something else"]);
    }
  });
});

describe("a server that can't be relied on", () => {
  it("counts a write whose answer was lost", async () => {
    const { server, a, b } = await pair();
    let lose = false;
    const c = await device(server, (when) => {
      if (when === "after" && lose) throw new Error("lost");
    });
    await c.sync();
    await c.storage.change(noteType, "pier", { text: "Mine", writtenAt: 5 });
    // Everything is read already, so the first answer that is lost is the write's.
    await c.engine["pull"]();
    lose = true;
    await expect(c.engine["push"]()).rejects.toThrow("lost");
    lose = false;
    await c.storage.change(noteType, "pier", { text: "Mine, and more", writtenAt: 6 });
    await settle(c, a, b);
    for (const d of [a, b, c]) expect((await notes(d)).map((n) => n.text)).toEqual(["Mine, and more"]);
  });

  it("doesn't take an older revision for a change", async () => {
    const { server, a } = await pair();
    const old = structuredClone(server.stored.get("notes/pier")!);
    await a.storage.change(noteType, "pier", { text: "Newer", writtenAt: 5 });
    await a.sync();
    server.stored.set("notes/pier", { ...old, seq: 99 });
    expect((await a.sync()).suspicious).toBe(1);
    expect((await notes(a))[0]!.text).toBe("Newer");
    await a.storage.change(noteType, "pier", { text: "Newest", writtenAt: 6 });
    await a.sync();
    expect((await notes(a))[0]!.text).toBe("Newest");
  });

  it("brings one that was set back up to date", async () => {
    const { server, a, b } = await pair();
    const back = server.snapshot();
    await a.storage.change(noteType, "pier", { text: "Written since", writtenAt: 5 });
    await a.storage.put(noteType, { ...pier, id: "new", path: "New.md" });
    await settle(a, b);
    back();
    await b.storage.change(vaultType, "harbour", { about: "Docks" });
    await settle(b, a);
    for (const d of [a, b]) {
      expect((await notes(d)).map((n) => n.text)).toEqual(["It stands.", "Written since"]);
      expect((await d.storage.get(vaultType, "harbour"))!.about).toBe("Docks");
    }
  });

  it("reads everything again after a long absence, and deletes nothing on a guess", async () => {
    const { server, a, b } = await pair();
    await a.storage.delete(noteType, "pier");
    await a.sync();
    server.stored.delete("notes/pier");
    server.oldest = 1000;
    await b.sync();
    expect(await b.storage.list(noteType)).toEqual([pier]);
  });

  it("leaves alone what it can't open or doesn't know", async () => {
    const { server, a } = await pair();
    const remote = server.connect();
    const strange = new SyncEngine(a.storage, { ...remote, changes: async (since) => ({ ...(await remote.changes(since)), records: [{ state: "unreadable", collection: null, rev: 50 }, { state: "unreadable", collection: "notes", rev: 51 }, { state: "ok", collection: "canvases", key: "x", rev: 52, value: { id: "x" } }] }) }, syncedTypes);
    expect((await strange.run()).suspicious).toBe(1);
    expect(await a.storage.rows("canvases")).toEqual([]);
    expect(await a.storage.list(noteType)).toEqual([pier]);
    strange.stop();
  });
});

describe("a backup", () => {
  it("says nothing about the connection", async () => {
    const { a } = await pair();
    const file = Buffer.from(await (await a.storage.backup(1, "four grey herons")).arrayBuffer()).toString("latin1");
    expect(file).toContain("notes");
    for (const collection of ["sync", "device"]) expect(file).not.toContain(collection);
  });
});

/** A small generator with a seed, so that what fails can be run again. */
function random(seed: number) {
  let s = seed;
  return (n: number) => {
    s = (Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x9e3779b9) | 0;
    return ((s ^ (s >>> 13)) >>> 0) % n;
  };
}

describe("three devices that write, delete, lose the network and break off", () => {
  it.each(Array.from({ length: Number(process.env.SEEDS ?? 25) }, (_, i) => i + 1))("agree in the end and lose no text (seed %i)", async (seed) => {
    const pick = random(seed);
    const server = new FakeServer();
    let trouble = true;
    const flaky = () => {
      if (trouble && pick(4) === 0) throw new Error("no network");
    };
    const devices = await Promise.all([0, 1, 2].map(() => device(server, flaky)));
    /** Texts somebody wrote and nobody replaced or deleted knowingly. */
    const written = new Set<string>();
    let count = 0;
    for (let step = 0; step < 60; step++) {
      const d = devices[pick(3)]!;
      const here = await d.storage.list(noteType);
      const vaults = await d.storage.list(vaultType);
      const what = pick(8);
      const note = here[pick(Math.max(1, here.length))];
      if (what === 0 || vaults.length === 0) await d.storage.put(vaultType, { ...harbour, id: `v${++count}` });
      else if (what <= 2) {
        const text = `<${++count}>`;
        await d.storage.put(noteType, { ...pier, id: `n${count}`, vault: vaults[pick(vaults.length)]!.id, path: `${count}.md`, text, writtenAt: count });
        written.add(text);
      } else if (what <= 4 && note) {
        const text = `<${++count}>`;
        written.delete(note.text);
        await d.storage.change(noteType, note.id, { text, writtenAt: count });
        written.add(text);
      } else if (what === 5 && note) {
        written.delete(note.text);
        await d.storage.delete(noteType, note.id);
      } else if (what === 6 && pick(3) === 0) {
        const vault = vaults[pick(vaults.length)]!;
        for (const n of here.filter((n) => n.vault === vault.id)) {
          written.delete(n.text);
          await d.storage.delete(noteType, n.id);
        }
        await d.storage.delete(vaultType, vault.id);
      } else await d.sync().catch(() => {});
    }
    trouble = false;
    await settle(...devices, ...devices);
    const [a, ...others] = await Promise.all(devices.map(async (d) => ({ notes: (await d.storage.list(noteType)).sort((x, y) => x.id.localeCompare(y.id)), vaults: (await d.storage.list(vaultType)).sort((x, y) => x.id.localeCompare(y.id)) })));
    for (const o of others) expect(o).toEqual(a);
    const texts = a!.notes.map((n) => n.text).join();
    for (const text of written) expect(texts).toContain(text);
    for (const n of a!.notes) expect(a!.vaults.map((v) => v.id)).toContain(n.vault);
    expect((await devices[0]!.storage.list(entryType)).every((e) => Object.keys(e.was).length === 0 && !e.going)).toBe(true);
  });
});

describe("chats", () => {
  const ren = { ...newPersona(), id: "ren", name: "Ren" };
  const chat: Chat = { ...chatType.fresh("eggs"), persona: "ren", title: "Eggs", createdAt: 1, usedAt: 1 };
  /** Writes a message at the end of the chat, as the app does. */
  async function say(d: Device, id: string, at: number, change: Partial<Chat> = {}) {
    const kept = (await d.storage.get(chatType, "eggs"))!;
    await d.storage.put(messageType, { ...messageType.fresh(id), chat: "eggs", before: kept.tip, text: id, createdAt: at });
    await d.storage.change(chatType, "eggs", { ...change, tip: id, usedAt: at });
  }
  const shown = async (d: Device) => {
    const all = new Map((await d.storage.list(messageType)).map((m): [string, Message] => [m.id, m]));
    return pathTo(all, (await d.storage.get(chatType, "eggs"))?.tip ?? null).map((m) => m.id);
  };
  const messages = async (d: Device) => (await d.storage.list(messageType)).map((m) => m.id).sort();
  async function talking() {
    const server = new FakeServer();
    const [a, b] = [await device(server), await device(server)];
    await a.storage.put(personaType, ren);
    await a.storage.put(chatType, chat);
    await say(a, "one", 2);
    await say(a, "two", 3);
    await settle(a, b);
    return { server, a, b };
  }

  it("goes on elsewhere, with the models it uses", async () => {
    const { server, a, b } = await talking();
    const box = { ...connectionType.fresh("box"), address: "http://box:11434", key: "k" };
    const model = { connection: "box", model: "library/qwen:8b" };
    await a.storage.put(connectionType, box);
    await a.storage.put(knownType, { ...knownType.fresh(knownId(model)), ...model });
    await a.storage.put(usualType, { id: usualId, model });
    await say(b, "three", 4);
    await settle(a, b);
    expect(await shown(a)).toEqual(["one", "two", "three"]);
    expect(await b.storage.list(connectionType)).toEqual([box]);
    expect((await b.storage.get(knownType, knownId(model)))?.model).toBe(model.model);
    expect((await b.storage.get(usualType, usualId))?.model).toEqual(model);
    // The server has the messages before the chat that names them.
    const order = [...server.stored.values()].sort((x, y) => x.seq - y.seq).map((s) => s.key);
    expect(order.indexOf("three")).toBeLessThan(order.indexOf("eggs"));
  });

  it("written in on two devices, shows the later end and keeps the other", async () => {
    const { a, b } = await talking();
    await say(a, "later", 9);
    await say(b, "earlier", 8);
    await settle(a, b);
    for (const d of [a, b]) {
      expect(await shown(d)).toEqual(["one", "two", "later"]);
      expect(await messages(d)).toEqual(["earlier", "later", "one", "two"]);
      expect((await d.storage.get(chatType, "eggs"))!.usedAt).toBe(9);
    }
  });

  it.each([[0, 1], [1, 0]])("keeps the name the person gave it, whoever syncs first", async (first, second) => {
    const { a, b } = await talking();
    await a.storage.change(chatType, "eggs", { title: "Breakfast", named: "user" });
    await b.storage.change(chatType, "eggs", { title: "Eggs and rice", named: "model" });
    await settle([a, b][first]!, [a, b][second]!);
    for (const d of [a, b]) expect(await d.storage.get(chatType, "eggs")).toMatchObject({ title: "Breakfast", named: "user" });
  });

  async function remove(d: Device) {
    for (const id of await messages(d)) await d.storage.delete(messageType, id);
    await d.storage.delete(chatType, "eggs");
  }
  it.each([[0, 1], [1, 0]])("stays deleted, with what was written in it elsewhere, whoever syncs first", async (first, second) => {
    const { server, a, b } = await talking();
    await remove(a);
    await say(b, "three", 9);
    await settle([a, b][first]!, [a, b][second]!);
    for (const d of [a, b]) {
      expect(await d.storage.list(chatType)).toEqual([]);
      expect(await messages(d)).toEqual([]);
      expect(await d.storage.list(personaType)).toHaveLength(1);
    }
    expect([...server.stored.values()].filter((s) => s.value !== undefined).map((s) => s.collection)).toEqual(["personas"]);
  });

  it("leaves nothing behind when a page was closed in the middle of it, or an answer came in after it", async () => {
    const { server, a, b } = await talking();
    await remove(a);
    await a.sync();
    await b.sync();
    await b.storage.put(messageType, { ...messageType.fresh("late"), chat: "eggs", before: "two" });
    const again = new SyncEngine(b.storage, server.connect(), syncedTypes);
    await again.run();
    again.stop();
    await settle(a, b);
    for (const d of [a, b]) expect(await messages(d)).toEqual([]);
    expect(server.stored.get("messages/late")?.value).toBeUndefined();
  });

  it("a persona deleted elsewhere stays as long as there is a chat the other device didn't know", async () => {
    const { a, b } = await talking();
    await remove(a);
    await a.storage.delete(personaType, "ren");
    await b.storage.put(messageType, { ...messageType.fresh("new"), chat: "rice" });
    await b.storage.put(chatType, { ...chat, id: "rice", tip: "new" });
    await settle(a, b);
    for (const d of [a, b]) {
      expect((await d.storage.list(chatType)).map((c) => c.id)).toEqual(["rice"]);
      expect(await messages(d)).toEqual(["new"]);
      expect(await d.storage.list(personaType)).toHaveLength(1);
    }
  });

  const picture = (id: string) => ({ id, type: "image/jpeg", bytes: new Uint8Array([0, 255, 7]) });
  const pictures = async (d: Device) => (await d.storage.list(pictureType)).map((p) => p.id).sort();

  it("brings pictures with their descriptions, and sends no picture anew for a description", async () => {
    const { server, a, b } = await talking();
    await a.storage.put(pictureType, picture("eggs/pan"));
    await settle(a, b);
    expect(await b.storage.list(pictureType)).toEqual([picture("eggs/pan")]);
    const before = server.stored.get("pictures/eggs/pan")!.seq;
    await b.storage.put(sightType, { id: "eggs/pan", text: "A pan.", model: "eyes" });
    await settle(a, b);
    expect(await a.storage.list(sightType)).toEqual([{ id: "eggs/pan", text: "A pan.", model: "eyes" }]);
    expect(server.stored.get("pictures/eggs/pan")!.seq).toBe(before);
  });

  it("pictures go with their chat, also one that came in late or was never sent, and others stay", async () => {
    const { server, a, b } = await talking();
    await a.storage.put(pictureType, picture("eggs/pan"));
    await a.storage.put(pictureType, picture("rice/bowl"));
    await settle(a, b);
    await remove(a);
    await a.storage.delete(pictureType, "eggs/pan");
    await b.storage.put(pictureType, picture("eggs/unsent"));
    await a.sync();
    await b.sync();
    expect(await pictures(b)).toEqual(["rice/bowl"]);
    await b.storage.put(pictureType, picture("eggs/late"));
    const again = new SyncEngine(b.storage, server.connect(), syncedTypes);
    await again.run();
    again.stop();
    await settle(a, b);
    for (const d of [a, b]) expect(await pictures(d)).toEqual(["rice/bowl"]);
    expect([...server.stored].filter(([, s]) => s.collection === "pictures" && s.value !== undefined).map(([key]) => key)).toEqual(["pictures/rice/bowl"]);
  });

  it("sends pictures that were there before this page, without a connection until now", async () => {
    const server = new FakeServer();
    const [a, b] = [await device(server), await device(server)];
    a.engine.stop();
    await a.storage.put(pictureType, picture("eggs/pan"));
    const first = new SyncEngine(a.storage, server.connect(), syncedTypes);
    await first.run();
    first.stop();
    await b.sync();
    expect(await pictures(b)).toEqual(["eggs/pan"]);
  });

  it("a chat isn't given up because its messages came first", async () => {
    const { server } = await talking();
    server.pageSize = 1;
    const c = await device(server);
    await c.sync();
    expect(await shown(c)).toEqual(["one", "two"]);
  });
});
