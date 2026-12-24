// SPDX-License-Identifier: AGPL-3.0-or-later
// @vitest-environment node
import "fake-indexeddb/auto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { pictureType } from "../pictures/picture";
import { newPersona, personaType, portraitType } from "../personas/persona";
import { Database, type VaultRow } from "./database";
import { type Kdf, newRecoveryKey, openRecord, openSlot, writeRecoveryKey } from "@chatsuki/crypto";
import { destroyStorage, lockedPasskeys, openBackup, openStorage, type PasskeyAnswer, type Vaulted } from "./sealed";

const open: Vaulted[] = [];
let number = 0;
const name = () => `test-${++number}`;
const start = async (db: string) => {
  const s = await openWith(db);
  if (!s) throw new Error("It is locked.");
  return s;
};
// The real Argon2id takes most of a second each time; kdf.test.ts has it.
const kdf: Kdf = async (passphrase, { salt }) => new Uint8Array(await crypto.subtle.digest("SHA-256", new Uint8Array([...salt, ...new TextEncoder().encode(passphrase)])));
const openWith = async (db: string, typed?: string | PasskeyAnswer) => {
  const s = await openStorage(db, typed, kdf);
  if (s) open.push(s);
  return s;
};
afterEach(() => open.splice(0).forEach((s) => s.close()));

/** Everything the database holds, as an onlooker with the files would see it. */
async function visible(db: string): Promise<string> {
  const d = await Database.open(db);
  const rows = [...(await d.list("personas")), ...(await d.list("portraits"))];
  d.close();
  return rows.map((r) => JSON.stringify(r) + Buffer.from(r.sealed).toString("latin1")).join();
}

describe("sealed storage", () => {
  it("gives back what was put, also after a restart", async () => {
    const db = name();
    const ilse = { ...newPersona(), name: "Ilse", tagline: "Finds the sentence you meant" };
    const first = await start(db);
    await first.put(personaType, ilse);
    expect(await first.list(personaType)).toEqual([ilse]);
    const second = await start(db);
    expect(await second.get(personaType, ilse.id)).toEqual(ilse);
    expect(await second.get(personaType, "nobody")).toBeUndefined();
  });

  it("writes nothing readable, not even the id", async () => {
    const db = name();
    const s = await start(db);
    const ilse = { ...newPersona(), name: "Ilse Vogel", instructions: "You edit manuscripts." };
    await s.put(personaType, ilse);
    await s.put(portraitType, { id: "p", type: "image/webp", bytes: new TextEncoder().encode("RIFF-picture") });
    const seen = await visible(db);
    expect(seen).toContain("personas");
    for (const word of ["Ilse", "manuscripts", ilse.id, "instructions", "RIFF"]) expect(seen).not.toContain(word);
  });

  it("adds many at once, only those that aren't there, and tells this tab as well", async () => {
    const s = await start(name());
    const first = { ...newPersona(), name: "First" };
    await s.put(personaType, first);
    const heard = vi.fn();
    s.watch(personaType.collection, heard);
    const more = Array.from({ length: 450 }, (_, i) => ({ ...newPersona(), name: `Persona ${i}` }));
    const done: number[] = [];
    expect(await s.add(personaType, [{ ...first, name: "Another" }, ...more], (n) => done.push(n))).toBe(450);
    expect(done).toEqual([200, 400, 451]);
    expect(heard).toHaveBeenCalled();
    expect((await s.list(personaType)).length).toBe(451);
    expect(await s.get(personaType, first.id)).toEqual(first);
    expect(await s.get(personaType, more[449]!.id)).toEqual(more[449]);
  });

  it("deletes", async () => {
    const s = await start(name());
    const p = newPersona();
    await s.put(personaType, p);
    await s.delete(personaType, p.id);
    expect(await s.list(personaType)).toEqual([]);
  });

  it("says which ids there are, whether it is told them or has to look", async () => {
    const s = await start(name());
    for (const id of ["c/1", "c/2", "d/1"]) await s.put(pictureType, { id, type: "image/jpeg", bytes: Uint8Array.of(1) });
    await s.put(personaType, newPersona());
    expect((await s.ids("pictures")).sort()).toEqual(["c/1", "c/2", "d/1"]);
    expect((await s.ids("pictures", ["c/2", "gone/1"])).sort()).toEqual(["c/1", "c/2", "d/1"]);
    expect(await s.ids("sights")).toEqual([]);
  });

  it("keeps the collections apart", async () => {
    const s = await start(name());
    await s.put(personaType, newPersona());
    await s.put(portraitType, { id: "p", type: "image/webp", bytes: Uint8Array.of(1, 2) });
    expect(await s.list(portraitType)).toEqual([{ id: "p", type: "image/webp", bytes: Uint8Array.of(1, 2) }]);
  });

  it("opens one vault for two tabs that start at once, and loses no write of either", async () => {
    const db = name();
    const [a, b] = await Promise.all([start(db), start(db)]);
    const p = newPersona();
    await Promise.all([a, b, a, b, a].map((s, i) => s.put(personaType, { ...p, name: `v${i}` })));
    const raw = await Database.open(db);
    expect((await raw.list("personas"))[0]!.revision).toBe(5);
    raw.close();
    expect(await a.get(personaType, p.id)).toEqual(await b.get(personaType, p.id));
  });

  it("changes only the fields named, also when another tab changes others at once", async () => {
    const db = name();
    const [a, b] = [await start(db), await start(db)];
    const p = { ...newPersona(), name: "Ren" };
    await a.put(personaType, p);
    await Promise.all([a.change(personaType, p.id, { tagline: "Listens" }), b.change(personaType, p.id, { age: 38 })]);
    expect(await a.get(personaType, p.id)).toEqual({ ...p, tagline: "Listens", age: 38 });
    expect(await a.change(personaType, "gone", { name: "x" })).toBeUndefined();
    expect(await a.list(personaType)).toHaveLength(1);
  });

  it("tells other tabs of a change, and only of the collection they watch", async () => {
    const db = name();
    const [a, b] = [await start(db), await start(db)];
    const [personas, portraits] = [vi.fn(), vi.fn()];
    b.watch("personas", personas);
    b.watch("portraits", portraits);
    await a.put(personaType, newPersona());
    await vi.waitFor(() => expect(personas).toHaveBeenCalledTimes(1));
    expect(portraits).not.toHaveBeenCalled();
  });
});

