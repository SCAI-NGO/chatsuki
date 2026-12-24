// SPDX-License-Identifier: AGPL-3.0-or-later
import { isTools } from "../tools/toolbox";
import type { Effort, Tool, Turn } from "@chatsuki/models";
import { type Grant, isGrants } from "../notes/note";
import { type ModelRef, orNoEffort, orNoModel } from "../models/records";
import { knowsTime, type Persona } from "../personas/persona";
import { type Fields, notDeleted, recordType } from "../storage/records";
import { argsOf, isSteps, piecesOf, type Step } from "./step";
import { type Attached, isAttached, withFiles } from "./attached";
import { isPictured, type Pictured } from "../pictures/picture";
import { type Views, picturesFor, tokensOfPicture } from "../pictures/view";
import { displayPlainText } from "../teal/plainText";

/** A chat with one persona. Its messages are records of their own, chained from `tip` backwards. */
export interface Chat {
  id: string;
  persona: string;
  /** Empty until somebody has written. */
  title: string;
  /** Where the title is from: the first message, the model, or the user, whose word stands. */
  named: "start" | "model" | "user";
  /** Its own, in place of the persona's. */
  model: ModelRef | null;
  effort: Effort | null;
  /** Vaults open in this chat, besides those the persona may always use. */
  vaults: Grant[];
  /** What else may be used here besides what the persona may always use. */
  tools: string[];
  /** The last message of what is shown. */
  tip: string | null;
  /** Up to when what the user wrote has been looked through for the persona's memory. */
  learnedUntil: number;
  usedAt: number;
  createdAt: number;
  /** Since when it is in the trash. */
  deletedAt: number | null;
}

/**
 * One message. It is written once, when it is whole, and never changed: trying again or writing something else makes
 * another message after the same one, and both stay. Only an import may add pictures it had to leave out before.
 */
export interface Message {
  id: string;
  chat: string;
  /** The message it follows. */
  before: string | null;
  by: "user" | "persona";
  text: string;
  /** What the user gave along, as it was then. */
  files: Attached[];
  /** The pictures the user gave along, or that came with an answer in another app. */
  pictures: Pictured[];
  thinking: string;
  /** What the persona did with its tools on the way. */
  steps: Step[];
  createdAt: number;
  /** Minutes the writer's clock was ahead of UTC. */
  offset: number;
  /** The name of the model that wrote it. */
  model: string;
  usage: { input: number; output: number } | null;
  /** "length": it reached a limit. "failed": the connection broke. */
  end: "done" | "stopped" | "length" | "failed";
}

const text = (v: unknown) => typeof v === "string";
const number = (v: unknown) => typeof v === "number";
const textOrNull = (v: unknown) => v === null || text(v);
const oneOf = (...all: string[]) => (v: unknown) => all.includes(v as string);

const chatFields: Fields<Chat> = {
  persona: ["", text],
  title: ["", text],
  named: ["start", oneOf("start", "model", "user")],
  model: orNoModel,
  effort: orNoEffort,
  vaults: [[], isGrants],
  tools: [[], isTools],
  tip: [null, textOrNull],
  learnedUntil: [0, number],
  usedAt: [0, number],
  createdAt: [0, number],
  deletedAt: notDeleted,
};
export const chatType = recordType<Chat>("chats", chatFields, {
  writtenAt: "usedAt",
  needs: ({ persona }) => [{ collection: "personas", id: persona }],
  deletionWins: true,
  settle: (both, mine, theirs) => {
    // The end that was written last is shown; the other one is there as another version.
    const later = mine.usedAt >= theirs.usedAt ? mine : theirs;
    // A title and where it is from belong together, and the user's word stands.
    const { title, named } = mine.named === "user" || theirs.named !== "user" ? mine : theirs;
    return { ...(both.has("tip") && { tip: later.tip }), ...(both.has("learnedUntil") && { learnedUntil: Math.max(mine.learnedUntil ?? 0, theirs.learnedUntil ?? 0) }), ...((both.has("title") || both.has("named")) && { title, named }) };
  },
});

