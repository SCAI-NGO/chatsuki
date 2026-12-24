// SPDX-License-Identifier: AGPL-3.0-or-later
import { tokensOf } from "../chats/chat";
import { idFrom } from "../import/value";
import { folderOf, type Note } from "../notes/note";
import type { Fact } from "./texts";

/*
 * The automatic memory, as Chatsundere has it: facts found in what the user writes, worked into one text now and then.
 * It keeps to a folder of its own in the persona's hidden vault, so that another kind of memory can stand beside it.
 */
const folder = "Automatic";
export const places = { text: `${folder}/Memory.md`, facts: `${folder}/New`, corrections: `${folder}/Corrections`, earlier: `${folder}/Earlier` } as const;

/** The same on every device: two that begin a memory apart begin the same one. */
export const memoryVaultId = (persona: string): string => idFrom("memory vault", persona);
export const memoryTextId = (persona: string): string => idFrom("memory text", persona);

export interface FactNote extends Fact {
  note: Note;
}
export interface Remembered {
  /** All that was worked together, as one text. */
  text: string;
  note: Note | undefined;
  /** What was found since, the oldest first. */
  facts: FactNote[];
  /** How it all was before, the latest first. */
  earlier: Note[];
}

/** What a persona's memory holds. `notes`: those of its hidden vault. */
export function rememberedIn(persona: string, notes: readonly Note[]): Remembered {
  const own = notes.filter((n) => n.path.startsWith(`${folder}/`)).sort((a, b) => a.createdAt - b.createdAt || a.path.localeCompare(b.path, undefined, { numeric: true }));
  const note = own.find((n) => n.id === memoryTextId(persona));
  return {
    text: note?.text ?? "",
    note,
    // Whatever else is there counts: where two devices wrote the text apart, the other one lies beside it and is worked in.
    facts: own.filter((n) => n !== note && folderOf(n) !== places.earlier).map((n) => ({ note: n, text: n.text.trim(), correction: folderOf(n) === places.corrections })),
    earlier: own.filter((n) => folderOf(n) === places.earlier).reverse(),
  };
}

/** The most of the prompt it may take, in tokens. */
export const mostTold = 6_000;

/** What the persona is told of it. Where it doesn't fit, the newest facts stay. `room`: tokens the model can read. */
export function toldOf({ text, facts }: Pick<Remembered, "text"> & { facts: readonly Fact[] }, room: number | null): string {
  let left = Math.min(mostTold, room === null ? mostTold : room / 4);
  let body = text.trim();
  while (body && tokensOf(body) > left) body = body.slice(0, Math.floor(body.length * 0.9)).trimEnd();
  if (body) left -= tokensOf(body);
  const lines: string[] = [];
  for (const f of [...facts].reverse()) {
    if (!f.text) continue;
    left -= tokensOf(f.text);
    if (left < 0) break;
    lines.unshift(`- ${f.text.replace(/\n+/g, " ")}`);
  }
  if (!body && lines.length === 0) return "";
  return ["What you remember about the user from your chats:", "<usermemory>", ...(body ? [body] : []), ...(body && lines.length > 0 ? [""] : []), ...lines, "</usermemory>"].join("\n");
}
