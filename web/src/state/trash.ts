// SPDX-License-Identifier: AGPL-3.0-or-later
import { create } from "zustand";
import type { Chat } from "../chats/chat";
import type { Note, NoteVault } from "../notes/note";
import type { Persona } from "../personas/persona";

/** For how long something can be brought back. */
export const trashDays = 30;

interface Trash {
  personas: readonly Persona[];
  vaults: readonly NoteVault[];
  notes: readonly Note[];
  chats: readonly Chat[];
}
/**
 * What was deleted and can still be brought back. The stores of what is in use hold none of it, so that nothing else
 * has to ask. A persona's chats and a vault's notes stay in those stores: without their persona or vault nothing shows
 * them.
 */
export const useTrash = create<Trash>(() => ({ personas: [], vaults: [], notes: [], chats: [] }));

interface Deletable {
  deletedAt: number | null;
}
export const isTrashed = ({ deletedAt }: Deletable): boolean => deletedAt !== null;
/** Those in use, and those in the trash. */
export const apart = <T extends Deletable>(all: readonly T[]): [T[], T[]] => [all.filter((x) => !isTrashed(x)), all.filter(isTrashed)];

/** When it goes for good. */
export const goesAt = (deletedAt: number): number => deletedAt + trashDays * 86_400_000;
export const isDue = ({ deletedAt }: Deletable, now = Date.now()): boolean => deletedAt !== null && now >= goesAt(deletedAt);
