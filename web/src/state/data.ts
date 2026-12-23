// SPDX-License-Identifier: AGPL-3.0-or-later
import { create } from "zustand";
import { withAccess } from "../notes/note";
import { draftType, type Persona, personaType, type Portrait, portraitType } from "../personas/persona";
import type { General } from "../prompt/compose";
import { type Kept, recordType, type Storage } from "../storage/records";
import { setDraft, useDraft } from "./draft";
import { dropMemory, dropVault, notesWait, startNotes, writeNotes } from "./notes";

/** What holds for every persona (Settings › You); one record, always under the same id. */
export const generalType = recordType<General & Kept>("settings", {
  instructions: ["", (v) => typeof v === "string"],
  aboutMe: ["", (v) => typeof v === "string"],
});
const generalId = "general";

/** That somebody here said to be 18 or over, and when; one record. A statement, not a check. */
export const adultType = recordType<Kept & { saidAt: number }>("settings", { saidAt: [0, (v) => typeof v === "number"] });
const adultId = "adult";

interface Data {
  personas: Persona[];
  general: General & Kept;
  /** Whether somebody here has said to be an adult. */
  adult: boolean;
  /** Of the changes made on this page: kept, on their way, or not kept because writing failed. */
  saving: "saved" | "saving" | "failed";
}

export const useData = create<Data>(() => ({ personas: [], general: generalType.fresh(generalId), adult: false, saving: "saved" }));

let storage: Storage;
const byAge = (a: Persona, b: Persona) => a.createdAt - b.createdAt || a.id.localeCompare(b.id);

// Changes show at once and are written shortly after the last keystroke. What waits here also lies over what another
// tab wrote meanwhile, so that nothing changes back under the hands of the person typing.
const waiting = new Map<string, Partial<Persona>>();
let generalWaiting: Partial<General> = {};
const pause = 400;
let timer: ReturnType<typeof setTimeout> | undefined;

async function loadPersonas(): Promise<void> {
  const kept = await storage.list(personaType);
  useData.setState({ personas: kept.map((p) => ({ ...p, ...waiting.get(p.id) })).sort(byAge) });
}

async function loadGeneral(): Promise<void> {
  const kept = (await storage.get(generalType, generalId)) ?? generalType.fresh(generalId);
  useData.setState({ general: { ...kept, ...generalWaiting } });
}

async function loadAdult(): Promise<void> {
  useData.setState({ adult: ((await storage.get(adultType, adultId))?.saidAt ?? 0) > 0 });
}

/** Keeps that somebody said to be an adult. If it can't be kept it holds for this visit, and is asked again. */
export async function sayAdult(): Promise<void> {
  useData.setState({ adult: true });
  await storage.put(adultType, { id: adultId, saidAt: Date.now() }).catch(() => {});
}

/** Loads everything and follows the app's other tabs. */
export async function startData(from: Storage): Promise<void> {
  storage = from;
  await Promise.all([loadPersonas(), loadGeneral(), loadAdult(), startNotes(from, saveSoon)]);
  await takeDraft();
  storage.watch(personaType.collection, () => void loadPersonas());
  storage.watch(generalType.collection, () => {
    void loadGeneral();
    void loadAdult();
  });
}

async function writeWaiting(): Promise<void> {
  for (const [id, change] of [...waiting]) {
    await keepPortrait(change.portrait);
    await storage.change(personaType, id, change);
    // More may have been typed while this was written; that stays waiting.
    if (waiting.get(id) === change) waiting.delete(id);
  }
  for (const id of [...replaced]) {
    await deletePortrait(id);
    replaced.delete(id);
  }
  const general = generalWaiting;
  if (Object.keys(general).length > 0) {
    if (!(await storage.change<General & Kept>(generalType, generalId, general))) await storage.put(generalType, { ...generalType.fresh(generalId), ...general });
    if (generalWaiting === general) generalWaiting = {};
  }
  await writeNotes();
}

let writing: Promise<void> = Promise.resolve();
/** Writes what waits, now: after the pause, when the page is left or hidden, and to try again. */
export function saveNow(): Promise<void> {
  clearTimeout(timer);
  writing = writing.then(writeWaiting).then(
    () => useData.setState({ saving: waiting.size > 0 || Object.keys(generalWaiting).length > 0 || notesWait() ? "saving" : "saved" }),
    () => useData.setState({ saving: "failed" }),
  );
  return writing;
}

