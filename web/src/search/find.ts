// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Persona } from "../personas/persona";

/** A piece of a text; `hit` is what was looked for. */
export interface Piece {
  text: string;
  hit: boolean;
}

const foldLetter = (letter: string) => letter.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

/** The text without capitals and accents, and for each of its letters where it stood. */
function fold(text: string): { folded: string; at: number[] } {
  let folded = "";
  const at: number[] = [];
  let place = 0;
  for (const letter of text) {
    const plain = foldLetter(letter);
    folded += plain;
    for (let i = 0; i < plain.length; i++) at.push(place);
    place += letter.length;
  }
  at.push(place);
  return { folded, at };
}

/** The same without the places: many times faster. */
export const foldFast = (text: string) => text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

const wordsOf = (typed: string) => fold(typed).folded.split(/\s+/).filter(Boolean);

/** Whether every word typed is in the text. */
export function matches(text: string, typed: string): boolean {
  const { folded } = fold(text);
  return wordsOf(typed).every((w) => folded.includes(w));
}

const before = 36;
const after = 84;

/** The text around the first place of the word, with the word set off. */
export function passage(text: string, word: string): Piece[] | undefined {
  const { folded, at } = fold(text);
  const [looked = ""] = wordsOf(word);
  const found = folded.indexOf(looked);
  if (!looked || found < 0) return undefined;
  const start = at[found]!;
  // To the next letter that isn't part of it, so that an accent written on its own stays with its letter.
  const end = at[found + looked.length]!;
  const letters = (part: string) => [...new Intl.Segmenter().segment(part)].map((s) => s.segment);
  const head = letters(text.slice(0, start));
  const tail = letters(text.slice(end));
  return [
    { text: (head.length > before ? "…" : "") + head.slice(-before).join(""), hit: false },
    { text: text.slice(start, end), hit: true },
    { text: tail.slice(0, after).join("") + (tail.length > after ? "…" : ""), hit: false },
  ];
}

export interface Found {
  persona: Persona;
  /** Where the instructions say it, if only they do. */
  passage?: Piece[];
}

/** Who fits what was typed: by name first, then by what they are for, then by their instructions. */
export function findPersonas(personas: readonly Persona[], typed: string): Found[] {
  const words = wordsOf(typed);
  if (words.length === 0) return personas.map((persona) => ({ persona }));
  return personas
    .flatMap((persona) => {
      const [name, tagline, instructions] = [persona.name, persona.tagline, persona.instructions].map((t) => fold(t).folded) as [string, string, string];
      if (!words.every((w) => name.includes(w) || tagline.includes(w) || instructions.includes(w))) return [];
      const hidden = words.find((w) => !name.includes(w) && !tagline.includes(w));
      const rank = name.startsWith(words[0]!) ? 0 : words.every((w) => name.includes(w)) ? 1 : hidden === undefined ? 2 : 3;
      return [{ rank, found: { persona, ...(hidden !== undefined && { passage: passage(persona.instructions, hidden) }) } }];
    })
    .sort((a, b) => a.rank - b.rank)
    .map(({ found }) => found);
}
