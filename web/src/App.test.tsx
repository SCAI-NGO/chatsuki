// SPDX-License-Identifier: AGPL-3.0-or-later
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it } from "vitest";
import { App } from "./App";
import { applyLanguage } from "./i18n/i18n";
import { newPersona, type Persona, personaType } from "./personas/persona";
import { setDraft } from "./personas/NewPersonaPage";
import { saveNow, startData } from "./state/data";
import { setHidePrivate } from "./state/privacy";
import { memoryStorage } from "./storage/memory";
import type { Storage } from "./storage/records";

let storage: Storage;
beforeEach(() => {
  localStorage.clear();
  setHidePrivate(false);
  setDraft(null);
  storage = memoryStorage();
});

async function open(path: string, ...personas: Partial<Persona>[]): Promise<Persona[]> {
  const kept = personas.map((p, n) => ({ ...newPersona(), createdAt: n, ...p }));
  for (const p of kept) await storage.put(personaType, p);
  await startData(storage);
  render(
    <MemoryRouter initialEntries={[path.replace("{id}", kept[0]?.id ?? "")]}>
      <App />
    </MemoryRouter>,
  );
  return kept;
}
const user = userEvent.setup();
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const toggle = (name: string) => screen.getByRole("switch", { name });

describe("making a persona", () => {
  it("needs a name and nothing else", async () => {
    await open("/personas/new");
    expect(button("Create")).toBeDisabled();
    await user.type(screen.getByLabelText("Name"), "Marek");
    await user.click(button("Create Marek"));
    expect(await screen.findByRole("heading", { name: "Marek" })).toBeVisible();
    expect(await storage.list(personaType)).toMatchObject([{ name: "Marek", tonality: true, adult: false, age: null }]);
  });

  it("keeps what is typed while it is being created", async () => {
    await open("/personas/new");
    await user.type(screen.getByLabelText("Name"), "Marek");
    let finish = () => {};
    const put = storage.put;
    storage.put = async (type, record) => {
      await new Promise<void>((done) => (finish = done));
      await put(type, record);
    };
    await user.click(button("Create Marek"));
    await user.type(screen.getByLabelText("Instructions"), "Ask first.");
    finish();
    await screen.findByText(/for good/);
    expect(screen.getByLabelText("Instructions")).toHaveValue("Ask first.");
    await saveNow();
    expect(await storage.list(personaType)).toMatchObject([{ name: "Marek", instructions: "Ask first." }]);
  });

  it("makes nobody under 18", async () => {
    await open("/personas/new");
    await user.type(screen.getByLabelText("Name"), "Marek");
    await user.type(screen.getByLabelText("Age"), "17");
    expect(screen.getByRole("alert")).toHaveTextContent("Personas are adults: 18 or over.");
    await user.click(button("Create Marek"));
    expect(screen.getByLabelText("Age")).toHaveFocus();
    expect(await storage.list(personaType)).toEqual([]);
    await user.clear(screen.getByLabelText("Age"));
    await user.type(screen.getByLabelText("Age"), "52");
    await user.click(button("Create Marek"));
    await screen.findByText(/for good/);
    expect(await storage.list(personaType)).toMatchObject([{ age: 52 }]);
  });
});

describe("a persona's page", () => {
  it("keeps each change by itself", async () => {
    const [p] = await open("/personas/{id}", { name: "Ren" });
    await user.type(screen.getByLabelText("Instructions"), "Listen well.");
    await user.click(toggle("Chatsuki Tonality"));
    await user.click(screen.getByRole("radio", { name: /One ongoing chat/ }));
    await saveNow();
    expect(await storage.get(personaType, p!.id)).toMatchObject({ instructions: "Listen well.", tonality: false, chatMode: "ongoing" });
  });

  it("opens what depends on a choice right below it", async () => {
    await open("/personas/{id}", { name: "Ren" });
    expect(screen.queryByText("Tells what it does")).toBeNull();
    expect(toggle("Knows the date and time")).toBeChecked();
    await user.click(toggle("Roleplay"));
    expect(screen.getByRole("group", { name: "Tells what it does" })).toBeVisible();
    expect(toggle("Knows the date and time")).not.toBeChecked();
    await user.click(toggle("Opens each chat"));
    expect(screen.getByLabelText("Rules for the first message")).toBeVisible();
  });

  it("shows the text the model will get", async () => {
    await open("/personas/{id}", { name: "Ren", instructions: "You are Ren." });
    await user.click(button("Show the text"));
    expect(screen.getByText(/You are Ren\./, { selector: "p" })).toBeVisible();
  });

  it("deletes only after a second word", async () => {
    await open("/personas/{id}", { name: "Ren" }, { name: "Mirei" });
    await user.click(button("Delete persona"));
    expect(button("Cancel")).toHaveFocus();
    expect(await storage.list(personaType)).toHaveLength(2);
    await user.click(button("Delete"));
    expect(await screen.findByRole("heading", { name: "Personas" })).toBeVisible();
    expect(await storage.list(personaType)).toMatchObject([{ name: "Mirei" }]);
  });
});

describe("hiding private things", () => {
  it("leaves no trace of an adult persona, not even by its address", async () => {
    setHidePrivate(true);
    await open("/personas/{id}", { name: "Akane", adult: true }, { name: "Mirei" });
    expect(await screen.findByRole("heading", { name: "Personas" })).toBeVisible();
    expect(screen.queryByText("Akane")).toBeNull();
    expect(within(screen.getByRole("main")).getByText("Mirei")).toBeVisible();
  });

  it("takes the adult switch away, and says why", async () => {
    setHidePrivate(true);
    await open("/personas/{id}", { name: "Mirei" });
    expect(toggle("Adult persona")).toBeDisabled();
    expect(toggle("Adult persona")).toHaveAccessibleDescription(/Not available while private things are hidden/);
  });
});

describe("the settings", () => {
  it("change the language at once", async () => {
    await open("/settings/appearance");
    await user.selectOptions(screen.getByLabelText("Language"), "de");
    expect(await screen.findByText("Farben am Tag")).toBeVisible();
    await applyLanguage("en");
  });

  it("change the colours at once", async () => {
    await open("/settings/appearance");
    await user.click(screen.getByRole("radio", { name: "Dark" }));
    await user.click(within(screen.getByRole("group", { name: "Colours at night" })).getByRole("radio", { name: "Indigo" }));
    expect(document.documentElement.style.getPropertyValue("--bg")).toBe("#0f1524");
  });
});
