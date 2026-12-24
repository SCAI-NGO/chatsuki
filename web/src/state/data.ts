// SPDX-License-Identifier: AGPL-3.0-or-later
import { create } from "zustand";
import type { Parcel } from "../import/parcel";
import type { Report } from "../import/write";
import { vaultType, withAccess } from "../notes/note";
import { draftType, type Persona, personaType, type Portrait, portraitType } from "../personas/persona";
import type { General } from "../prompt/compose";
import { type Kept, recordType, type Storage } from "../storage/records";
import { dropMcp, startMcp } from "../tools/mcp/services";
import { withTool } from "../tools/toolbox";
import { startExpert } from "../tools/expert/services";
import { startWeb } from "../tools/web/services";
import { startSpeech } from "../voice/services";
import { startBookmarks } from "./bookmarks";
import { Changes } from "./changes";
import { deleteChatsWith, emptyDueChats, keepUnsent, lookAtChats, quietForCheck, rereadMessages, startChats, stopAllAnswers, stopAnswersWith } from "./chats";
import { setDraft, useDraft } from "./draft";
import { learnFrom, stopLearning } from "./memory";
import { startModels } from "./models";
import { dropMemory, dropVault, emptyDueNotes, lookAtNotes, notesWait, startNotes, writeNotes } from "./notes";
import { apart, isDue, useTrash } from "./trash";

/** What holds for every persona (Settings › You); one record, always under the same id. */
export const generalType = recordType<General & Kept>("settings", {
  instructions: ["", (v) => typeof v === "string"],
  aboutMe: ["", (v) => typeof v === "string"],
}, { only: ["general"], texts: ["instructions", "aboutMe"] });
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

const personaChanges = new Changes(personaType);
const generalChanges = new Changes(generalType);
const pause = 400;
let timer: ReturnType<typeof setTimeout> | undefined;

function showPersonas(all: readonly Persona[]): void {
  const [personas, trashed] = apart(all);
  useData.setState({ personas: personas.sort(byAge) });
  useTrash.setState({ personas: trashed });
}
const allPersonas = () => [...useData.getState().personas, ...useTrash.getState().personas];

const loadPersonas = async () => showPersonas((await storage.list(personaType)).map((p) => personaChanges.over(p)));

async function loadGeneral(): Promise<void> {
  const kept = (await storage.get(generalType, generalId)) ?? generalType.fresh(generalId);
  useData.setState({ general: generalChanges.over(kept) });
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
  // First: what another tab writes while this one still reads would go unnoticed.
  storage.watch(personaType.collection, () => void loadPersonas());
  storage.watch(generalType.collection, () => {
    void loadGeneral();
    void loadAdult();
  });
  await Promise.all([loadPersonas(), loadGeneral(), loadAdult(), startNotes(from, saveSoon, saveNow), startModels(from, quietForCheck), startSpeech(from), startWeb(from), startExpert(from), startMcp(from), startChats(from, () => useData.getState().general, learnFrom), startBookmarks(from)]);
  await takeDraft();
}

async function writeWaiting(): Promise<void> {
  await personaChanges.write(storage, { before: (change) => keepPortrait(change.portrait) });
  for (const id of [...replaced]) {
    await deletePortrait(id);
    replaced.delete(id);
  }
  await generalChanges.write(storage, { missing: (id, change) => storage.put(generalType, { ...generalType.fresh(id), ...change }) });
  await writeNotes();
}