describe("the lock", () => {
  const locked = async () => {
    const db = name();
    const s = await start(db);
    const p = { ...newPersona(), name: "Ilse" };
    await s.put(personaType, p);
    const recovery = newRecoveryKey();
    await s.lock("four grey herons", recovery);
    return { db, s, p, recovery: writeRecoveryKey(recovery) };
  };

  it("lets nobody in without the passphrase or the recovery key", async () => {
    const { db, p, recovery } = await locked();
    for (const typed of [undefined, "", "four grey heron", writeRecoveryKey(newRecoveryKey())]) expect(await openWith(db, typed)).toBeNull();
    const [byPassphrase, byRecovery] = [await openWith(db, "four grey herons"), await openWith(db, recovery)];
    expect([byPassphrase!.openedBy, byRecovery!.openedBy]).toEqual(["passphrase", "recovery"]);
    for (const s of [byPassphrase, byRecovery]) expect(await s!.list(personaType)).toEqual([p]);
  });

  it("leaves nothing in the database that opens it: no device key, and no record under the key that was beside them", async () => {
    const db = name();
    const s = await start(db);
    await s.put(personaType, newPersona());
    const raw = await Database.open(db);
    const before = await raw.all();
    await s.lock("four grey herons", newRecoveryKey());
    const after = await raw.all();
    raw.close();
    expect(after.row).not.toHaveProperty("deviceKey");
    expect(after.row!.slots.map((x) => x.kind)).toEqual(["passphrase", "recovery"]);
    expect(after.row!.id).not.toBe(before.row!.id);
    const old = await cryptoOpen(before.row!);
    expect(await openRecord(old, before.records[0]!)).toBeTruthy();
    for (const r of after.records) await expect(openRecord(old, r)).rejects.toThrow();
  });

  it("goes on working where it was set, and says so", async () => {
    const { s, p } = await locked();
    expect(s.locked).toBe(true);
    await s.change(personaType, p.id, { tagline: "Edits" });
    expect(await s.list(personaType)).toEqual([{ ...p, tagline: "Edits" }]);
    expect(await s.opens("four grey herons")).toBe(true);
    expect(await s.opens("wrong")).toBe(false);
  });

  it("doesn't take the recovery key for the passphrase when it is asked for that", async () => {
    const { s, recovery } = await locked();
    expect(await s.opens(recovery)).toBe(false);
  });

  it("forgets the old passphrase and recovery key when they change", async () => {
    const { db, s, p, recovery } = await locked();
    await s.lock("two red foxes", newRecoveryKey());
    for (const old of ["four grey herons", recovery]) expect(await openWith(db, old)).toBeNull();
    expect(await (await openWith(db, "two red foxes"))!.list(personaType)).toEqual([p]);
  });

  it("goes away again", async () => {
    const { db, s, p } = await locked();
    await s.unlock();
    expect(s.locked).toBe(false);
    expect(await (await start(db)).list(personaType)).toEqual([p]);
  });

  it("loses nothing that is written while it is set", async () => {
    const db = name();
    const s = await start(db);
    const people = Array.from({ length: 12 }, (_, i) => ({ ...newPersona(), name: `p${i}` }));
    await Promise.all(people.slice(0, 4).map((p) => s.put(personaType, p)));
    await Promise.all([
      ...people.slice(4, 8).map((p) => s.put(personaType, p)),
      s.lock("four grey herons", newRecoveryKey()),
      ...people.slice(8).map((p) => s.put(personaType, p)),
      s.change(personaType, people[0]!.id, { tagline: "changed" }),
      s.list(personaType),
    ]);
    const kept = await (await openWith(db, "four grey herons"))!.list(personaType);
    expect(kept.map((p) => p.name).sort()).toEqual(people.map((p) => p.name).sort());
    expect(kept.find((p) => p.id === people[0]!.id)!.tagline).toBe("changed");
  });

  it("tells the other tabs to open anew, and lets them write nothing with the old key", async () => {
    const db = name();
    const [a, b] = [await start(db), await start(db)];
    const heard = vi.fn();
    b.onMessage(heard);
    await a.lock("four grey herons", newRecoveryKey());
    await expect(b.put(personaType, newPersona())).rejects.toThrow(/another tab/);
    await expect(b.delete(personaType, "x")).rejects.toThrow(/another tab/);
    await vi.waitFor(() => expect(heard).toHaveBeenCalledWith("reopen"));
    expect(await a.list(personaType)).toEqual([]);
  });

  it("deletes everything, open or not", async () => {
    const { db, s } = await locked();
    await destroyStorage(db);
    await expect(s.put(personaType, newPersona())).rejects.toThrow();
    const raw = await Database.open(db);
    expect(await raw.all()).toEqual({ row: undefined, records: [] });
    raw.close();
    expect(await (await start(db)).list(personaType)).toEqual([]);
  });
});