export const messageType = recordType<Message>("messages", {
  chat: ["", text],
  before: [null, textOrNull],
  by: ["user", oneOf("user", "persona")],
  text: ["", text],
  files: [[], isAttached],
  pictures: [[], isPictured],
  thinking: ["", text],
  steps: [[], isSteps],
  createdAt: [0, number],
  offset: [0, number],
  model: ["", text],
  usage: [null, (v) => v === null || (number((v as { input?: unknown }).input) && number((v as { output?: unknown }).output))],
  end: ["done", oneOf("done", "stopped", "length", "failed")],
}, { partOf: ({ chat }) => ({ collection: "chats", id: chat }), deletionWins: true });

/** What was typed and not sent, by chat; it stays on the device. */
export const unsentType = recordType<{ id: string; text: string; files: Attached[]; pictures: Pictured[] }>("unsent", { text: ["", text], files: [[], isAttached], pictures: [[], isPictured] });

export type Messages = ReadonlyMap<string, Message>;

/** What a message says, for everything that isn't the chat itself: copying, searching, titles, notes, files. */
export const plainText = ({ by, text }: Pick<Message, "by" | "text">): string => (by === "persona" ? displayPlainText(text) : text);

/** The messages from the first to the last one, as far as they are loaded. */
export function pathTo(messages: Messages, tip: string | null): Message[] {
  const path: Message[] = [];
  const seen = new Set<string>();
  for (let at = tip; at !== null && !seen.has(at); ) {
    seen.add(at);
    const m = messages.get(at);
    if (!m) break;
    path.push(m);
    at = m.before;
  }
  return path.reverse();
}

/** The pictures a model gets to see: servers take none in an answer. */
export const givenPictures = (path: readonly Message[]): Pictured[] => path.flatMap((m) => (m.by === "user" ? m.pictures : []));

/** The messages that stand at the same place, in the order they came to be; for each message its place among them. */
export function versions(messages: Messages, chat: string): Map<string, string[]> {
  const places = new Map<string, Message[]>();
  for (const m of messages.values()) if (m.chat === chat) places.set(`${m.before} ${m.by}`, [...(places.get(`${m.before} ${m.by}`) ?? []), m]);
  const all = new Map<string, string[]>();
  for (const same of places.values()) {
    if (same.length < 2) continue;
    const ids = same.sort((a, b) => a.createdAt - b.createdAt).map((m) => m.id);
    for (const id of ids) all.set(id, ids);
  }
  return all;
}

/** Where the chat goes on after this message: along the newest one each time. */
export function endFrom(messages: Messages, from: string): string {
  const after = new Map<string, Message>();
  for (const m of messages.values()) if (m.before !== null && (after.get(m.before)?.createdAt ?? -1) <= m.createdAt) after.set(m.before, m);
  let at = from;
  for (let next = after.get(at); next; next = after.get(at)) at = next.id;
  return at;
}

const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const two = (n: number) => String(n).padStart(2, "0");
/** When a message was sent, on the writer's clock. Always the same words: a server recognises what it has read before. */
export function sentStamp({ createdAt, offset }: Pick<Message, "createdAt" | "offset">): string {
  const d = new Date(createdAt + offset * 60_000);
  return `<sent>${days[d.getUTCDay()]} ${d.getUTCDate()} ${months[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${two(d.getUTCHours())}:${two(d.getUTCMinutes())}</sent>`;
}

/** Whether the persona writes first in a new chat. */
export const opens = (p: Persona) => p.roleplay && p.greeting && p.greetingInstructions.trim() !== "";
const openingRules = (p: Persona) => `Compose your opening message to the user — the very first thing you say as they arrive. Follow these rules:

${p.greetingInstructions.trim() || "Greet the user."}

Reply with the opening message only.`;

const wide = /[\u1100-\u11ff\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uffef]/g;
/** About how many tokens a text is; rather too many than too few. */
export function tokensOf(said: string): number {
  const letters = said.match(wide)?.length ?? 0;
  return Math.ceil(letters * 1.1 + (said.length - letters) / 3.5) + 6;
}

/**
 * The chat as the model gets it. Where it doesn't fit any more the oldest messages are left out, many at once, so that
 * the beginning stays the same for a while and the server needn't read everything anew each time. What a persona looked
 * up comes along only with `tools`: servers refuse a chat with tools in it that offers none. `views` are the pictures as
 * this model gets them.
 */