let writing: Promise<void> = Promise.resolve();
/** Writes what waits, now: after the pause, when the page is left or hidden, and to try again. */
export function saveNow(): Promise<void> {
  clearTimeout(timer);
  writing = writing.then(writeWaiting).then(
    () => useData.setState({ saving: personaChanges.any || generalChanges.any || notesWait() ? "saving" : "saved" }),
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
  const shown = allPersonas().find((p) => p.id === id);
  if (!shown) return;
  if (shown.portrait && change.portrait !== undefined && change.portrait !== shown.portrait) replaced.add(shown.portrait);
  personaChanges.add(shown, change);
  showPersonas(allPersonas().map((p) => (p.id === id ? { ...p, ...change } : p)));
  saveSoon();
}

export function changeGeneral(change: Partial<General>): void {
  generalChanges.add(useData.getState().general, change);
  useData.setState(({ general }) => ({ general: { ...general, ...change } }));
  saveSoon();
}

/** Keeps what a file holds, beside what is here (import/write.ts). The open pages see it as if another tab had written it. */
export async function keepImport(parcel: Parcel, progress: (share: number) => void): Promise<Report> {
  await saveNow();
  const { keepParcel } = await import("../import/write");
  const report = await keepParcel(parcel, storage, useData.getState().general, changeGeneral, progress);
  await saveNow();
  // Changes to what was here already come from this tab, which isn't told of its own.
  await Promise.all([loadPersonas(), lookAtNotes(), lookAtChats()]);
  await rereadMessages(parcel.talks.flatMap((k) => [...k.pictures.keys()]));
  // As for a persona: perhaps this browser has the only copy.
  void navigator.storage?.persist?.().catch(() => false);
  return report;
}

export async function addPersona(persona: Persona): Promise<void> {
  await keepPortrait(persona.portrait);
  await storage.put(personaType, persona);
  useData.setState(({ personas }) => ({ personas: [...personas.filter((p) => p.id !== persona.id), persona].sort(byAge) }));
  // Until there is sync, this browser has the only copy.
  void navigator.storage?.persist?.().catch(() => false);
}

/** Puts a persona into the trash. Its chats and its memory are out of sight without it, and come back with it. */
export async function trashPersona(id: string): Promise<void> {
  // What has come of an answer is kept.
  await stopAnswersWith(id);
  await stopLearning(id);
  changePersona(id, { deletedAt: Date.now() });
  await saveNow();
}
export async function restorePersona(id: string): Promise<void> {
  changePersona(id, { deletedAt: null });
  await saveNow();
}

/** For good, with all that is its own. */
export async function deletePersona({ id, portrait }: Persona): Promise<void> {
  await stopLearning(id);
  personaChanges.drop(id);
  await writing;
  await storage.delete(personaType, id);
  if (portrait) await deletePortrait(portrait);
  await dropMemory(id);
  await deleteChatsWith(id);
  showPersonas(allPersonas().filter((p) => p.id !== id));
}

/** A vault with its notes, for good; nobody keeps a way into it. */
export async function deleteVault(id: string): Promise<void> {
  for (const p of allPersonas()) if (p.vaults.some((g) => g.vault === id)) changePersona(p.id, { vaults: withAccess(p.vaults, id, null) });
  await saveNow();
  await dropVault(id);
}

/** A server with tools; nobody keeps a way to it. */
export async function deleteMcp(id: string): Promise<void> {
  for (const p of allPersonas()) if (p.tools.includes(id)) changePersona(p.id, { tools: withTool(p.tools, id, false) });
  await saveNow();
  await dropMcp(id);
}

/**
 * Deletes for good what has been in the trash for long enough. Only for who knows the latest: somebody may have brought
 * something back on another device (trashDuty.ts).
 */
export async function emptyDue(now = Date.now()): Promise<void> {
  // What is kept counts, not what is shown: that may be a moment behind.
  await saveNow();
  await emptyDueChats(now);
  await emptyDueNotes(now);
  for (const p of await storage.list(personaType)) if (isDue(p, now)) await deletePersona(p);
  for (const v of await storage.list(vaultType)) if (isDue(v, now)) await deleteVault(v.id);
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
  // A copy made of a conflict shows the same picture.
  if ((await storage.list(personaType)).some((p) => p.portrait === id)) return;
  chosen.delete(id);
  await storage.delete(portraitType, id);
  const url = await urls.get(id)?.catch(() => null);
  urls.delete(id);
  if (url) URL.revokeObjectURL(url);
}

/** Keeps everything that is only in this page's memory, a persona still being made included: the app is about to lock. */
export async function keepAll(): Promise<void> {
  await stopAllAnswers();
  await stopLearning();
  await keepUnsent();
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
