// SPDX-License-Identifier: AGPL-3.0-or-later
import { create } from "zustand";
import { meaningType } from "../meaning/records";
import { folderOf, freeTitle, memoryVaultName, type Note, type NoteVault, noteType, pathOf, titleOf, vaultNameProblem, vaultType } from "../notes/note";
import type { Kept, RecordType, Storage } from "../storage/records";
import { Changes } from "./changes";
import { numbered } from "./numbered";
import { apart, isDue, useTrash } from "./trash";

interface Notes {
  /** All in use, personas' memories too. What may be seen: `useShownVaults` (privacy.ts). */
  vaults: NoteVault[];
  notes: Note[];
}
export const useNotes = create<Notes>(() => ({ vaults: [], notes: [] }));

const vaultChanges = new Changes(vaultType);
const noteChanges = new Changes(noteType);

let storage: Storage;
let saveSoon: () => void;
let saveNow: () => Promise<void>;

const byName = (a: NoteVault, b: NoteVault) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
/** Grows with every write, here or in another tab. */
let writes = 0;
/** All records of a type. Reading thousands takes a while; if one was written meanwhile, what was read is out of date. */
async function listed<T extends Kept>(type: RecordType<T>): Promise<T[]> {
  for (;;) {
    const before = writes;
    const rows = await storage.list(type);
    if (before === writes) return rows;
  }
}
function showVaults(all: readonly NoteVault[]): void {
  const [vaults, trashed] = apart(all);
  useNotes.setState({ vaults: vaults.sort(byName) });
  useTrash.setState({ vaults: trashed });
}
function showNotes(all: readonly Note[]): void {
  const [notes, trashed] = apart(all);
  useNotes.setState({ notes });
  useTrash.setState({ notes: trashed });
}
const allVaults = () => [...useNotes.getState().vaults, ...useTrash.getState().vaults];
const allNotes = () => [...useNotes.getState().notes, ...useTrash.getState().notes];
const loadVaults = async () => showVaults((await listed(vaultType)).map((v) => vaultChanges.over(v)));
const loadNotes = async () => showNotes((await listed(noteType)).map((n) => noteChanges.over(n)));
/** Shows what is kept. For what wrote past this file (an import). */
export async function lookAtNotes(): Promise<void> {
  writes++;
  await Promise.all([loadVaults(), loadNotes()]);
}
const follow = (load: () => Promise<void>) => () => {
  writes++;
  void load();
};

/** Loads vaults and notes and follows the other tabs. `soon` asks for `writeNotes` after a pause, `now` at once. */
export async function startNotes(from: Storage, soon: () => void, now: () => Promise<void>): Promise<void> {
  storage = from;
  saveSoon = soon;
  saveNow = now;
  await Promise.all([loadVaults(), loadNotes()]);
  storage.watch(vaultType.collection, follow(loadVaults));
  storage.watch(noteType.collection, follow(loadNotes));
}

export const notesWait = () => vaultChanges.any || noteChanges.any;
const counted = { after: () => void writes++ };
export async function writeNotes(): Promise<void> {
  await vaultChanges.write(storage, counted);
  await noteChanges.write(storage, counted);
}

export async function addVault(name: string, id: string = crypto.randomUUID()): Promise<NoteVault> {
  const vault = { ...vaultType.fresh(id), name: name.trim(), createdAt: Date.now() };
  await storage.put(vaultType, vault);
  writes++;
  useNotes.setState(({ vaults }) => ({ vaults: [...vaults.filter((v) => v.id !== vault.id), vault].sort(byName) }));
  return vault;
}

export function changeVault(id: string, change: Partial<NoteVault>): void {
  const shown = allVaults().find((v) => v.id === id);
  if (!shown) return;
  vaultChanges.add(shown, change);
  showVaults(allVaults().map((v) => (v.id === id ? { ...v, ...change } : v)));
  saveSoon();
}

/** Puts a vault into the trash, and with it out of sight all its notes. */
export async function trashVault(id: string): Promise<void> {
  changeVault(id, { deletedAt: Date.now() });
  await saveNow();
}
/** Another one may have taken its name meanwhile. */
export async function restoreVault(id: string): Promise<void> {
  const name = useTrash.getState().vaults.find((v) => v.id === id)?.name;
  if (name === undefined) return;
  const { vaults } = useNotes.getState();
  changeVault(id, { deletedAt: null, ...(vaultNameProblem(name, vaults) === "taken" && { name: numbered(name, vaults.map((v) => v.name)) }) });
  await saveNow();
}

/** The vault with its notes. Its notes go first: a vault without them can still be seen and deleted again. */
export async function dropVault(id: string): Promise<void> {
  // Not from memory, as other devices may have written some since.
  for (const n of await storage.list(noteType)) if (n.vault === id) await deleteNote(n.id);
  vaultChanges.drop(id);
  await storage.delete(vaultType, id);
  writes++;
  showVaults(allVaults().filter((v) => v.id !== id));
}

/** A persona's memory goes with it. */
export async function dropMemory(persona: string): Promise<void> {
  const memory = (await storage.list(vaultType)).find((v) => v.name === memoryVaultName(persona));
  if (memory) await dropVault(memory.id);
}

export async function addNote(vault: string, path: string, text = "", id: string = crypto.randomUUID()): Promise<Note> {
  const now = Date.now();
  const note = { ...noteType.fresh(id), vault, path, text, createdAt: now, writtenAt: now };
  await storage.put(noteType, note);
  writes++;
  useNotes.setState(({ notes }) => ({ notes: [...notes.filter((n) => n.id !== note.id), note] }));
  return note;
}

function change(id: string, change: Partial<Note>): void {
  const shown = allNotes().find((n) => n.id === id);
  if (!shown) return;
  noteChanges.add(shown, change);
  showNotes(allNotes().map((n) => (n.id === id ? { ...n, ...change } : n)));
  saveSoon();
}
export const changeNote = (id: string, changed: Partial<Pick<Note, "path" | "text" | "triggers" | "triggeredByPersona">>): void => change(id, { ...changed, writtenAt: Date.now() });

export async function trashNote(id: string): Promise<void> {
  change(id, { deletedAt: Date.now() });
  await saveNow();
}
/** Back to its place; under another title if there is one of its title by now. */
export async function restoreNote(id: string): Promise<void> {
  const note = useTrash.getState().notes.find((n) => n.id === id);
  if (!note) return;
  const beside = useNotes.getState().notes.filter((n) => n.vault === note.vault);
  change(id, { deletedAt: null, path: pathOf(folderOf(note), freeTitle(folderOf(note), titleOf(note), beside)) });
  await saveNow();
}

/** For good. */
export async function deleteNote(id: string): Promise<void> {
  noteChanges.drop(id);
  await storage.delete(meaningType, id);
  await storage.delete(noteType, id);
  writes++;
  showNotes(allNotes().filter((n) => n.id !== id));
}

export async function emptyDueNotes(now: number): Promise<void> {
  for (const n of await storage.list(noteType)) if (isDue(n, now)) await deleteNote(n.id);
}