/** A passkey, whose secret depends on what it is asked with, as a real one's does. */
function passkey(id: number) {
  const answer = async (salt: Uint8Array): Promise<PasskeyAnswer> => ({ id: Uint8Array.of(id, id), secret: new Uint8Array(await crypto.subtle.digest("SHA-256", new Uint8Array([id, ...salt]))), transports: ["internal"] });
  return { id: Uint8Array.of(id, id), answer };
}

describe("a passkey", () => {
  const words = "four grey herons";
  const withPasskeys = async (...keys: ReturnType<typeof passkey>[]) => {
    const db = name();
    const s = await start(db);
    const p = { ...newPersona(), name: "Ilse" };
    await s.put(personaType, p);
    await s.lock(words, newRecoveryKey());
    const { salt } = await s.passkeys();
    for (const k of keys) expect(await s.addPasskey(words, salt, await k.answer(salt), 7)).toBe(true);
    return { db, s, p, salt };
  };
  const [one, two] = [passkey(1), passkey(2)];

  it("opens a locked app, as does the passphrase still", async () => {
    const { db, p, salt } = await withPasskeys(one, two);
    expect(await openWith(db)).toBeNull();
    const kept = (await lockedPasskeys(db))!;
    expect(kept.salt).toEqual(salt);
    expect(kept.all).toMatchObject([{ id: one.id, transports: ["internal"], addedAt: 7 }, { id: two.id }]);
    for (const k of [one, two]) {
      const s = (await openWith(db, await k.answer(salt)))!;
      expect([s.openedBy, s.locked]).toEqual(["passkey", true]);
      expect(await s.list(personaType)).toEqual([p]);
    }
    expect((await openWith(db, words))!.openedBy).toBe("passphrase");
  });

  it("opens nothing with another secret, or in another's name", async () => {
    const { db, salt } = await withPasskeys(one, two);
    const right = await one.answer(salt);
    for (const wrong of [await passkey(3).answer(salt), await one.answer(new Uint8Array(32)), { ...right, id: two.id }]) expect(await openWith(db, wrong)).toBeNull();
  });

  it("is added only by who knows the passphrase, and only with the salt it is asked with later", async () => {
    const { s, salt } = await withPasskeys(one);
    expect(await s.addPasskey("four grey hens", salt, await two.answer(salt), 1)).toBe(false);
    const other = new Uint8Array(32);
    await expect(s.addPasskey(words, other, await two.answer(other), 1)).rejects.toThrow();
    expect((await s.passkeys()).all).toHaveLength(1);
  });

  it("opens nothing after a change of the lock until it is confirmed", async () => {
    const { db, s, p, salt } = await withPasskeys(one, two);
    await s.lock("two red foxes", newRecoveryKey());
    const after = await s.passkeys();
    expect(after.salt).not.toEqual(salt);
    expect(after.all.map((k) => [k.id, k.slot])).toEqual([[one.id, undefined], [two.id, undefined]]);
    for (const asked of [salt, after.salt]) expect(await openWith(db, await one.answer(asked))).toBeNull();
    expect(await s.addPasskey("two red foxes", after.salt, await one.answer(after.salt), 9)).toBe(true);
    expect(await (await openWith(db, await one.answer(after.salt)))!.list(personaType)).toEqual([p]);
    // Still the one from then, and only that one.
    expect((await s.passkeys()).all.map((k) => [k.addedAt, Boolean(k.slot)])).toEqual(expect.arrayContaining([[7, true], [7, false]]));
    expect((await s.passkeys()).all).toHaveLength(2);
  });

  it("opens nothing once it is removed", async () => {
    const { db, s, salt } = await withPasskeys(one, two);
    await s.removePasskey(one.id);
    expect(await openWith(db, await one.answer(salt))).toBeNull();
    expect(await openWith(db, await two.answer(salt))).not.toBeNull();
  });

  it("goes with the lock", async () => {
    const { db, s } = await withPasskeys(one);
    await s.unlock();
    expect(await lockedPasskeys(db)).toBeUndefined();
  });

  it("stays out of a backup, and stays when one comes back, also one added in another tab", async () => {
    const { db, s, salt } = await withPasskeys(one);
    const other = (await openWith(db, words))!;
    await other.addPasskey(words, salt, await two.answer(salt), 8);
    const file = await s.backup(1);
    expect(Buffer.from(await file.arrayBuffer()).toString("latin1")).not.toContain("passkey");
    await s.restore((await openBackup(file, words, kdf))!);
    for (const k of [one, two]) expect(await openWith(db, await k.answer(salt))).not.toBeNull();
  });
});

