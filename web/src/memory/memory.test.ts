// SPDX-License-Identifier: AGPL-3.0-or-later
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { type Note, noteType } from "../notes/note";
import { adultsOnly } from "../prompt/texts";
import { memoryTextId, places, rememberedIn, toldOf } from "./memory";
import { consolidation, consolidationRequest, extraction, extractionRequest, factsIn, unknownOf, withoutPasted } from "./texts";

const fact = (text: string, correction = false) => ({ text, correction });
const note = (path: string, text: string, createdAt: number, id = path): Note => ({ ...noteType.fresh(id), path, text, createdAt });

describe("what a model is told", () => {
  it("is Chatsundere's text", () => {
    const hash = (t: string) => createHash("sha256").update(t).digest("hex").slice(0, 12);
    expect({ extraction: hash(extraction), consolidation: hash(consolidation) }).toEqual({ extraction: "ef8f7fb8b764", consolidation: "51506abbf6bb" });
  });

  it("ends with the adults-only rule", () => {
    expect(extractionRequest("", [], ["I keep hens"], "").endsWith(adultsOnly)).toBe(true);
    expect(consolidationRequest("", [fact("Keeps hens")], "").endsWith(adultsOnly)).toBe(true);
  });

  it("holds what is known, what is new and what to watch for", () => {
    const looking = extractionRequest("Keeps hens.", [fact("Has a boat")], ["I sold the boat"], "boats");
    for (const part of ["## Existing Memory\nKeeps hens.", "- Has a boat", "focus on: boats.", "[1] I sold the boat"]) expect(looking).toContain(part);
    expect(consolidationRequest("Has a boat.", [fact("Sold the boat", true), fact("Likes tea")], "")).toContain("- [CORRECTION] Sold the boat\n- Likes tea");
  });
});

describe("a model's answer", () => {
  it("is understood as it should be, fenced, with a comma too many, and cut off", () => {
    const one = '{"content": "Keeps  hens", "category": "fact", "is_correction": false}';
    const both = [fact("Keeps hens"), fact("Sold the boat", true)];
    const two = '{"content": "Sold the boat", "is_correction": true}';
    expect(factsIn(`[${one}, ${two}]`)).toEqual(both);
    expect(factsIn(`Here you are:\n\`\`\`json\n[${one}, ${two},]\n\`\`\``)).toEqual(both);
    expect(factsIn(`[${one}, ${two}, {"content": "Has a si`)).toEqual(both);
    expect(factsIn(one)).toEqual([fact("Keeps hens")]);
  });

  it("may hold nothing", () => {
    for (const nothing of ["[]", "", "Nothing new.", '[{"content": " "}, {"content": 3}, null, "x"]']) expect(factsIn(nothing)).toEqual([]);
  });

  it("brings nothing that is known", () => {
    expect(unknownOf([fact("keeps HENS"), fact("Has a boat"), fact("Likes tea"), fact("likes  tea")], "She keeps hens.", [fact("has a boat")])).toEqual([fact("Likes tea")]);
  });
});

it("leaves out code, logs and data somebody pasted", () => {
  expect(withoutPasted("Look:\n```js\nlet a\n```\nIt fails.\n2026-01-01 10:00:00 boom\n{\"a\": 1, \"b\": 2}\nWhy?")).toBe("Look:\n\nIt fails.\n\nWhy?");
  expect(withoutPasted("I keep hens.")).toBe("I keep hens.");
});

describe("what is remembered", () => {
  const all = [note(`${places.facts}/b.md`, "Second", 2), note(places.text, "The text", 1, memoryTextId("p")), note(`${places.corrections}/a.md`, "First", 1), note(`${places.earlier}/1.md`, "Old", 1), note(`${places.earlier}/2.md`, "Older", 2), note("Chats/x.md", "Somebody else's", 1)];

  it("is one text, the facts in their order and earlier versions; other notes aren't touched", () => {
    const { text, facts, earlier } = rememberedIn("p", all);
    expect(text).toBe("The text");
    expect(facts.map((f) => [f.text, f.correction])).toEqual([["First", true], ["Second", false]]);
    expect(earlier.map((e) => e.text)).toEqual(["Older", "Old"]);
  });

  it("counts a text another device wrote at the same time as something new", () => {
    expect(rememberedIn("p", [...all, note("Automatic/Memory (conflict).md", "The other text", 3)]).facts.map((f) => f.text)).toEqual(["First", "Second", "The other text"]);
  });

  it("is told whole where it fits, and else the newest", () => {
    expect(toldOf({ text: "", facts: [] }, null)).toBe("");
    expect(toldOf({ text: "Keeps hens.", facts: [fact("Has a boat")] }, null)).toBe("What you remember about the user from your chats:\n<usermemory>\nKeeps hens.\n\n- Has a boat\n</usermemory>");
    const many = Array.from({ length: 100 }, (_, i) => fact(`Fact number ${i}`));
    const told = toldOf({ text: "", facts: many }, 2_000);
    expect(told).toContain("Fact number 99");
    expect(told).not.toContain("Fact number 0\n");
    expect(toldOf({ text: "long ".repeat(10_000), facts: [] }, 4_000).length).toBeLessThan(4_000);
  });
});
