// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { newPersona, type Persona } from "../personas/persona";
import { findPersonas, matches, passage } from "./find";

const somebody = (p: Partial<Persona>): Persona => ({ ...newPersona(), ...p });
const names = (all: Persona[], typed: string) => findPersonas(all, typed).map((f) => f.persona.name);

describe("finding personas", () => {
  const all = [
    somebody({ name: "Juno", tagline: "Linux and backups", instructions: "You ask what changed. Marek is your neighbour." }),
    somebody({ name: "Élodie", tagline: "Kitchen of Marek", instructions: "" }),
    somebody({ name: "Marek", tagline: "Cooks", instructions: "You open the fridge first." }),
    somebody({ name: "Annemarek", tagline: "", instructions: "" }),
  ];

  it("puts names first, then what they are for, then their instructions", () => {
    expect(names(all, "marek")).toEqual(["Marek", "Annemarek", "Élodie", "Juno"]);
  });

  it("takes no notice of capitals and accents, either way", () => {
    expect(names(all, "elo")).toEqual(["Élodie"]);
    expect(names(all, "ÉLO")).toEqual(["Élodie"]);
    expect(names(all, "júno")).toEqual(["Juno"]);
  });

  it("wants every word, in any order and any field", () => {
    expect(names(all, "changed linux")).toEqual(["Juno"]);
    expect(names(all, "linux fridge")).toEqual([]);
  });

  it("shows a passage only for what neither name nor description says", () => {
    const [juno] = findPersonas(all, "neighbour");
    expect(juno!.passage?.map((p) => p.text).join("")).toContain("neighbour");
    expect(juno!.passage?.find((p) => p.hit)?.text).toBe("neighbour");
    expect(findPersonas(all, "cooks")[0]!.passage).toBeUndefined();
  });

  it("gives everybody for nothing typed", () => {
    expect(names(all, "  ")).toHaveLength(4);
  });
});

describe("a passage", () => {
  it("is cut around the find and keeps the letters as they were written", () => {
    const text = `${"a ".repeat(80)}Crème brûlée${" b".repeat(80)}`;
    const cut = passage(text, "brulee")!;
    expect(cut.find((p) => p.hit)?.text).toBe("brûlée");
    const whole = cut.map((p) => p.text).join("");
    expect(whole.length).toBeLessThan(140);
    expect(whole).toMatch(/^….*…$/);
  });

  it("counts right after letters that grow or shrink when folded", () => {
    expect(passage("İİ ﬁ 👩‍🚀 Straße x", "straße")!.find((p) => p.hit)?.text).toBe("Straße");
    expect(passage("é é target", "target")!.find((p) => p.hit)?.text).toBe("target");
  });

  it("finds Japanese and Korean as typed", () => {
    expect(matches("バックアップ", "バック")).toBe(true);
    expect(matches("백업", "백업")).toBe(true);
  });
});
