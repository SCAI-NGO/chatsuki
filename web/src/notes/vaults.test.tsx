// SPDX-License-Identifier: AGPL-3.0-or-later
import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../App";
import { newPersona, type Persona, personaType } from "../personas/persona";
import { adultType, saveNow, startData } from "../state/data";
import { trashVault } from "../state/notes";
import { setHidePrivate } from "../state/privacy";
import { memoryStorage } from "../storage/memory";
import type { Storage } from "../storage/records";
import { memoryVaultName, type Note, type NoteVault, noteType, vaultType } from "./note";
import NoteText from "./NoteText";

let storage: Storage;
beforeEach(() => {
  localStorage.clear();
  setHidePrivate(false);
  storage = memoryStorage();
});

const vault = (id: string, more: Partial<NoteVault> = {}) => storage.put(vaultType, { ...vaultType.fresh(id), name: id, ...more });
const note = (id: string, more: Partial<Note>) => storage.put(noteType, { ...noteType.fresh(id), writtenAt: 1, ...more });
const persona = async (more: Partial<Persona>) => {
  const p = { ...newPersona(), ...more };
  await storage.put(personaType, p);
  return p;
};
async function open(path: string): Promise<void> {
  await storage.put(adultType, { id: "adult", saidAt: 1 });
  await startData(storage);
  render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
}
const user = userEvent.setup();
const button = (name: string) => screen.getByRole("button", { name });
const main = () => within(screen.getByRole("main"));

describe("vaults", () => {
  it("begin with a name, then ask who may use them", async () => {
    const ilse = await persona({ name: "Ilse" });
    await vault("Kitchen");
    await open("/vaults");
    await user.click(button("New vault"));
    await user.type(screen.getByLabelText("Name"), "kitchen");
    expect(screen.getByRole("alert")).toHaveTextContent("already");
    expect(button("Create")).toBeDisabled();
    await user.clear(screen.getByLabelText("Name"));
    await user.type(screen.getByLabelText("Name"), "Harbour City{Enter}");
    await user.click(await within(await screen.findByRole("group", { name: "Access: Ilse" })).findByRole("radio", { name: "Read" }));
    await saveNow();
    const made = (await storage.list(vaultType)).find((v) => v.name === "Harbour City")!;
    expect((await storage.get(personaType, ilse.id))!.vaults).toEqual([{ vault: made.id, access: "read" }]);
  });

  it("are given to a persona on its page, too, and taken away again", async () => {
    await vault("a", { name: "Harbour City", about: "Old feuds" });
    const ilse = await persona({ name: "Ilse", vaults: [{ vault: "b", access: "read" }] });
    await open(`/personas/${ilse.id}`);
    const access = within(screen.getByRole("group", { name: "Access: Harbour City" }));
    expect(access.getByRole("radio", { name: "None" })).toBeChecked();
    await user.click(access.getByRole("radio", { name: "Read and write" }));
    await saveNow();
    expect((await storage.get(personaType, ilse.id))!.vaults).toEqual([{ vault: "b", access: "read" }, { vault: "a", access: "write" }]);
    await user.click(access.getByRole("radio", { name: "None" }));
    await saveNow();
    expect((await storage.get(personaType, ilse.id))!.vaults).toEqual([{ vault: "b", access: "read" }]);
  });

  it("never show a persona's memory, and no private one while those are hidden", async () => {
    await vault("m", { name: memoryVaultName("p") });
    await vault("s", { name: "Secret", adult: true });
    await vault("k", { name: "Kitchen" });
    await note("n1", { vault: "m", path: "Birthday.md", text: "marzipan" });
    await note("n2", { vault: "s", path: "Velvet.md", text: "marzipan" });
    await note("n3", { vault: "k", path: "Cake.md", text: "marzipan" });
    setHidePrivate(true);
    await open("/vaults");
    expect(main().getByText("Kitchen")).toBeVisible();
    expect(main().queryByText(/Secret|memory/)).toBeNull();
    await user.keyboard("{Control>}p{/Control}");
    await user.type(screen.getByRole("combobox"), "marzipan");
    expect(await screen.findByRole("option", { name: /Cake/ })).toBeVisible();
    expect(screen.queryByRole("option", { name: /Birthday|Velvet/ })).toBeNull();
  });

  it("go into the trash with all their notes, and come back from there or go for good", async () => {
    await vault("k", { name: "Kitchen" });
    await note("n", { vault: "k", path: "Cake.md" });
    await open("/vaults/k");
    await user.click(button("Delete vault"));
    await user.click(button("Delete"));
    expect(await screen.findByText("No vaults yet")).toBeVisible();
    cleanup();
    await saveNow();
    await open("/settings/trash");
    await user.click(button("Bring back: Kitchen"));
    expect(main().getByText("The trash is empty.")).toBeVisible();
    await saveNow();
    expect(await storage.list(vaultType)).toMatchObject([{ name: "Kitchen", deletedAt: null }]);
    await act(() => trashVault("k"));
    await user.click(button("Delete for good: Kitchen"));
    await user.click(button("Delete for good"));
    await vi.waitFor(async () => expect([...(await storage.list(vaultType)), ...(await storage.list(noteType))]).toEqual([]));
  });

  it("in the trash aren't shown while private things are hidden, nor are notes of theirs", async () => {
    await vault("s", { name: "Secret", adult: true, deletedAt: 1 });
    await vault("t", { name: "Velvet", adult: true });
    await vault("k", { name: "Kitchen" });
    await note("n1", { vault: "t", path: "Rope.md", deletedAt: 1 });
    await note("n2", { vault: "k", path: "Cake.md", deletedAt: 1 });
    setHidePrivate(true);
    await open("/settings/trash");
    expect(main().getByText("Cake")).toBeVisible();
    expect(main().queryByText(/Secret|Velvet|Rope/)).toBeNull();
  });
});