/** The vault as somebody opens it who has a copy of its row and the browser's key store. */
const cryptoOpen = (row: VaultRow) => openSlot(row.id, row.slots[0]!, row.deviceKey!);

describe("a backup", () => {
  const filled = async () => {
    const s = await start(name());
    const portrait = { id: "face", type: "image/webp", bytes: Uint8Array.of(1, 2, 3) };
    const p = { ...newPersona(), name: "Ilse", portrait: "face" };
    await s.put(portraitType, portrait);
    await s.put(personaType, p);
    // A kind of record that this version doesn't know.
    await s.put({ ...personaType, collection: "voices" }, { ...newPersona(), id: "v" });
    return { s, p, portrait };
  };

  it("brings everything back on another device, without its key coming along", async () => {
    const { s, p, portrait } = await filled();
    const file = await s.backup(1_800_000_000_000, "six blue doors");
    expect(await openBackup(file, "six blue door", kdf)).toBeNull();
    const opened = (await openBackup(file, "six blue doors", kdf))!;
    expect(opened.madeAt).toBe(1_800_000_000_000);
    const db = name();
    const other = await start(db);
    await other.put(personaType, { ...newPersona(), name: "goes" });
    await other.restore(opened);
    expect(await other.list(personaType)).toEqual([p]);
    expect(await other.list(portraitType)).toEqual([portrait]);
    expect(await other.list({ ...personaType, collection: "voices" })).toHaveLength(1);
    // How the device opens has nothing to do with the file.
    expect((await openWith(db))!.openedBy).toBe("device");
    await other.change(personaType, p.id, { tagline: "goes on" });
    expect((await other.get(personaType, p.id))!.tagline).toBe("goes on");
  });

  it("of a locked app opens with its passphrase and recovery key, also after they changed", async () => {
    const { s, p } = await filled();
    const recovery = newRecoveryKey();
    await s.lock("four grey herons", recovery);
    const file = await s.backup(1);
    await s.lock("two red foxes", newRecoveryKey());
    expect(await openBackup(file, "two red foxes", kdf)).toBeNull();
    for (const typed of ["four grey herons", writeRecoveryKey(recovery)]) {
      const opened = (await openBackup(file, typed, kdf))!;
      await s.restore(opened);
      expect(await s.list(personaType)).toEqual([p]);
    }
    expect(await s.opens("two red foxes")).toBe(true);
  });

  it("without a lock is never made without a passphrase", async () => {
    const { s } = await filled();
    await expect(s.backup(1)).rejects.toThrow();
  });

  it("raises every revision when it comes back, so that none is used twice", async () => {
    const db = name();
    const s = await start(db);
    const p = { ...newPersona(), name: "Ren" };
    await s.put(personaType, p);
    const opened = (await openBackup(await s.backup(1, "six blue doors"), "six blue doors", kdf))!;
    for (let i = 0; i < 4; i++) await s.change(personaType, p.id, { age: 20 + i });
    await s.restore(opened);
    const raw = await Database.open(db);
    expect((await raw.list("personas")).map((r) => r.revision)).toEqual([6]);
    raw.close();
    expect(await s.get(personaType, p.id)).toEqual(p);
  });

  it("that was tampered with changes nothing", async () => {
    const { s } = await filled();
    const bytes = new Uint8Array(await (await s.backup(1, "six blue doors")).arrayBuffer());
    await expect(openBackup(new Blob([bytes.slice(0, -5)]), "six blue doors", kdf)).rejects.toThrow();
    const opened = (await openBackup(new Blob([bytes]), "six blue doors", kdf))!;
    opened.records[1]!.sealed[9]! ^= 1;
    await expect(s.restore(opened)).rejects.toThrow();
    expect(await s.list(personaType)).toHaveLength(1);
  });
});

describe("reading a persona", () => {
  it("fills what is missing and mends what is broken", () => {
    const read = personaType.read({ id: "x", name: "Ren", age: 12, spot: "pink", temperature: 9, adult: "yes" });
    expect(read).toMatchObject({ name: "Ren", age: null, spot: "crimson", temperature: 0.85, adult: false, tonality: true, memory: true });
  });

  it("keeps what a newer version added", () => {
    expect(personaType.read({ id: "x", later: { id: "v" } })).toHaveProperty("later", { id: "v" });
  });
});

it("gives a new persona the colour used least", () => {
  const first = newPersona();
  const second = newPersona([first]);
  expect(second.spot).not.toBe(first.spot);
});
