// SPDX-License-Identifier: AGPL-3.0-or-later
// @vitest-environment node
import "fake-indexeddb/auto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { newPersona, personaType, portraitType } from "../personas/persona";
import { Database } from "./database";
import type { Storage } from "./records";
import { openStorage } from "./sealed";

const open: (Storage & { close(): void })[] = [];
let number = 0;
const name = () => `test-${++number}`;
const start = async (db: string) => {
  const s = await openStorage(db);
  open.push(s);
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

  it("deletes", async () => {
    const s = await start(name());
    const p = newPersona();
    await s.put(personaType, p);
    await s.delete(personaType, p.id);
    expect(await s.list(personaType)).toEqual([]);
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

describe("reading a persona", () => {
  it("fills what is missing and mends what is broken", () => {
    const read = personaType.read({ id: "x", name: "Ren", age: 12, spot: "pink", temperature: 9, adult: "yes" });
    expect(read).toMatchObject({ name: "Ren", age: null, spot: "crimson", temperature: 0.85, adult: false, tonality: true, memory: true });
  });

  it("keeps what a newer version added", () => {
    expect(personaType.read({ id: "x", voice: { id: "v" } })).toHaveProperty("voice", { id: "v" });
  });
});

it("gives a new persona the colour used least", () => {
  const first = newPersona();
  const second = newPersona([first]);
  expect(second.spot).not.toBe(first.spot);
});
