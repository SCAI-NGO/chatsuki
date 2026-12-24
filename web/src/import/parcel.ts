// SPDX-License-Identifier: AGPL-3.0-or-later
import { bytesOf, mostBytes } from "../chats/attached";
import { type Bookmark, bookmarkType } from "../chats/bookmark";
import { type Chat, chatType, type Message, messageType, plainText, titleFrom } from "../chats/chat";
import type { Step } from "../chats/step";
import { i18n } from "../i18n/i18n";
import { type Note, type NoteVault, noteType, vaultType } from "../notes/note";
import type { Persona } from "../personas/persona";
import type { General } from "../prompt/compose";
import { idFrom, offsetAt } from "./value";

export type Source = "Chatsundere" | "Chatsune" | "ChatGPT" | "Grok";

/** What a file holds that Chatsuki has no place for yet. */
export const leftKinds = ["media", "steps", "voices", "services", "summaries", "looks", "drafts", "broken"] as const;
export type Left = Partial<Record<(typeof leftKinds)[number], number>>;

/** A note whose place is found when it is written: another one may have it by then. */
export type LooseNote = Omit<Note, "path"> & { folder: string; title: string };

/** The text a persona remembers, and the facts that aren't worked into it yet. */
export interface Memory {
  persona: string;
  text: string;
  facts: { text: string; at: number }[];
}

/** A picture at a message as the file has it. It is opened and drawn anew only when it is kept. */
export interface LoosePicture {
  id: string;
  name: string;
  open: () => Promise<Blob>;
  /** What a model once said it shows. */
  sight?: { text: string; model: string };
}

/** A chat with what is shown of it, from the first message to the last. */
export interface Talk {
  chat: Chat;
  messages: Message[];
  bookmarks: Bookmark[];
  /** By message. */
  pictures: Map<string, LoosePicture[]>;
}

/** What somebody's file holds, as Chatsuki's own records. Nothing of it is kept yet. */
export interface Parcel {
  from: Source;
  general: General | null;
  personas: Persona[];
  /** The personas' pictures as they were, by persona. */
  pictures: Map<string, Blob>;
  talks: Talk[];
  vaults: NoteVault[];
  notes: LooseNote[];
  /** What its personas remember, for Chatsuki's own memory. Taken where a persona has none here yet. */
  memories: Memory[];
  left: Left;
  /** Files that weren't in the export already, by name. */
  missing: string[];
  /** The file doesn't say which persona it is, so its id is a guess from the name: chats that are here already know better. */
  guessed?: boolean;
}

export const countedKinds = ["personas", "chats", "messages", "pictures", "vaults", "notes"] as const;
export type Counts = Record<(typeof countedKinds)[number], number>;

export const countsOf = (p: Parcel): Counts => ({ personas: p.personas.length, chats: p.talks.length, messages: p.talks.reduce((n, k) => n + k.messages.length, 0), pictures: p.talks.reduce((n, k) => n + [...k.pictures.values()].flat().length, 0), vaults: p.vaults.length, notes: p.notes.length });

export const emptyParcel = (from: Source): Parcel => ({ from, general: null, personas: [], pictures: new Map(), talks: [], vaults: [], notes: [], memories: [], left: {}, missing: [] });
export const leave = (parcel: Parcel, kind: keyof Left, n = 1): void => {
  if (n > 0) parcel.left[kind] = (parcel.left[kind] ?? 0) + n;
};

export function addVault(parcel: Parcel, vault: Partial<NoteVault> & { id: string }): string {
  parcel.vaults.push(vaultType.read({ ...vaultType.fresh(vault.id), ...vault }));
  return vault.id;
}
export function addNote(parcel: Parcel, note: Partial<LooseNote> & { id: string; vault: string; title: string }): void {
  const { path: _, ...whole } = noteType.read({ ...noteType.fresh(note.id), ...note, writtenAt: note.writtenAt ?? note.createdAt ?? 0 });
  parcel.notes.push({ ...whole, folder: note.folder ?? "", title: note.title });
}

/** One message as it was said, before it has its place in a chat. */
export type Said = Pick<Message, "id" | "by" | "text"> & Partial<Omit<Message, "id" | "by" | "text" | "chat" | "before" | "pictures">> & { pictures?: LoosePicture[] };

const longestResult = 12_000;
const longestThoughts = 200_000;
const mostSteps = 200_000;

