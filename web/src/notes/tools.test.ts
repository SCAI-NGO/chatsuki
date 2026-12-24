// SPDX-License-Identifier: AGPL-3.0-or-later
import { beforeEach, describe, expect, it } from "vitest";
import { memoryVaultName, type Note, type NoteVault, noteType, vaultType } from "./note";
import { aboutVaults, beforeStep, type Hands, openVaults, toolsFor, useTool } from "./tools";

const vault = (id: string, name: string, about = ""): NoteVault => ({ ...vaultType.fresh(id), name, about });
const world = vault("w", "World", "An island and its people");
const diary = vault("d", "Diary");
const secret = vault("s", "Secret");
const memory = vault("m", memoryVaultName("p"));
const all = [world, diary, secret, memory];
let notes: Note[];
const note = (id: string, of: string, path: string, text: string): Note => ({ ...noteType.fresh(id), vault: of, path, text });
const hands: Hands = {
  notes: () => notes,
  add: async (of, path, text) => {
    const made = note(`n${notes.length}`, of, path, text);
    notes = [...notes, made];
    return made;
  },
  change: async (id, text) => {
    notes = notes.map((n) => (n.id === id ? { ...n, text } : n));
  },
};
const open = openVaults(all, [{ vault: "w", access: "read" }, { vault: "d", access: "read" }, { vault: "m", access: "write" }], [{ vault: "w", access: "write" }]);
const use = (tool: string, input: Record<string, string>, room?: number) => useTool(tool, input, open, hands, room);

beforeEach(() => {
  notes = [note("h", "w", "Places/Harbour.md", "# Harbour\n\nThe pier burnt down in spring."), note("t", "d", "Today.md", "Rain, and the pier again."), note("x", "s", "Pier.md", "Nobody may know about the pier.")];
});

describe("the open vaults", () => {
  it("are those of the persona and of the chat, with the wider access, and never a memory", () => {
    expect(open.map((o) => [o.vault.name, o.write])).toEqual([["World", true], ["Diary", false]]);
    expect(aboutVaults(open)).toContain("- World (read and write): An island and its people\n- Diary (read only)\n");
    expect(aboutVaults([])).toBe("");
  });
  it("get tools that write only where one may write", () => {
    expect(toolsFor([])).toEqual([]);
    expect(toolsFor(open.slice(1)).map((t) => t.name)).toEqual(["search_notes", "list_notes", "read_note"]);
    expect(toolsFor(open).find((t) => t.name === "create_note")!.input).toMatchObject({ properties: { vault: { enum: ["World"] } }, required: ["vault", "path", "text"] });
  });
});

describe("reading", () => {
  it("finds, lists and opens what is open, and nothing else", async () => {
    const found = await use("search_notes", { words: "pier" });
    expect(found.result).toContain("World/Places/Harbour.md: ");
    expect(found.result).toContain("Diary/Today.md");
    expect(found.result).not.toContain("Nobody");
    expect((await use("search_notes", { words: "pier", vault: "diary" })).result).not.toContain("Harbour");
    expect((await use("search_notes", { words: "unicorn" })).ok).toBe(true);
    expect((await use("list_notes", { vault: "World" })).result).toBe("- Places/Harbour.md");
    expect((await use("read_note", { vault: "World", path: "World/places/harbour" })).note).toBe("h");
    for (const name of ["Secret", memory.name, ""]) expect(await use("read_note", { vault: name, path: "Pier.md" })).toMatchObject({ ok: false, note: null });
    expect((await use("search_notes", { words: "pier", vault: "Secret" })).ok).toBe(false);
  });
  it("puts what is near in meaning among what holds the words, only from what is open", async () => {
    const meant = [{ note: notes[1]!, line: "Rain" }, { note: notes[0]!, line: "burnt" }];
    let among: readonly Note[] = [];
    const near = async (of: readonly Note[]) => ((among = of), meant);
    const { result } = await useTool("search_notes", { words: "harbour" }, open, { ...hands, near });
    expect(among.map((n) => n.id)).toEqual(["h", "t"]);
    // Found by both, so first; each note once.
    expect(result.split("\n").map((l) => l.split(": ")[0])).toEqual(["- World/Places/Harbour.md", "- Diary/Today.md"]);
    expect((await useTool("search_notes", { words: "unicorn" }, open, { ...hands, near })).result).toContain("Today.md: Rain");
  });
  it("opens a long note in parts", async () => {
    notes = [note("l", "w", "Long.md", Array.from({ length: 100 }, (_, n) => `Line ${n + 1}`).join("\n"))];
    const first = await use("read_note", { vault: "World", path: "Long.md" }, 200);
    const next = /from_line (\d+)/.exec(first.result)![1]!;
    const second = await use("read_note", { vault: "World", path: "Long.md", from_line: next }, 200);
    expect(second.result.startsWith(`Line ${next}\n`)).toBe(true);
    expect((await use("read_note", { vault: "World", path: "Long.md", from_line: "99" }, 200)).result).toBe("Line 99\nLine 100");
  });
});

