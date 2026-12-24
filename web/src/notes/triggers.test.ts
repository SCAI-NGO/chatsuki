// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from "vitest";
import type { Attached } from "../chats/attached";
import { type Note, noteType, type NoteVault, vaultType } from "./note";
import { broughtIn, comesUp, tidyPhrases } from "./triggers";

const up = (phrase: string, text: string) => comesUp([phrase], text) !== undefined;

describe("a trigger phrase", () => {
  it("is found as whole words, whatever the capitals, spaces and apostrophes", () => {
    expect(up("roter drache", "Der Roter  Drache!")).toBe(true);
    expect(up("roter  Drache", "ein roter\ndrache")).toBe(true);
    expect(up("l'été", "Pendant L’ÉTÉ dernier")).toBe(true);
    expect(up("C++ (new)", "Is c++ (new) out?")).toBe(true);
    expect(up("cafe\u0301", "Im Café.")).toBe(true);
  });

  it("isn't found within a longer word", () => {
    expect(up("blume", "Die Blumen blühen")).toBe(false);
    expect(up("drache", "Drachenblut")).toBe(false);
    expect(up("tür", "Haustür")).toBe(false);
    expect(up("öl", "Köln")).toBe(false);
    expect(up("art", "Smart art")).toBe(true);
  });

  it("is found where a language writes no spaces, or puts endings onto words", () => {
    expect(up("港町", "昔の港町で")).toBe(true);
    expect(up("燈塔", "我在燈塔旁邊")).toBe(true);
    expect(up("등대", "등대에서 만나자")).toBe(true);
    expect(up("대", "등대에서")).toBe(false);
  });

  it("is kept once, without empty ones", () => {
    expect(tidyPhrases([" Red  Dragon", "red dragon", "", "  ", "Keep"])).toEqual(["Red Dragon", "Keep"]);
  });
});

const vault = (id: string, name = id): NoteVault => ({ ...vaultType.fresh(id), name });
const note = (id: string, more: Partial<Note>): Note => ({ ...noteType.fresh(id), vault: "v", path: `${id}.md`, text: `About ${id}`, ...more });
const said = (words: string, before = "", more: { notes: Note[]; given?: Attached[]; vaults?: NoteVault[]; most?: number }) =>
  broughtIn({ words, before, vaults: more.vaults ?? [vault("v", "World")], notes: more.notes, given: more.given ?? [], most: more.most ?? 8_000 });

describe("the notes a message brings in", () => {
  it("are those whose phrase comes up, from the open vaults only, in the vaults' order and then by age", () => {
    const notes = [note("c", { triggers: ["keep"], createdAt: 3 }), note("a", { triggers: ["moat", "keep"], createdAt: 1, path: "Places/A.md" }), note("x", { triggers: ["keep"], vault: "closed" }), note("w", { triggers: ["keep"], vault: "w", createdAt: 0 }), note("n", {})];
    const found = said("Into the keep", "", { notes, vaults: [vault("v", "World"), vault("w", "Work")] });
    expect(found.map((f) => f.name)).toEqual(["World/Places/A.md", "World/c.md", "Work/w.md"]);
    expect(found[0]).toEqual({ name: "World/Places/A.md", text: "About a", trigger: { note: "a", phrase: "keep" } });
  });

  it("listen to the persona only where they are told to, and never across the two", () => {
    const quiet = note("a", { triggers: ["red dragon"] });
    const open = note("b", { triggers: ["red dragon"], triggeredByPersona: true });
    expect(said("Go on", "The red dragon wakes", { notes: [quiet, open] }).map((f) => f.trigger!.note)).toEqual(["b"]);
    expect(said("dragon", "It is red", { notes: [open] })).toEqual([]);
  });

  it("don't come again while the model still has them, unless they were changed", () => {
    const a = note("a", { triggers: ["keep"] });
    expect(said("keep", "", { notes: [a], given: [{ name: "a.md", text: "About a" }] })).toEqual([]);
    expect(said("keep", "", { notes: [a], given: [{ name: "a.md", text: "About", trigger: { note: "a", phrase: "keep", cut: true } }] })).toEqual([]);
    expect(said("keep", "", { notes: [a], given: [{ name: "a.md", text: "Before", trigger: { note: "a", phrase: "keep" } }] })).toHaveLength(1);
  });

  it("have only so much room: the last one is cut, the others stay out", () => {
    const notes = ["a", "b", "c"].map((id, n) => note(id, { triggers: ["keep"], text: "x".repeat(60), createdAt: n }));
    const found = said("keep", "", { notes, most: 100 });
    expect(found.map((f) => [f.text.length, f.trigger!.cut])).toEqual([[60, undefined], [40, true]]);
    const many = Array.from({ length: 12 }, (_, n) => note(`n${n}`, { triggers: ["keep"], createdAt: n }));
    expect(said("keep", "", { notes: many })).toHaveLength(8);
    expect(said("keep", "", { notes: [note("e", { triggers: ["keep"], text: " \n" })] })).toEqual([]);
  });
});
