// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { findInNotes, foldersOf } from "./eidolon";
import { type Note, noteType, vaultType } from "./note";

let n = 0;
const note = (vault: string, path: string, text = ""): Note => ({ ...noteType.fresh(`n${n++}`), vault, path, text, writtenAt: n });

describe("a vault's notes through Eidolon", () => {
  it("are in their folders and in order", () => {
    const root = foldersOf([note("v", "Zoe.md"), note("v", "Places/Docks/Crane.md"), note("v", "Places/Harbour.md"), note("v", "Ada.md")]);
    expect(root.notes.map((x) => x.path)).toEqual(["Ada.md", "Zoe.md"]);
    expect(root.folders.map((f) => f.path)).toEqual(["Places"]);
    expect(root.folders[0]!.notes.map((x) => x.path)).toEqual(["Places/Harbour.md"]);
    expect(root.folders[0]!.folders[0]).toMatchObject({ name: "Docks", path: "Places/Docks" });
  });

  it("are found by their words, once each, and only in the vaults asked", async () => {
    const [a, b] = [vaultType.fresh("a"), vaultType.fresh("b")];
    const harbour = note("a", "Harbour.md", "# Piers\nThe third pier burnt down.\n\n# Tides\nThe pier floods in spring.");
    const notes = [harbour, note("a", "Ada.md", "She builds boats."), note("b", "Harbour.md", "Another pier.")];
    const found = await findInNotes([a], notes, "pier");
    expect(found.map((f) => f.note)).toEqual([harbour]);
    expect(found[0]!.line).toContain("pier");
    expect((await findInNotes([a, b], notes, "pier")).map((f) => f.note.vault).sort()).toEqual(["a", "b"]);
    expect(await findInNotes([a], notes, " ")).toEqual([]);
  });

  it("are read again once they were written", async () => {
    const v = vaultType.fresh("w");
    const before = note("w", "Ada.md", "She builds boats.");
    expect(await findInNotes([v], [before], "boats")).toHaveLength(1);
    const after = { ...before, text: "She builds clocks.", writtenAt: before.writtenAt + 1 };
    expect(await findInNotes([v], [after], "boats")).toEqual([]);
    expect(await findInNotes([v], [after], "clocks")).toHaveLength(1);
  });
});

it("hides nothing: a folder that is Kumbu²'s archive is a folder like any other here", async () => {
  const old = { ...noteType.fresh("old"), vault: "v", path: "_archive/Old.md", text: "bergamot" };
  expect(foldersOf([old]).folders).toMatchObject([{ name: "_archive", path: "_archive", notes: [old] }]);
  expect(await findInNotes([{ ...vaultType.fresh("v"), name: "V" }], [old], "bergamot")).toMatchObject([{ note: old }]);
});