describe("writing", () => {
  const textOf = (id: string) => notes.find((n) => n.id === id)?.text;
  it("makes, adds and changes, and each can be taken back", async () => {
    const make = { vault: "World", path: "People/Ada", text: "Keeps the light." };
    const made = await use("create_note", make);
    expect(notes.at(-1)).toMatchObject({ vault: "w", path: "People/Ada.md", text: "Keeps the light." });
    expect(beforeStep({ tool: "create_note", input: make, ok: made.ok }, textOf(made.note!)!)).toBeNull();
    const add = { vault: "World", path: "Places/Harbour.md", text: "It was rebuilt." };
    const before = textOf("h")!;
    await use("append_to_note", add);
    expect(textOf("h")).toBe(`${before}\n\nIt was rebuilt.`);
    expect(beforeStep({ tool: "append_to_note", input: add, ok: true }, textOf("h")!)).toBe(before);
    const change = { vault: "World", path: "Places/Harbour.md", old_text: "in spring", new_text: "in $& autumn" };
    const then = textOf("h")!;
    await use("change_note", change);
    expect(textOf("h")).toContain("in $& autumn");
    expect(beforeStep({ tool: "change_note", input: change, ok: true }, textOf("h")!)).toBe(then);
    expect(beforeStep({ tool: "append_to_note", input: { text: "Else" }, ok: true }, textOf("h")!)).toBeUndefined();
  });
  it("can take back a deletion too", async () => {
    for (const gone of ["pier ", "n", "# Harbour\n\nThe pier burnt down in spring."]) {
      notes = [note("h", "w", "Places/Harbour.md", "# Harbour\n\nThe pier burnt down in spring.")];
      if (gone === "n") notes[0]!.text = "a b c n";
      const before = textOf("h")!;
      const step = await use("change_note", { vault: "World", path: "Places/Harbour.md", old_text: gone, new_text: "" });
      expect(textOf("h")).toBe(before.replace(gone, ""));
      expect(beforeStep({ tool: "change_note", input: step.input!, ok: true }, textOf("h")!)).toBe(before);
    }
  });
  it("never writes over a note, to a closed one, or where it isn't clear", async () => {
    const before = [...notes];
    expect((await use("create_note", { vault: "World", path: "places/harbour.md", text: "" })).result).toContain("already");
    expect((await use("create_note", { vault: "World", path: "../a:b.md", text: "" })).ok).toBe(false);
    for (const tool of ["create_note", "append_to_note", "change_note"]) {
      expect((await use(tool, { vault: "Diary", path: "Today.md", text: "x", old_text: "Rain", new_text: "Sun" })).ok).toBe(false);
      expect((await use(tool, { vault: "Secret", path: "Pier.md", text: "x", old_text: "pier", new_text: "" })).ok).toBe(false);
    }
    expect((await use("change_note", { vault: "World", path: "Places/Harbour.md", old_text: "r", new_text: "" })).ok).toBe(false);
    expect((await use("change_note", { vault: "World", path: "Places/Harbour.md", old_text: "", new_text: "x" })).ok).toBe(false);
    expect((await use("delete_note", { vault: "World", path: "Places/Harbour.md" })).ok).toBe(false);
    expect(notes).toEqual(before);
  });
});
