// SPDX-License-Identifier: AGPL-3.0-or-later
// @vitest-environment node
import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { noteType } from "../notes/note";
import { newPersona, personaType, portraitType } from "../personas/persona";
import { openStorage, type Vaulted } from "../storage/sealed";
import { changeGeneral, changePersona, deletePersona, generalType, saveNow, startData, useData } from "./data";
import { addNote, addVault, changeNote, useNotes } from "./notes";

let storage: Vaulted;
let elsewhere: Vaulted;
let number = 0;
const kdf = async () => new Uint8Array(32);
beforeEach(async () => {
  const name = `changes-${++number}`;
  storage = (await openStorage(name, undefined, kdf))!;
  elsewhere = (await openStorage(name, undefined, kdf))!;
  await startData(storage);
});
afterEach(() => {
  storage.close();
  elsewhere.close();
});

describe("a text that changes elsewhere while somebody types", () => {
  it("is kept beside the note, and shown", async () => {
    const note = await addNote((await addVault("Harbour")).id, "Pier.md");
    changeNote(note.id, { text: "Typed here" });
    await elsewhere.change(noteType, note.id, { text: "Written elsewhere" });
    await saveNow();
    expect((await storage.list(noteType)).map((n) => n.text).sort()).toEqual(["Typed here", "Written elsewhere"]);
    await expect.poll(() => useNotes.getState().notes.map((n) => n.text).sort()).toEqual(["Typed here", "Written elsewhere"]);
    changeNote(note.id, { text: "Typed here, and on" });
    await saveNow();
    expect(await storage.list(noteType)).toHaveLength(2);
  });

  it("stands above the text about the person, once, also when they type on", async () => {
    changeGeneral({ aboutMe: "Likes ships" });
    await saveNow();
    await expect.poll(() => useData.getState().general.aboutMe).toBe("Likes ships");
    changeGeneral({ aboutMe: "Likes cellos" });
    await elsewhere.change(generalType, "general", { aboutMe: "Likes rain" });
    const saving = saveNow();
    changeGeneral({ aboutMe: "Likes cellos most" });
    await saving;
    await saveNow();
    expect((await storage.get(generalType, "general"))!.aboutMe).toBe("Likes rain\n\nLikes cellos most");
  });
});

it("a picture stays as long as one persona shows it", async () => {
  await elsewhere.put(portraitType, { id: "face", type: "image/webp", bytes: new Uint8Array([1]) });
  const [ren, copy] = [{ ...newPersona(), portrait: "face" }, { ...newPersona(), portrait: "face" }];
  await elsewhere.put(personaType, ren);
  await elsewhere.put(personaType, copy);
  await deletePersona(copy);
  expect(await storage.list(portraitType)).toHaveLength(1);
  await expect.poll(() => useData.getState().personas).toHaveLength(1);
  changePersona(ren.id, { portrait: null });
  await saveNow();
  expect(await storage.list(portraitType)).toEqual([]);
});