/** A message has to fit into one record that can be synced. What was said stays whole; what was beside it is shortened. */
function fitting({ pictures: _, ...said }: Said): Omit<Said, "pictures"> {
  const files: Message["files"] = [];
  for (const f of said.files ?? []) files.push(bytesOf([...files, f]) > mostBytes ? { name: f.name, text: i18n.t("import.tooLong") } : f);
  let room = mostSteps;
  const steps = (said.steps ?? []).map((s): Step => {
    const input = JSON.stringify(s.input).length > longestResult ? Object.fromEntries(Object.entries(s.input).map(([k, v]) => [k, v.slice(0, 1_000)])) : s.input;
    const result = s.result.slice(0, Math.max(0, Math.min(longestResult, room)));
    room -= result.length;
    return { ...s, input, result };
  });
  return { ...said, files, steps, thinking: (said.thinking ?? "").slice(0, longestThoughts) };
}

/** Chains what was said into a chat. One in which nobody said anything isn't added. */
export function addTalk(parcel: Parcel, chat: Partial<Chat> & { id: string; persona: string }, said: readonly Said[], marks: readonly { message: string; name: string }[] = []): void {
  let before: string | null = null;
  let at = chat.createdAt ?? 0;
  const messages = said
    .filter((s) => s.text.trim() || s.steps?.length || s.files?.length || s.pictures?.length || s.thinking?.trim())
    .map((s): Message => {
      // One without a time stands where it stood.
      at = s.createdAt ?? at + 1;
      const message = messageType.read({ ...messageType.fresh(s.id), ...fitting(s), chat: chat.id, before, createdAt: at, offset: s.offset ?? offsetAt(at) });
      before = message.id;
      return message;
    });
  const last = messages.at(-1);
  if (!last) return;
  const pictures = new Map(said.flatMap((s) => (s.pictures?.length ? [[s.id, s.pictures] as const] : [])));
  const title = chat.title?.trim();
  const first = messages.find((m) => m.by === "user" && m.text.trim()) ?? messages.find((m) => m.text.trim());
  parcel.talks.push({
    chat: chatType.read({
      ...chatType.fresh(chat.id),
      ...chat,
      title: title || titleFrom(first ? plainText(first) : (last.files[0]?.name ?? pictures.get(last.id)?.[0]?.name ?? "")) || "…",
      named: title ? "user" : "start",
      tip: last.id,
      createdAt: chat.createdAt || messages[0]!.createdAt,
      usedAt: Math.max(chat.usedAt ?? 0, last.createdAt),
    }),
    messages,
    pictures,
    bookmarks: marks.filter((m) => messages.some((o) => o.id === m.message)).map((m) => ({ ...bookmarkType.fresh(m.message), chat: chat.id, name: m.name, createdAt: messages.find((o) => o.id === m.message)!.createdAt })),
  });
}

export interface Remembered {
  bodies: { id: string; text: string; version: number; at: number }[];
  /** `open`: not worked into the newest body yet. */
  entries: { text: string; at: number; about: string; waits: boolean; open: boolean }[];
}

/**
 * What a persona remembers. It goes on from there in its own memory; how it came to be, with every earlier version, is
 * for the user to read, as notes in an ordinary vault, which the persona may read if it is to remember.
 */
export function addMemory(parcel: Parcel, persona: string, vault: string, { bodies, entries }: Remembered): void {
  const t = i18n.t;
  const newest = Math.max(...bodies.map((b) => b.version));
  parcel.memories.push({ persona, text: bodies.find((b) => b.version === newest)?.text ?? "", facts: entries.filter((e) => e.open).map(({ text, at }) => ({ text: text.trim(), at })) });
  for (const b of bodies)
    addNote(parcel, {
      id: idFrom("memory", b.id),
      vault,
      // Only the versions before it go into a folder: the newest is what the persona knew.
      folder: b.version === newest ? "" : t("import.earlier"),
      title: b.version === newest ? t("import.memory") : t("import.version", { n: b.version }),
      text: b.text,
      createdAt: b.at,
    });
  // By month, so that a later file with more in it changes one note and not all.
  const months = new Map<string, Remembered["entries"]>();
  for (const e of [...entries].sort((a, b) => a.at - b.at)) {
    const month = new Date(e.at).toISOString().slice(0, 7);
    months.set(month, [...(months.get(month) ?? []), e]);
  }
  for (const [month, all] of months) {
    const text = all.map((e) => `- ${new Date(e.at).toISOString().slice(0, 10)}${e.about ? ` (${e.about})` : ""}${e.waits ? ` [${t("import.waits")}]` : ""}: ${e.text.trim().replace(/\n/g, "\n  ")}`).join("\n");
    addNote(parcel, { id: idFrom("journal", vault, month, text), vault, folder: t("import.journal"), title: month, text, createdAt: all[0]!.at, writtenAt: all.at(-1)!.at });
  }
}

/** The vault that takes what is a persona's own: its memory and what it made. */
export const thingsOf = (persona: string): string => idFrom("things", persona);