function saveSoon(): void {
  useData.setState({ saving: "saving" });
  clearTimeout(timer);
  timer = setTimeout(() => void saveNow(), pause);
}

export function changePersona(id: string, change: Partial<Persona>): void {
  const before = useData.getState().personas.find((p) => p.id === id)?.portrait;
  if (before && change.portrait !== undefined && change.portrait !== before) replaced.add(before);
  waiting.set(id, { ...waiting.get(id), ...change });
  useData.setState(({ personas }) => ({ personas: personas.map((p) => (p.id === id ? { ...p, ...change } : p)) }));
  saveSoon();
}

export function changeGeneral(change: Partial<General>): void {
  generalWaiting = { ...generalWaiting, ...change };
  useData.setState(({ general }) => ({ general: { ...general, ...change } }));
  saveSoon();
}

export async function addPersona(persona: Persona): Promise<void> {
  await keepPortrait(persona.portrait);
  await storage.put(personaType, persona);
  useData.setState(({ personas }) => ({ personas: [...personas.filter((p) => p.id !== persona.id), persona].sort(byAge) }));
  // Until there is sync, this browser has the only copy.
  void navigator.storage?.persist?.().catch(() => false);
}

export async function deletePersona({ id, portrait }: Persona): Promise<void> {
  waiting.delete(id);
  await writing;
  await storage.delete(personaType, id);
  if (portrait) await deletePortrait(portrait);
  await dropMemory(id);
  useData.setState(({ personas }) => ({ personas: personas.filter((p) => p.id !== id) }));
}

/** A vault with its notes; nobody keeps a way into it. */
export async function deleteVault(id: string): Promise<void> {
  for (const p of useData.getState().personas) if (p.vaults.some((g) => g.vault === id)) changePersona(p.id, { vaults: withAccess(p.vaults, id, null) });
  await saveNow();
  await dropVault(id);
}

// A picture is only kept once its persona is: a draft that is dropped leaves nothing behind. The one it replaces goes
// after the persona no longer names it.
const chosen = new Map<string, Portrait>();
const replaced = new Set<string>();
const urls = new Map<string, Promise<string | null>>();
const urlOf = ({ bytes, type }: Portrait) => URL.createObjectURL(new Blob([bytes], { type }));

/** Takes a picture for a persona; the id goes into its `portrait`. */
export function choosePortrait(picture: Omit<Portrait, "id">): string {
  const portrait = { id: crypto.randomUUID(), ...picture };
  chosen.set(portrait.id, portrait);
  urls.set(portrait.id, Promise.resolve(urlOf(portrait)));
  return portrait.id;
}

async function keepPortrait(id: string | null | undefined): Promise<void> {
  const portrait = id && chosen.get(id);
  if (!portrait) return;
  await storage.put(portraitType, portrait);
  chosen.delete(portrait.id);
}

async function deletePortrait(id: string): Promise<void> {
  chosen.delete(id);
  await storage.delete(portraitType, id);
  const url = await urls.get(id)?.catch(() => null);
  urls.delete(id);
  if (url) URL.revokeObjectURL(url);
}

/** Keeps everything that is only in this page's memory, a persona still being made included: the app is about to lock. */
export async function keepAll(): Promise<void> {
  await saveNow();
  const draft = useDraft.getState();
  if (!draft) return;
  await keepPortrait(draft.portrait);
  await storage.put(draftType, draft);
}

/** Goes on with a persona that was being made when the app locked. Nothing of it stays behind if it is dropped now. */
async function takeDraft(): Promise<void> {
  const [draft] = await storage.list(draftType);
  if (!draft || useDraft.getState()) return;
  // Locked just after it was created: it is a persona already.
  if (!useData.getState().personas.some((p) => p.id === draft.id)) {
    const portrait = draft.portrait && (await storage.get(portraitType, draft.portrait));
    if (portrait) {
      chosen.set(portrait.id, portrait);
      urls.set(portrait.id, Promise.resolve(urlOf(portrait)));
      await storage.delete(portraitType, portrait.id);
    }
    setDraft(draft);
  }
  await storage.delete(draftType, draft.id);
}

/** A portrait as a URL for <img>, decrypted once a visit. Null: there is none under this id. */
export function portraitUrl(id: string): Promise<string | null> {
  let url = urls.get(id);
  if (!url) {
    url = storage.get(portraitType, id).then((p) => p ? urlOf(p) : null);
    urls.set(id, url);
    // A failed read is tried again the next time.
    url.catch(() => urls.delete(id));
  }
  return url;
}
