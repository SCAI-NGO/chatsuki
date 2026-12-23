// SPDX-License-Identifier: AGPL-3.0-or-later
import { beforeEach, describe, expect, it, vi } from "vitest";
import { newPersona, personaType, portraitType } from "../personas/persona";
import { memoryStorage } from "../storage/memory";
import type { Storage } from "../storage/records";
import { addPersona, changeGeneral, changePersona, choosePortrait, deletePersona, generalType, saveNow, startData, useData } from "./data";

const picture = () => ({ type: "image/webp", bytes: new Uint8Array([1, 2, 3]) });
let storage: Storage;
beforeEach(async () => {
  storage = memoryStorage();
  await startData(storage);
});

describe("the app's data", () => {
  it("shows a change at once and keeps it after a pause", async () => {
    vi.useFakeTimers();
    try {
      const p = { ...newPersona(), name: "Ren" };
      await addPersona(p);
      changePersona(p.id, { name: "Rena" });
      changePersona(p.id, { age: 41 });
      expect(useData.getState().personas[0]).toMatchObject({ name: "Rena", age: 41 });
      expect(useData.getState().saving).toBe("saving");
      expect((await storage.get(personaType, p.id))!.name).toBe("Ren");
      await vi.runAllTimersAsync();
      expect(await storage.get(personaType, p.id)).toEqual({ ...p, name: "Rena", age: 41 });
      expect(useData.getState().saving).toBe("saved");
    } finally {
      vi.useRealTimers();
    }
  });

  it("says when a change wasn't kept, and keeps it the next time", async () => {
    const p = { ...newPersona(), name: "Ren" };
    await addPersona(p);
    const failing = vi.spyOn(storage, "change").mockRejectedValueOnce(new Error("full"));
    changePersona(p.id, { tagline: "Listens" });
    await saveNow();
    expect(useData.getState().saving).toBe("failed");
    failing.mockRestore();
    await saveNow();
    expect(useData.getState().saving).toBe("saved");
    expect((await storage.get(personaType, p.id))!.tagline).toBe("Listens");
  });

  it("keeps what holds for every persona", async () => {
    changeGeneral({ aboutMe: "Works nights" });
    await saveNow();
    changeGeneral({ instructions: "Be brief" });
    await saveNow();
    expect(await storage.list(generalType)).toEqual([{ id: "general", aboutMe: "Works nights", instructions: "Be brief" }]);
  });

  it("keeps a picture with its persona only, and none that was replaced or whose persona went", async () => {
    const dropped = choosePortrait(picture());
    const first = choosePortrait(picture());
    expect(await storage.list(portraitType)).toEqual([]);
    const p = { ...newPersona(), portrait: first };
    await addPersona(p);
    expect((await storage.list(portraitType)).map((x) => x.id)).toEqual([first]);
    const second = choosePortrait(picture());
    changePersona(p.id, { portrait: second });
    await saveNow();
    expect((await storage.list(portraitType)).map((x) => x.id)).toEqual([second]);
    await deletePersona(useData.getState().personas[0]!);
    expect(await storage.list(portraitType)).toEqual([]);
    expect(dropped).not.toBe(first);
  });
});
