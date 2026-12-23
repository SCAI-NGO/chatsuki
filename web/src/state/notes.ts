// SPDX-License-Identifier: AGPL-3.0-or-later
import { create } from "zustand";
import { memoryVaultName, type Note, type NoteVault, noteType, vaultType } from "../notes/note";
import type { Kept, RecordType, Storage } from "../storage/records";

interface Notes {
  /** All of them, personas' memories too. What may be seen: `useShownVaults` (privacy.ts). */
  vaults: NoteVault[];
  notes: Note[];
}
export const useNotes = create<Notes>(() => ({ vaults: [], notes: [] }));

/** Changes that show at once and are written a little later, as a persona's are (data.ts). */
class Changes<T extends Kept> {
  private waiting = new Map<string, Partial<T>>();
  constructor(private type: RecordType<T>) {}
  get any() {
    return this.waiting.size > 0;
  }
  add(id: string, change: Partial<T>) {
    this.waiting.set(id, { ...this.waiting.get(id), ...change });
  }
  drop(id: string) {
    this.waiting.delete(id);
  }
  over(row: T): T {
    return { ...row, ...this.waiting.get(row.id) };
  }
  async write(storage: Storage) {
    for (const [id, change] of [...this.waiting]) {
      await storage.change(this.type, id, change);
      writes++;
      if (this.waiting.get(id) === change) this.waiting.delete(id);
    }
  }
}
const vaultChanges = new Changes(vaultType);
const noteChanges = new Changes(noteType);

let storage: Storage;
let saveSoon: () => void;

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
const loadVaults = async () => useNotes.setState({ vaults: (await listed(vaultType)).map((v) => vaultChanges.over(v)).sort(byName) });
const loadNotes = async () => useNotes.setState({ notes: (await listed(noteType)).map((n) => noteChanges.over(n)) });
const follow = (load: () => Promise<void>) => () => {
  writes++;
  void load();
};

/** Loads vaults and notes and follows the other tabs. `soon` asks for `writeNotes` after a pause. */
export async function startNotes(from: Storage, soon: () => void): Promise<void> {
  storage = from;
  saveSoon = soon;
  await Promise.all([loadVaults(), loadNotes()]);
  storage.watch(vaultType.collection, follow(loadVaults));
  storage.watch(noteType.collection, follow(loadNotes));
}

export const notesWait = () => vaultChanges.any || noteChanges.any;
export async function writeNotes(): Promise<void> {
  await vaultChanges.write(storage);
  await noteChanges.write(storage);
}

export async function addVault(name: string): Promise<NoteVault> {
  const vault = { ...vaultType.fresh(crypto.randomUUID()), name: name.trim(), createdAt: Date.now() };
  await storage.put(vaultType, vault);
  writes++;
  useNotes.setState(({ vaults }) => ({ vaults: [...vaults.filter((v) => v.id !== vault.id), vault].sort(byName) }));
  return vault;
}

export function changeVault(id: string, change: Partial<NoteVault>): void {
  vaultChanges.add(id, change);
  useNotes.setState(({ vaults }) => ({ vaults: vaults.map((v) => (v.id === id ? { ...v, ...change } : v)) }));
  saveSoon();
}

/** The vault with its notes. Its notes go first: a vault without them can still be seen and deleted again. */
export async function dropVault(id: string): Promise<void> {
  for (const n of useNotes.getState().notes) if (n.vault === id) await deleteNote(n.id);
  vaultChanges.drop(id);
  await storage.delete(vaultType, id);
  writes++;
  useNotes.setState(({ vaults }) => ({ vaults: vaults.filter((v) => v.id !== id) }));
}

/** A persona's memory goes with it. */
export async function dropMemory(persona: string): Promise<void> {
  const memory = useNotes.getState().vaults.find((v) => v.name === memoryVaultName(persona));
  if (memory) await dropVault(memory.id);
}

export async function addNote(vault: string, path: string): Promise<Note> {
  const now = Date.now();
  const note = { ...noteType.fresh(crypto.randomUUID()), vault, path, createdAt: now, writtenAt: now };
  await storage.put(noteType, note);
  writes++;
  useNotes.setState(({ notes }) => ({ notes: [...notes.filter((n) => n.id !== note.id), note] }));
  return note;
}

export function changeNote(id: string, change: Partial<Pick<Note, "path" | "text">>): void {
  const whole = { ...change, writtenAt: Date.now() };
  noteChanges.add(id, whole);
  useNotes.setState(({ notes }) => ({ notes: notes.map((n) => (n.id === id ? { ...n, ...whole } : n)) }));
  saveSoon();
}

export async function deleteNote(id: string): Promise<void> {
  noteChanges.drop(id);
  await storage.delete(noteType, id);
  writes++;
  useNotes.setState(({ notes }) => ({ notes: notes.filter((n) => n.id !== id) }));
}
