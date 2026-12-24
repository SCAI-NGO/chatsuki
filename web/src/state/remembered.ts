// SPDX-License-Identifier: AGPL-3.0-or-later
import { memoryTextId, memoryVaultId, places, type Remembered, rememberedIn, toldOf } from "../memory/memory";
import type { Fact } from "../memory/texts";
import { freeTitle, memoryVaultName, type Note, pathOf, titleFor } from "../notes/note";
import type { Persona } from "../personas/persona";
import { addNote, addVault, changeNote, deleteNote, useNotes, writeNotes } from "./notes";

/** So many versions of the text are kept, besides the one in use. */
const mostEarlier = 5;

const notesOf = (persona: string): Note[] => {
  const vault = memoryVaultId(persona);
  return useNotes.getState().notes.filter((n) => n.vault === vault);
};
export const rememberedOf = (persona: string): Remembered => rememberedIn(persona, notesOf(persona));

export const toldTo = (persona: Pick<Persona, "id" | "memory">, room: number | null = null): string => (persona.memory ? toldOf(rememberedOf(persona.id), room) : "");

/** Vaults and texts being made: whoever comes meanwhile waits for them, and makes no second one. */
const making = new Map<string, Promise<unknown>>();
async function once(id: string, isThere: () => boolean, make: () => Promise<unknown>): Promise<void> {
  if (isThere()) return;
  if (!making.has(id)) making.set(id, make().finally(() => making.delete(id)));
  await making.get(id);
}

async function vaultOf(persona: string): Promise<string> {
  const id = memoryVaultId(persona);
  await once(id, () => useNotes.getState().vaults.some((v) => v.id === id), () => addVault(memoryVaultName(persona), id));
  return id;
}

export async function keepFact(persona: string, { text, correction }: Fact): Promise<void> {
  const vault = await vaultOf(persona);
  const folder = correction ? places.corrections : places.facts;
  // A title people can read, should these notes ever be shown as notes.
  const title = [...titleFor(text)].slice(0, 60).join("").trim() || "Fact";
  await addNote(vault, pathOf(folder, freeTitle(folder, title, notesOf(persona))), text);
}

/** Changes the text, also with every letter somebody types. */
export async function writeMemory(persona: string, text: string): Promise<void> {
  const id = memoryTextId(persona);
  await once(id, () => rememberedOf(persona).note !== undefined, async () => addNote(await vaultOf(persona), places.text, "", id));
  changeNote(id, { text });
}

/**
 * Puts another text in the place of what is remembered. How it was stays as an earlier version, with the facts that
 * went into the new one. Each step leaves everything there: whatever breaks off, nothing is forgotten.
 */
export async function replaceMemory(persona: string, text: string, workedIn: readonly Note[]): Promise<void> {
  const { text: before, facts } = rememberedOf(persona);
  const gone = facts.filter((f) => workedIn.some((n) => n.id === f.note.id));
  const all = [before.trim(), gone.map((f) => `- ${f.text}`).join("\n")].filter(Boolean).join("\n\n");
  if (all) {
    const title = new Date().toISOString().slice(0, 19).replace("T", " ").replaceAll(":", ".");
    await addNote(await vaultOf(persona), pathOf(places.earlier, freeTitle(places.earlier, title, notesOf(persona))), all);
  }
  await writeMemory(persona, text);
  await writeNotes();
  for (const { note } of gone) await deleteNote(note.id);
  for (const old of rememberedOf(persona).earlier.slice(mostEarlier)) await deleteNote(old.id);
}

/** Forgets everything, earlier versions included. The text's note stays, empty: other devices know it by its id. */
export async function forgetAll(persona: string): Promise<void> {
  const { note, facts, earlier } = rememberedOf(persona);
  if (note) changeNote(note.id, { text: "" });
  await writeNotes();
  for (const n of [...facts.map((f) => f.note), ...earlier]) await deleteNote(n.id);
}
