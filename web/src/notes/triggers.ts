// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Attached } from "../chats/attached";
import type { Note, NoteVault } from "./note";

/*
 * Notes that come into a chat by themselves, because one of their phrases came up: Chatsundere's lorebooks. No model
 * decides, so they work with models that can't use tools.
 */

/** As phrases are compared. A phone types ’ where a keyboard has '. */
const plain = (text: string) => text.normalize("NFC").toLowerCase().replaceAll("’", "'").replace(/\s+/g, " ").trim();

/** Phrases as somebody typed them, each once. */
export function tidyPhrases(typed: readonly string[]): string[] {
  const all = new Map<string, string>();
  for (const phrase of typed) if (plain(phrase) && !all.has(plain(phrase))) all.set(plain(phrase), phrase.trim().replace(/\s+/g, " "));
  return [...all.values()];
}

const inWord = /[\p{L}\p{N}\p{M}]/u;
/** Written without spaces between words, so that a word's edge can't be seen. */
const noSpaces = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]/u;
/** Korean puts its endings right behind a word. */
const endings = /\p{Script=Hangul}/u;

function found(text: string, phrase: string): boolean {
  const letters = [...phrase];
  const [first, last] = [letters[0]!, letters.at(-1)!];
  const edgeBefore = inWord.test(first) && !noSpaces.test(first);
  const edgeAfter = inWord.test(last) && !noSpaces.test(last) && !endings.test(last);
  for (let at = text.indexOf(phrase); at >= 0; at = text.indexOf(phrase, at + 1)) {
    const before = [...text.slice(Math.max(0, at - 2), at)].at(-1) ?? "";
    const after = [...text.slice(at + phrase.length, at + phrase.length + 2)][0] ?? "";
    if (!(edgeBefore && inWord.test(before)) && !(edgeAfter && inWord.test(after))) return true;
  }
  return false;
}

/** The first of these phrases that stands in the text, as whole words. */
export function comesUp(phrases: readonly string[], text: string): string | undefined {
  const said = plain(text);
  return phrases.find((p) => plain(p) && found(said, plain(p)));
}

const mostNotes = 8;

/** Whether the model has read this note, as it is now, in what was given along. */
const known = (note: Note, given: readonly Attached[]) => given.some((g) => g.text === note.text || (g.trigger?.note === note.id && g.trigger.cut && note.text.startsWith(g.text)));

export interface Said {
  /** What the user wrote. */
  words: string;
  /** What the persona said right before. */
  before: string;
  /** The vaults that are open in the chat, in their order. */
  vaults: readonly NoteVault[];
  notes: readonly Note[];
  /** What was given along with messages the model still reads. */
  given: readonly Attached[];
  /** How many letters there is room for. */
  most: number;
}

/** The notes that come along with a message, as they are now. */
export function broughtIn({ words, before, vaults, notes, given, most }: Said): Attached[] {
  const come: Attached[] = [];
  let room = most;
  for (const vault of vaults) {
    const own = notes.filter((n) => n.vault === vault.id && n.triggers.length > 0 && n.text.trim() !== "").sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
    for (const note of own) {
      if (come.length >= mostNotes || room <= 0) return come;
      // Each on its own: a phrase must not begin with the one and end with the other.
      const phrase = comesUp(note.triggers, words) ?? (note.triggeredByPersona ? comesUp(note.triggers, before) : undefined);
      if (phrase === undefined || known(note, given)) continue;
      const cut = note.text.length > room;
      come.push({ name: `${vault.name}/${note.path}`, text: cut ? note.text.slice(0, room) : note.text, trigger: { note: note.id, phrase, ...(cut && { cut }) } });
      room -= note.text.length;
    }
  }
  return come;
}
