// SPDX-License-Identifier: AGPL-3.0-or-later
import { conflictMark } from "../i18n/i18n";
import { notDeleted, recordType } from "../storage/records";

/** A collection of notes. (What the storage calls a vault is something else: everything there is, with its key.) */
export interface NoteVault {
  id: string;
  name: string;
  /** What it holds, in a few words. */
  about: string;
  /** Out of sight while private things are hidden. */
  adult: boolean;
  createdAt: number;
  /** Since when it is in the trash. */
  deletedAt: number | null;
}

/** A note: Markdown under a path in its vault, as Kumbu² and Obsidian name files ("Places/Harbour.md"). */
export interface Note {
  id: string;
  /** Its vault's id. */
  vault: string;
  path: string;
  text: string;
  /** Where one of these comes up in a chat that may read the note, the note comes along (triggers.ts). */
  triggers: string[];
  /** Also where the persona said it. */
  triggeredByPersona: boolean;
  createdAt: number;
  writtenAt: number;
  /** Since when it is in the trash. */
  deletedAt: number | null;
}

const text = (v: unknown) => typeof v === "string";
const time = (v: unknown) => typeof v === "number";

export const vaultType = recordType<NoteVault>("vaults", { name: ["", text], about: ["", text], adult: [false, (v) => typeof v === "boolean"], createdAt: [0, time], deletedAt: notDeleted }, {});
export const noteType = recordType<Note>(
  "notes",
  { vault: ["", text], path: ["", text], text: ["", text], triggers: [[], (v) => Array.isArray(v) && v.every(text)], triggeredByPersona: [false, (v) => typeof v === "boolean"], createdAt: [0, time], writtenAt: [0, time], deletedAt: notDeleted },
  {
    texts: ["text"],
    writtenAt: "writtenAt",
    needs: ({ vault }) => [{ collection: "vaults", id: vault }],
    copy: (note, id) => ({ ...note, id, path: pathOf(folderOf(note), `${titleOf(note)} (${conflictMark().replaceAll(forbiddenAnywhere, "-")})`) }),
  },
);

/** What a persona, or a chat, may do in a vault. A vault that isn't named is closed to it. */
export const accesses = ["read", "write"] as const;
export interface Grant {
  vault: string;
  /** "write" includes reading. */
  access: (typeof accesses)[number];
}
export const isGrants = (v: unknown): v is Grant[] =>
  Array.isArray(v) && v.every((g: Partial<Grant> | null) => typeof g?.vault === "string" && accesses.includes(g.access as Grant["access"]));

/** The grants with this vault's changed; null takes it away. The others stay, those of hidden vaults too. */
export const withAccess = (grants: readonly Grant[], vault: string, access: Grant["access"] | null): Grant[] => [
  ...grants.filter((g) => g.vault !== vault),
  ...(access ? [{ vault, access }] : []),
];

const reserved = "__";
/** The name of the vault that is a persona's own memory. No list of vaults shows it, and nobody else can be let in. */
export const memoryVaultName = (persona: string) => `${reserved}${persona}-memory`;
export const isMemoryVault = ({ name }: Pick<NoteVault, "name">) => name.startsWith(reserved);

const same = (a: string, b: string) => a.normalize("NFC").toLowerCase() === b.normalize("NFC").toLowerCase();

/** What keeps a vault from having this name. */
export function vaultNameProblem(name: string, others: readonly NoteVault[]): "missing" | "reserved" | "slash" | "taken" | undefined {
  const wanted = name.trim();
  if (!wanted) return "missing";
  if (wanted.startsWith(reserved)) return "reserved";
  if (wanted.includes("/")) return "slash";
  return others.some((v) => same(v.name, wanted)) ? "taken" : undefined;
}

export const titleOf = ({ path }: Pick<Note, "path">) => path.slice(path.lastIndexOf("/") + 1).replace(/\.md$/i, "");
export const folderOf = ({ path }: Pick<Note, "path">) => path.slice(0, Math.max(0, path.lastIndexOf("/")));
export const pathOf = (folder: string, title: string) => `${folder ? `${folder}/` : ""}${title.trim()}.md`.normalize("NFC");
/** A folder as it was typed, without spaces and slashes nobody meant. */
export const tidyFolder = (typed: string) => typed.split("/").map((s) => s.trim()).filter(Boolean).join("/");

/** Signs that a file system, or a link to the note, couldn't take. */
export const forbiddenSigns = '\\ : * ? " < > | # ^ [ ]';
const forbidden = /[\\:*?"<>|#^[\]\p{Cc}]/u;
const forbiddenAnywhere = /[/\\:*?"<>|#^[\]\p{Cc}]/gu;
const badSegment = (s: string) => forbidden.test(s) || s.startsWith(".");

/** What keeps a note from being at this place. `others`: the notes of its vault, without itself. */
export function placeProblem(folder: string, title: string, others: readonly Pick<Note, "path">[]): "missing" | "title" | "folder" | "taken" | undefined {
  if (!title.trim()) return "missing";
  if (title.includes("/") || badSegment(title.trim())) return "title";
  if (folder && folder.split("/").some(badSegment)) return "folder";
  const path = pathOf(folder, title);
  return others.some((n) => same(n.path, path)) ? "taken" : undefined;
}

/** A title made from what somebody wrote. */
export const titleFor = (words: string): string => words.replace(forbiddenAnywhere, " ").replace(/\s+/g, " ").trim().replace(/^\.+/, "");

/** The title, with a number where there is such a note already. */
export function freeTitle(folder: string, title: string, others: readonly Pick<Note, "path">[]): string {
  for (let n = 1; ; n++) {
    const tried = n === 1 ? title : `${title} ${n}`;
    if (!others.some((o) => same(o.path, pathOf(folder, tried)))) return tried;
  }
}
