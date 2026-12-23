// SPDX-License-Identifier: AGPL-3.0-or-later
import { beforeEach, describe, expect, it, vi } from "vitest";
import { memoryVaultName, noteType, vaultType } from "../notes/note";
import { newPersona, personaType } from "../personas/persona";
import { memoryStorage } from "../storage/memory";
import type { Storage } from "../storage/records";
import { addPersona, deletePersona, deleteVault, saveNow, startData, useData } from "./data";
import { addNote, addVault, changeNote, changeVault, deleteNote, useNotes } from "./notes";

let storage: Storage;
beforeEach(async () => {
  storage = memoryStorage();
  await startData(storage);
});

describe("vaults and notes", () => {
  it("show a change at once and keep it", async () => {
    const vault = await addVault(" Harbour ");
    const note = await addNote(vault.id, "Pier.md");
    changeVault(vault.id, { about: "Docks" });
    changeNote(note.id, { text: "It burnt" });
    changeNote(note.id, { text: "It burnt down" });
    expect(useNotes.getState().notes[0]!.text).toBe("It burnt down");
    expect(useData.getState().saving).toBe("saving");
    expect((await storage.get(noteType, note.id))!.text).toBe("");
    await saveNow();
    expect(await storage.list(noteType)).toMatchObject([{ vault: vault.id, path: "Pier.md", text: "It burnt down" }]);
    expect(await storage.list(vaultType)).toMatchObject([{ name: "Harbour", about: "Docks" }]);
    expect(useData.getState().saving).toBe("saved");
  });

  it("say when a note wasn't kept, and keep it the next time", async () => {
    const note = await addNote((await addVault("Harbour")).id, "Pier.md");
    const failing = vi.spyOn(storage, "change").mockRejectedValueOnce(new Error("full"));
    changeNote(note.id, { text: "It burnt down" });
    await saveNow();
    expect(useData.getState().saving).toBe("failed");
    failing.mockRestore();
    await saveNow();
    expect((await storage.get(noteType, note.id))!.text).toBe("It burnt down");
  });

  it("don't show an older text because another tab's change was being read while this one was kept", async () => {
    let told = () => {};
    vi.spyOn(storage, "watch").mockImplementation((collection, changed) => {
      if (collection === noteType.collection) told = changed;
      return () => {};
    });
    await startData(storage);
    const note = await addNote((await addVault("Harbour")).id, "Pier.md");
    const before = await storage.list(noteType);
    let read = (_: never) => {};
    vi.spyOn(storage, "list").mockReturnValueOnce(new Promise((resolve) => (read = resolve)));
    told();
    changeNote(note.id, { text: "It burnt down" });
    await saveNow();
    read(before as never);
    await new Promise((done) => setTimeout(done));
    expect(useNotes.getState().notes[0]!.text).toBe("It burnt down");
  });

  it("don't bring back a note deleted while a change waited", async () => {
    const note = await addNote((await addVault("Harbour")).id, "Pier.md");
    changeNote(note.id, { text: "It burnt down" });
    await deleteNote(note.id);
    await saveNow();
    expect(await storage.list(noteType)).toEqual([]);
  });

  it("go together, and nobody keeps a way into a deleted vault", async () => {
    const [gone, stays] = [await addVault("Harbour"), await addVault("Kitchen")];
    await addNote(gone.id, "Pier.md");
    const kept = await addNote(stays.id, "Soup.md");
    const grants = [gone.id, stays.id].map((vault) => ({ vault, access: "read" as const }));
    await addPersona({ ...newPersona(), vaults: grants });
    await deleteVault(gone.id);
    expect(await storage.list(noteType)).toEqual([kept]);
    expect(await storage.list(vaultType)).toEqual([stays]);
    expect((await storage.list(personaType))[0]!.vaults).toEqual([grants[1]]);
  });

  it("a persona's memory goes with it", async () => {
    const persona = newPersona();
    await addPersona(persona);
    const memory = { ...vaultType.fresh("m"), name: memoryVaultName(persona.id) };
    await storage.put(vaultType, memory);
    await startData(storage);
    await addNote("m", "Birthday.md");
    const other = await addVault("Kitchen");
    await deletePersona(persona);
    expect(await storage.list(noteType)).toEqual([]);
    expect(await storage.list(vaultType)).toEqual([other]);
  });
});
