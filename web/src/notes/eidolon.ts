// SPDX-License-Identifier: AGPL-3.0-or-later
import { MirrorSearch, type TreeFolder, treeOf } from "@second-circuit/eidolon/read";
import type { Note, NoteVault } from "./note";

/**
 * A vault as Eidolon reads one: `list`, `bytes` and what it is called. Eidolon's own class of this shape is a copy of a
 * vault on a Kumbu² server, with a key of its own; here the notes are records of Chatsuki's storage (ADR 0010).
 */
class HeldVault {
  readonly name: string;
  private readonly notes: Map<string, Note>;
  constructor(readonly id: string, notes: readonly Note[]) {
    // Not the name people see: a hit says where it is by this one alone.
    this.name = id;
    this.notes = new Map(notes.map((n) => [n.path, n]));
  }
  list() {
    // Only compared, to read a note again once it was written: so no hash.
    return [...this.notes.values()].map((n) => ({ path: n.path, local: { version: `${n.id} ${n.writtenAt}`, size: n.text.length, mtime: n.writtenAt, text: true } }));
  }
  removedHere() {
    return false;
  }
  async bytes(path: string) {
    const note = this.notes.get(path);
    return note ? new TextEncoder().encode(note.text) : null;
  }
}

// 0.1.1 names its own classes as parameters where it uses only what HeldVault has. The casts go with the version that
// takes the shape instead.
type AsVault = Parameters<typeof treeOf>[0];
type AsMirror = ConstructorParameters<typeof MirrorSearch>[0];

export interface Folder {
  name: string;
  /** Its path in the vault; "" for the vault itself. */
  path: string;
  folders: Folder[];
  notes: Note[];
}

/** A vault's notes in their folders, both in Eidolon's order. */
export function foldersOf(notes: readonly Note[]): Folder {
  // Two parts, because Eidolon leaves out the archive, "/<vault>/_archive", which Chatsuki doesn't have.
  const root = "held/vault";
  const at = new Map(notes.map((n) => [`/${root}/${n.path}`, n]));
  const folder = (f: TreeFolder): Folder => ({ name: f.name, path: f.path.slice(root.length + 2), folders: f.folders.map(folder), notes: f.notes.flatMap((n) => at.get(n.path) ?? []) });
  return folder(treeOf(new HeldVault(root, notes) as unknown as AsVault, root).root);
}

export interface FoundNote {
  note: Note;
  /** The line that says it. */
  line: string;
}

let held: HeldVault[] = [];
const search = new MirrorSearch({ held: () => held } as unknown as AsMirror);

/** The notes that hold all words typed, or the whole of it, each with its best place. */
export async function findInNotes(vaults: readonly NoteVault[], notes: readonly Note[], typed: string, max = 20): Promise<FoundNote[]> {
  if (!typed.trim()) return [];
  held = vaults.map((v) => new HeldVault(v.id, notes.filter((n) => n.vault === v.id)));
  const at = new Map(notes.map((n) => [`/${n.vault}/${n.path}`, n]));
  const found = new Map<Note, FoundNote>();
  // Several sections of one note may hold it.
  for (const hit of await search.find(typed.trim(), { max: max * 5, archive: true })) {
    const note = at.get(hit.path);
    if (note && !found.has(note)) found.set(note, { note, line: hit.snippet });
  }
  return [...found.values()].slice(0, max);
}