describe("a note", () => {
  it("is moved into a folder and gets another title, but never onto another note", async () => {
    await vault("k", { name: "Kitchen" });
    await note("n", { vault: "k", path: "Cake.md", text: "Butter" });
    await note("o", { vault: "k", path: "Sweets/Pie.md", text: "Apples" });
    await open("/vaults/k/n");
    await user.click(button("About this note"));
    await user.type(screen.getByLabelText("Folder"), "Sweets");
    await user.click(button("Write"));
    const title = screen.getByRole("textbox", { name: "Title" });
    await user.clear(title);
    expect(screen.getByRole("alert")).toHaveTextContent("needs a title");
    await user.type(title, "Pie");
    expect(screen.getByRole("alert")).toHaveTextContent("already");
    await user.type(title, " with nuts");
    expect(screen.queryByRole("alert")).toBeNull();
    await saveNow();
    expect((await storage.list(noteType)).map((n) => n.path).sort()).toEqual(["Sweets/Pie with nuts.md", "Sweets/Pie.md"]);
  });

  it("gets phrases that bring it into a chat, and gives them up again", async () => {
    await vault("k", { name: "Kitchen" });
    await note("n", { vault: "k", path: "Cake.md", text: "Butter" });
    await open("/vaults/k/n");
    await user.click(button("About this note"));
    const field = screen.getByLabelText("Trigger phrases");
    const persona = () => screen.getByRole("switch", { name: "Also when the persona says it" });
    expect(persona()).toBeDisabled();
    await user.type(field, "birthday  cake{Enter}Birthday Cake,marzipan");
    await user.click(persona());
    await saveNow();
    expect(await storage.get(noteType, "n")).toMatchObject({ triggers: ["birthday cake", "marzipan"], triggeredByPersona: true });
    await user.click(button("Remove marzipan"));
    await saveNow();
    expect(await storage.get(noteType, "n")).toMatchObject({ triggers: ["birthday cake"], triggeredByPersona: true });
    await user.click(button("Remove birthday cake"));
    await saveNow();
    expect(await storage.get(noteType, "n")).toMatchObject({ triggers: [], triggeredByPersona: false });
  });

  it("is read as Markdown, without fetching anything or running what is in it", () => {
    const { container } = render(<NoteText text={"---\ntags: [x]\n---\n# Piers\n\n- [x] built\n\n![map](https://example.org/m.png) [bad](javascript:alert(1)) [[Ada]] <script>x</script>"} />);
    expect(screen.getByRole("heading", { name: "Piers" })).toBeVisible();
    expect(screen.getByRole("checkbox")).toBeChecked();
    expect(container.querySelector("img, script")).toBeNull();
    expect(screen.getByRole("link", { name: "map" })).toHaveAttribute("rel", "noreferrer");
    expect(screen.queryByRole("link", { name: "bad" })).toBeNull();
    expect(container).toHaveTextContent("[[Ada]]");
    expect(container.querySelector("pre")).toHaveTextContent("tags: [x]");
  });
});
