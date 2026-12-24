// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { newPersona } from "../personas/persona";
import { endFrom, type Message, messageType, pathTo, sentStamp, stillRead, tidyTitle, titleFrom, tokensOf, turnsFor, versions } from "./chat";

let clock = 0;
const say = (id: string, before: string | null, by: Message["by"], text = id): Message => ({ ...messageType.fresh(id), chat: "c", before, by, text, createdAt: ++clock });
const mapOf = (...all: Message[]) => new Map(all.map((m) => [m.id, m]));
const persona = { ...newPersona(), timeAwareness: false };

describe("a chat's messages", () => {
  const all = mapOf(say("a", null, "user"), say("b", "a", "persona"), say("b2", "a", "persona"), say("c", "b2", "user"), say("d", "c", "persona"), say("a2", null, "user"));
  it("are read from the last one back", () => {
    expect(pathTo(all, "d").map((m) => m.id)).toEqual(["a", "b2", "c", "d"]);
    expect(pathTo(all, null)).toEqual([]);
    // One that isn't loaded yet ends it, and so does a circle, which only damage could make.
    expect(pathTo(mapOf(say("y", "x", "user")), "y").map((m) => m.id)).toEqual(["y"]);
    expect(pathTo(mapOf(say("x", "y", "user"), say("y", "x", "user")), "y")).toHaveLength(2);
  });
  it("know what else was written in their place", () => {
    const places = versions(all, "c");
    expect(places.get("b")).toEqual(["b", "b2"]);
    expect(places.get("a2")).toEqual(["a", "a2"]);
    expect(places.has("c")).toBe(false);
  });
  it("go on along the newest", () => {
    expect(endFrom(all, "a")).toBe("d");
    expect(endFrom(all, "b")).toBe("b");
    // Two within the same millisecond: the one that was added later.
    const [one, two] = [say("one", "a", "persona"), say("two", "a", "persona")];
    expect(endFrom(mapOf(one, { ...two, createdAt: one.createdAt }), "a")).toBe("two");
  });
});

describe("what the model gets", () => {
  it("begins with one system message and stamps what the user wrote", () => {
    const m = { ...say("a", null, "user", "Hi"), createdAt: Date.UTC(2026, 10, 18, 20, 14), offset: 60 };
    expect(sentStamp(m)).toBe("<sent>Wed 18 Nov 2026, 21:14</sent>");
    expect(turnsFor({ ...persona, timeAwareness: true }, "Rules", [m], null)).toEqual([{ role: "system", text: "Rules" }, { role: "user", text: "<sent>Wed 18 Nov 2026, 21:14</sent>\nHi" }]);
    expect(turnsFor(persona, "Rules", [m], null)[1]).toEqual({ role: "user", text: "Hi" });
  });
  it("lets the user begin, and two never speak twice in a row", () => {
    const path = [say("a", null, "persona", "Welcome"), say("b", "a", "user", "One"), say("c", "b", "user", "Two")];
    const turns = turnsFor({ ...persona, greetingInstructions: "Be warm." }, "Rules", path, null);
    expect(turns.map((t) => t.role)).toEqual(["system", "user", "assistant", "user"]);
    expect(turns[1]!.text).toContain("Be warm.");
    expect(turns[3]!.text).toBe("One\n\nTwo");
  });
  it("shows what was looked up only to a model that gets tools", () => {
    const step = { id: "abcdefghi", tool: "read_note", input: { path: "A.md" }, result: "Found", ok: true, note: null, at: 3 };
    const path = [say("a", null, "user", "Hi"), { ...say("b", "a", "persona", "Yes\n\nThere."), steps: [step] }, { ...say("c", "b", "persona", ""), steps: [{ ...step, at: 0 }] }];
    expect(turnsFor(persona, "Rules", path.slice(0, 2), null)).toHaveLength(3);
    const turns = turnsFor(persona, "Rules", path, null, [{ name: "read_note", description: "", input: {} }]);
    expect(turns.slice(2)).toEqual([
      { role: "assistant", text: "Yes", calls: [{ id: "abcdefghi", name: "read_note", input: { path: "A.md" } }] },
      { role: "tool", text: "Found", call: { id: "abcdefghi", name: "read_note" } },
      { role: "assistant", text: "There." },
      { role: "assistant", text: "", calls: [{ id: "abcdefghi", name: "read_note", input: { path: "A.md" } }] },
      { role: "tool", text: "Found", call: { id: "abcdefghi", name: "read_note" } },
      { role: "assistant", text: "…" },
    ]);
  });
  it("leaves out the oldest where it gets too long, many at once, and never the last one", () => {
    const long = "word ".repeat(200);
    const path: Message[] = [];
    for (let n = 0; n < 60; n++) path.push(say(`m${n}`, path.at(-1)?.id ?? null, n % 2 ? "persona" : "user", `${n} ${long}`));
    const beginnings = new Set<string>();
    for (let n = 41; n < 60; n += 2) {
      const turns = turnsFor(persona, "Rules", path.slice(0, n), 8_192);
      expect(turns.reduce((sum, t) => sum + tokensOf(t.text), 0)).toBeLessThan(8_192 * 0.76);
      expect(turns[1]!.role).toBe("user");
      expect(turns.at(-1)!.text).toBe(path[n - 1]!.text.trim() === "" ? "" : path[n - 1]!.text);
      beginnings.add(turns[1]!.text);
    }
    expect(beginnings.size).toBeLessThan(6);
    expect(turnsFor(persona, "Rules", [say("x", null, "user", long.repeat(50))], 4_096)).toHaveLength(2);
  });
});

describe("a title", () => {
  it("is the beginning until there is a better one", () => {
    expect(titleFrom("  What to\ncook? ")).toBe("What to cook?");
    expect(titleFrom("A sentence that goes on for much longer than any title in a list should be")).toBe("A sentence that goes on for much longer than any title in a…");
    expect([...titleFrom("月".repeat(80))]).toHaveLength(61);
  });
  it("loses what a model puts around it", () => {
    expect(tidyTitle('\n"Rice with eggs."\n')).toBe("Rice with eggs");
    expect(tidyTitle("**Rice with eggs**")).toBe("Rice with eggs");
    expect(tidyTitle("「卵ご飯」")).toBe("卵ご飯");
    expect(tidyTitle("Of course! ".repeat(20))).toBe("");
    expect(tidyTitle("")).toBe("");
  });
});

it("counts on the model reading only the last messages of a long chat", () => {
  const path = ["a", "b", "c", "d"].map((id, n) => say(id, null, n % 2 ? "persona" : "user", "x".repeat(350)));
  expect(stillRead(path, null)).toHaveLength(4);
  expect(stillRead(path, 500).map((m) => m.id)).toEqual(["c", "d"]);
  expect(stillRead(path, 10)).toEqual([]);
});
