// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { personaType } from "../personas/persona";
import { freeTitle, folderOf, isMemoryVault, memoryVaultName, pathOf, placeProblem, tidyFolder, titleOf, vaultNameProblem, vaultType, withAccess } from "./note";

const at = (...paths: string[]) => paths.map((path) => ({ path }));

describe("a note's place", () => {
  it("is a path as Kumbu² and Obsidian have it", () => {
    expect(pathOf("Places/Docks", " Harbour ")).toBe("Places/Docks/Harbour.md");
    expect(pathOf("", "Harbour")).toBe("Harbour.md");
    expect(titleOf({ path: "Places/Harbour.md" })).toBe("Harbour");
    expect(folderOf({ path: "Places/Docks/Harbour.md" })).toBe("Places/Docks");
    expect(folderOf({ path: "Harbour.md" })).toBe("");
    expect(tidyFolder(" /Places// Docks/ ")).toBe("Places/Docks");
  });

  it("takes only names that every file system and link can hold", () => {
    expect(placeProblem("", "Ünter 3 (draft), v1.2", [])).toBeUndefined();
    expect(placeProblem("", " ", [])).toBe("missing");
    for (const title of ["a/b", "a:b", "a#b", "a[b]", ".hidden", "a\nb"]) expect(placeProblem("", title, []), title).toBe("title");
    expect(placeProblem("Places/.git", "a", [])).toBe("folder");
  });

  it("is held by one note, whatever the capitals", () => {
    expect(placeProblem("Places", "harbour", at("places/Harbour.md"))).toBe("taken");
    expect(placeProblem("", "Harbour", at("Places/Harbour.md"))).toBeUndefined();
    expect(freeTitle("", "Untitled", at("Untitled.md", "untitled 2.md"))).toBe("Untitled 3");
  });
});

describe("a vault's name", () => {
  const others = [{ ...vaultType.fresh("v"), name: "Harbour City" }];
  it("is one of its own, and never that of a memory", () => {
    expect(vaultNameProblem("Kitchen", others)).toBeUndefined();
    expect(vaultNameProblem(" harbour city", others)).toBe("taken");
    expect(vaultNameProblem("", others)).toBe("missing");
    expect(vaultNameProblem("a/b", others)).toBe("slash");
    expect(vaultNameProblem(memoryVaultName("p1"), others)).toBe("reserved");
    expect(memoryVaultName("p1")).toBe("__p1-memory");
    expect(isMemoryVault({ name: "__p1-memory" })).toBe(true);
  });
});

describe("what a persona may do in a vault", () => {
  it("changes for one vault at a time", () => {
    const one = withAccess([], "a", "read");
    const two = withAccess(one, "b", "write");
    expect(withAccess(two, "a", "write")).toEqual([{ vault: "b", access: "write" }, { vault: "a", access: "write" }]);
    expect(withAccess(two, "b", null)).toEqual(one);
  });

  it("is nothing for a persona from before there were vaults, or where it is broken", () => {
    expect(personaType.read({ id: "p" }).vaults).toEqual([]);
    expect(personaType.read({ id: "p", vaults: [{ vault: "a", access: "all" }] }).vaults).toEqual([]);
    expect(personaType.read({ id: "p", vaults: [{ vault: "a", access: "read" }] }).vaults).toHaveLength(1);
  });
});