export function turnsFor(persona: Persona, instructions: string, path: readonly Message[], room: number | null, tools: readonly Tool[] = [], views: Views = new Map()): Turn[] {
  const said: Turn[] = [];
  const looks = new Map<Turn, number>();
  const add = (role: "user" | "assistant", words: string) => {
    if (!words.trim()) return;
    const last = said.at(-1);
    // Two in a row, where an answer never came; some templates refuse that.
    if (last?.role === role) last.text += `\n\n${words}`;
    else said.push({ role, text: words });
  };
  const clock = knowsTime(persona);
  // A template wants the user to begin.
  if (path[0]?.by !== "user") add("user", openingRules(persona));
  for (const m of path) {
    if (m.by === "user") {
      const { words: about, sent, tokens } = picturesFor(m.pictures, views);
      const words = withFiles([about, m.text].filter(Boolean).join("\n\n"), m.files);
      add("user", clock ? `${sentStamp(m)}\n${words}` : words);
      const turn = said.at(-1);
      if (sent.length > 0 && turn?.role === "user") {
        turn.pictures = [...(turn.pictures ?? []), ...sent];
        looks.set(turn, (looks.get(turn) ?? 0) + tokens);
      }
    }
    else if (tools.length === 0 || m.steps.length === 0) add("assistant", m.text);
    else
      for (const { text, steps } of piecesOf(m.text, m.steps)) {
        // An answer that was stopped after a step still needs an end.
        if (steps.length === 0) add("assistant", text || "…");
        else said.push({ role: "assistant", text, calls: steps.map((s) => ({ id: s.id, name: s.tool, input: argsOf(s) })) }, ...steps.map(({ id, tool, result }): Turn => ({ role: "tool", text: result, call: { id, name: tool } })));
      }
  }

  let from = 0;
  if (room !== null) {
    const left = room - Math.min(8_192, room / 4) - tokensOf(instructions) - (tools.length > 0 ? tokensOf(JSON.stringify(tools)) : 0);
    const sizes = said.map((t) => tokensOf(t.text) + (looks.get(t) ?? 0) + (t.role === "assistant" && t.calls ? tokensOf(JSON.stringify(t.calls)) : 0));
    const over = sizes.reduce((a, b) => a + b, 0) - left;
    if (over > 0) {
      const step = Math.max(1, left / 4);
      let drop = Math.ceil(over / step) * step;
      while (from < said.length - 1 && drop > 0) drop -= sizes[from++]!;
      while (from < said.length - 1 && said[from]!.role !== "user") from++;
    }
  }
  return [{ role: "system", text: instructions }, ...said.slice(from)];
}

/** The messages the model reads for sure, however much is left out of a long chat: the last ones, for half its room. */
export function stillRead(path: readonly Message[], room: number | null): Message[] {
  if (room === null) return [...path];
  let left = room / 2;
  let from = path.length;
  while (from > 0) {
    const message = path[from - 1]!;
    const { text, files, steps } = message;
    left -= tokensOf(withFiles(text, files)) + givenPictures([message]).reduce((n, p) => n + tokensOfPicture(p), 0) + (steps.length > 0 ? tokensOf(JSON.stringify(steps)) : 0);
    if (left < 0) break;
    from--;
  }
  return path.slice(from);
}

const shortest = 60;
/** The first words of a message, as a title until there is a better one. */
export function titleFrom(words: string): string {
  const line = words.trim().replace(/\s+/g, " ");
  const letters = [...line];
  if (letters.length <= shortest) return line;
  const cut = letters.slice(0, shortest).join("");
  const space = cut.lastIndexOf(" ");
  return `${space > shortest / 2 ? cut.slice(0, space) : cut}…`;
}

export const titleRequest =
  "Generate a short, descriptive title for the conversation above. Respond with ONLY the title — no quotes, no explanation, no punctuation at the end. Maximum 60 characters. Use the language of the conversation.";
/** A model's title without what it puts around it. Empty: it is none. */
export function tidyTitle(said: string): string {
  const line = said.trim().split("\n").find((l) => l.trim())?.trim() ?? "";
  const bare = line.replace(/^(#+\s*|\*\*)|\*\*$/g, "").replace(/^[`'"„“”‘’«»「」]+|[`'"„“”‘’«»「」.]+$/g, "").replace(/\s+/g, " ").trim();
  // Something this long is an answer, not a title.
  return bare.length > 120 ? "" : [...bare].slice(0, shortest).join("");
}
