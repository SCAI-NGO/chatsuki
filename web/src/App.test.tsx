// SPDX-License-Identifier: AGPL-3.0-or-later
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";
import { applyLanguage } from "./i18n/i18n";
import { newPersona, type Persona, personaType, portraitType } from "./personas/persona";
import { adultType, saveNow, startData } from "./state/data";
import { setDraft } from "./state/draft";
import { keepFact } from "./state/remembered";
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

/** The app at an address, for somebody who has said to be an adult. */
async function open(path: string, ...personas: Partial<Persona>[]): Promise<Persona[]> {
  await storage.put(adultType, { id: "adult", saidAt: 1 });
  return openFresh(path, ...personas);
}

async function openFresh(path: string, ...personas: Partial<Persona>[]): Promise<Persona[]> {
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
    // The heading of the page that made it may be the one found first, and is gone a moment later.
    await vi.waitFor(() => expect(screen.getByRole("heading", { name: "Marek" })).toBeVisible());
    await vi.waitFor(async () => expect(await storage.list(personaType)).toHaveLength(1));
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
    await screen.findByText(/goes to the trash/);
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
    await screen.findByText(/goes to the trash/);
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

  it("goes to the trash only after a second word", async () => {
    await open("/personas/{id}", { name: "Ren" }, { name: "Mirei" });
    await user.click(button("Delete persona"));
    expect(button("Cancel")).toHaveFocus();
    expect(await storage.list(personaType)).toHaveLength(2);
    await user.click(button("Delete"));
    expect(await screen.findByRole("heading", { name: "Personas" })).toBeVisible();
    await saveNow();
    expect((await storage.list(personaType)).filter((p) => p.deletedAt === null)).toMatchObject([{ name: "Mirei" }]);
  });

  it("shows what it remembers, to put right and to forget", async () => {
    await open("/personas/{id}", { name: "Ren" });
    const [{ id }] = (await storage.list(personaType)) as [Persona];
    const text = screen.getByLabelText("What it remembers");
    await user.type(text, "Keeps hens");
    await user.tab();
    await act(() => keepFact(id, { text: "Has a boat", correction: false }));
    await user.type(screen.getByLabelText("Something it remembers"), " in Trieste");
    await user.click(button("Show the text"));
    expect(screen.getByText(/<usermemory>\s+Keeps hens\s+- Has a boat in Trieste\s+<\/usermemory>/, { selector: "p" })).toBeVisible();
    await user.click(button("Forget: Has a boat in Trieste"));
    expect(screen.queryByText("New")).toBeNull();
    expect(button("Look through all chats")).toBeDisabled();
    await user.click(button("Forget everything"));
    await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Forget everything" }));
    await waitFor(() => expect(text).toHaveValue(""));
    await user.click(toggle("Remembers things"));
    expect(screen.queryByLabelText("What it remembers")).toBeNull();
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

describe("the first start", () => {
  it("asks for adults before anything else, once", async () => {
    await openFresh("/personas/new");
    expect(screen.getByRole("heading", { name: "Welcome to Chatsuki" })).toBeVisible();
    expect(screen.queryByLabelText("Name")).toBeNull();
    await user.click(button("I'm 18 or over, let's go"));
    expect(screen.getByLabelText("Name")).toBeVisible();
    await vi.waitFor(async () => expect((await storage.get(adultType, "adult"))?.saidAt).toBeGreaterThan(0));
  });

  it("leads to the backup", async () => {
    await openFresh("/");
    await user.click(button("I already use Chatsuki and have a backup"));
    expect(await screen.findByRole("button", { name: "Choose a file" })).toBeVisible();
  });

  it("isn't one where personas are, hidden ones too", async () => {
    setHidePrivate(true);
    await openFresh("/personas", { name: "Akane", adult: true });
    expect(screen.getByText("Nobody here yet")).toBeVisible();
  });
});

describe("the people who come with Chatsuki", () => {
  beforeEach(() => void vi.stubGlobal("fetch", async () => new Response(Uint8Array.of(1, 2, 3))));
  afterEach(() => void vi.unstubAllGlobals());

  it("fill in a new persona, and nothing is kept before it is created", async () => {
    await open("/personas");
    await user.click(button(/^Ilse/));
    expect(await screen.findByLabelText("Name")).toHaveValue("Ilse");
    expect(screen.getByLabelText("Age")).toHaveValue("64");
    expect(await storage.list(personaType)).toEqual([]);
    // Another one instead: nothing was typed that could be lost.
    await user.click(button(/^Juno/));
    await vi.waitFor(() => expect(screen.getByLabelText("Name")).toHaveValue("Juno"));
    expect(screen.getByLabelText("Age")).toHaveValue("38");
    await user.click(button("Create Juno"));
    await screen.findByText(/goes to the trash/);
    expect(await storage.list(personaType)).toMatchObject([{ name: "Juno", spot: "moss", adult: false, portrait: expect.any(String) }]);
    expect(await storage.list(portraitType)).toHaveLength(1);
  });

  it("step back once something was typed", async () => {
    await open("/personas/new");
    expect(button(/^Ilse/)).toBeVisible();
    await user.type(screen.getByLabelText("Name"), "M");
    expect(screen.queryByRole("button", { name: /^Ilse/ })).toBeNull();
  });
});

describe("the search", () => {
  const field = () => screen.getByRole("combobox", { name: "Search" });
  const finds = () => screen.queryAllByRole("option").map((o) => o.querySelector("b")!.textContent);

  it("finds personas by their instructions, shows where, and goes there", async () => {
    await open("/search", { name: "Marek", instructions: "You open the fridge first." }, { name: "Ren" });
    expect(finds()).toEqual(expect.arrayContaining(["Marek", "Ren", "New persona", "Appearance"]));
    await user.type(field(), "FRIDGE");
    expect(finds()).toEqual(["Marek"]);
    expect(screen.getByText("fridge", { selector: "mark" })).toBeVisible();
    await user.keyboard("{Enter}");
    expect(await screen.findByRole("heading", { name: "Marek" })).toBeVisible();
  });

  it("doesn't know hidden personas, and hides them itself", async () => {
    await open("/search", { name: "Akane", adult: true }, { name: "Akari" });
    await user.type(field(), "aka");
    expect(finds()).toEqual(["Akane", "Akari"]);
    await user.clear(field());
    await user.click(screen.getByRole("option", { name: "Hide private things" }));
    expect(screen.getByRole("option", { name: "Show private things" })).toBeVisible();
    await user.type(field(), "aka");
    expect(finds()).toEqual(["Akari"]);
  });

  it("opens over any page with Ctrl+P and is walked through with the arrows", async () => {
    await open("/settings/you", { name: "Mirei" }, { name: "Ren" });
    await user.keyboard("{Control>}p{/Control}");
    expect(field()).toHaveFocus();
    await user.keyboard("{ArrowDown}{ArrowDown}");
    expect(screen.getByRole("option", { name: "Ren" })).toHaveAttribute("aria-selected", "true");
    expect(field()).toHaveAttribute("aria-activedescendant", screen.getByRole("option", { name: "Ren" }).id);
    await user.keyboard("{Enter}");
    expect(await screen.findByRole("heading", { name: "Ren" })).toBeVisible();
    expect(screen.queryByRole("combobox")).toBeNull();
  });

  it("says so when there is nothing", async () => {
    await open("/search", { name: "Ren" });
    await user.type(field(), "xyzzy");
    expect(screen.getByRole("status")).toHaveTextContent("No match.");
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
