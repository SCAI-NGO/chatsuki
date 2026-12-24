// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Persona } from "../personas/persona";
import { i18n } from "../i18n/i18n";
import { newPersona } from "../personas/persona";
import { addTalk, emptyParcel, leave, type Left, type LoosePicture, type Parcel, type Said } from "./parcel";
import { idFrom, isRow, number, type Row, row, rows, text, time } from "./value";

/** A chat of ChatGPT or Grok: with nobody Chatsuki knows, so somebody has to say with whom. */
export interface ForeignChat {
  id: string;
  title: string;
  createdAt: number;
  usedAt: number;
  said: Said[];
  left: Left;
}

export interface Foreign {
  from: "ChatGPT" | "Grok";
  chats: ForeignChat[];
  /** Those nobody could make sense of. */
  broken: number;
}

const seconds = (v: unknown) => {
  const s = number(v);
  return s === undefined ? undefined : time(s * 1000);
};

/** Follows the parents from the last one to the first; a ring in them ends it. */
function backFrom<T>(last: T | undefined, before: (one: T) => T | undefined): T[] {
  const path = new Set<T>();
  for (let at = last; at !== undefined && !path.has(at); at = before(at)) path.add(at);
  return [...path].reverse();
}

/** Opens the file a pointer names, if it is in the export. */
type PictureOf = (pointer: string) => (() => Promise<Blob>) | undefined;

function fromChatGpt(c: Row, pictureOf: PictureOf): ForeignChat | null {
  const from = text(c.conversation_id) || text(c.id);
  if (!from || !isRow(c.mapping)) return null;
  const nodes = c.mapping;
  const nodeOf = (id: unknown) => (typeof id === "string" && Object.hasOwn(nodes, id) && isRow(nodes[id]) ? nodes[id] : undefined);
  const id = idFrom("ChatGPT", from);
  const left: Left = {};
  // What was drawn stands in a message of its own, before the one that speaks of it.
  const drawn: LoosePicture[] = [];
  const alone = (): Said[] => {
    const pictures = drawn.splice(0);
    return pictures.length > 0 ? [{ id: idFrom(id, "drawn", pictures[0]!.id), by: "persona", text: "", pictures }] : [];
  };
  const said = backFrom(nodeOf(c.current_node), (n) => nodeOf(n.parent)).flatMap((node, i): Said[] => {
    const m = row(node.message);
    const role = text(row(m.author).role);
    const content = row(m.content);
    const kind = text(content.content_type);
    // What ChatGPT itself hides, and what it was told about the user beside the chat, nobody has said.
    if (!node.message || role === "system" || row(m.metadata).is_visually_hidden_from_conversation === true || kind === "user_editable_context") return [];
    const parts: unknown[] = Array.isArray(content.parts) ? content.parts : [];
    const names = new Map(rows(row(m.metadata).attachments).map((a) => [text(a.id), text(a.name)]));
    const beside = parts.filter(isRow);
    const pictures: LoosePicture[] = [];
    const lost: string[] = [];
    for (const p of beside) {
      const pointer = text(p.asset_pointer);
      const name = names.get(pointer.replace(/^.*:\/\//, "")) || i18n.t("import.pictureName");
      const open = p.content_type === "image_asset_pointer" ? pictureOf(pointer) : undefined;
      if (open) pictures.push({ id: idFrom("picture", pointer), name, open });
      else lost.push(name);
    }
    left.media = (left.media ?? 0) + lost.length;
    const words = parts.filter((p) => typeof p === "string").join("\n\n").trim();
    const speaks = (role === "user" || role === "assistant") && (kind === "text" || kind === "multimodal_text") && (m.recipient === undefined || m.recipient === "all");
    if (!speaks) {
      if (role !== "user") drawn.push(...pictures);
      if (beside.length === 0) left.steps = (left.steps ?? 0) + 1;
      return [];
    }
    const at = seconds(m.create_time);
    const files = role === "user" ? lost.map((name) => ({ name, text: i18n.t("import.picture") })) : [];
    const before = role === "user" ? alone() : [];
    return [...before, { id: idFrom(id, text(m.id) || i), by: role === "user" ? "user" : "persona", text: words, files, pictures: [...drawn.splice(0), ...pictures], ...(at !== undefined && { createdAt: at }), end: m.status === "in_progress" ? "stopped" : "done" }];
  });
  said.push(...alone());
  const createdAt = seconds(c.create_time) ?? 0;
  return { id, title: text(c.title), createdAt, usedAt: seconds(c.update_time) ?? createdAt, said, left };
}

/** Grok's times come as numbers, as text, and as its database writes them. */
function grokTime(v: unknown): number | undefined {
  if (isRow(v)) return grokTime(v.$date ?? v.$numberLong);
  return time(typeof v === "string" && /^\d+$/.test(v.trim()) ? Number(v) : v);
}

function fromGrok(c: Row): ForeignChat | null {
  const about = row(c.conversation);
  const from = text(about.id);
  if (!from) return null;
  const id = idFrom("Grok", from);
  const left: Left = {};
  const all = rows(c.responses).map((r) => row(r.response)).filter((r) => text(r._id) && r.partial !== true);
  const byId = new Map(all.map((r) => [text(r._id), r]));
  const last = all.reduce<Row | undefined>((a, b) => (a && (grokTime(a.create_time) ?? 0) > (grokTime(b.create_time) ?? 0) ? a : b), undefined);
  const said = backFrom(last, (r) => byId.get(text(r.parent_response_id))).map((r): Said => {
    left.media = (left.media ?? 0) + (Array.isArray(r.generated_image_urls) ? r.generated_image_urls.length : 0);
    left.steps = (left.steps ?? 0) + (Array.isArray(r.file_attachments) ? r.file_attachments.length : 0);
    const at = grokTime(r.create_time);
    return {
      id: idFrom(id, text(r._id)),
      by: text(r.sender).toLowerCase() === "human" ? "user" : "persona",
      text: text(r.message).trim(),
      thinking: text(r.thinking_trace).trim() || rows(r.agent_thinking_traces).map((t) => text(t.thinking_trace).trim()).filter(Boolean).join("\n\n"),
      ...(at !== undefined && { createdAt: at }),
    };
  });
  const createdAt = grokTime(about.create_time) ?? 0;
  return { id, title: text(about.title), createdAt, usedAt: grokTime(about.modify_time) ?? createdAt, said, left };
}

/** The chats in a JSON file of ChatGPT (a list) or Grok (an object with one). Null: it is neither. */
export function readForeign(json: unknown, pictureOf: PictureOf = () => undefined): Foreign | null {
  const grok = isRow(json) && Array.isArray(json.conversations) ? json.conversations : null;
  const all = grok ?? (Array.isArray(json) ? json : null);
  if (!all) return null;
  // Any list is a list; only one with such chats in it is ChatGPT's.
  if (!grok && !all.some((c) => isRow(c) && isRow(c.mapping))) return null;
  const read = all.map((c: unknown) => (isRow(c) ? (grok ? fromGrok(c) : fromChatGpt(c, pictureOf)) : null));
  const chats = read.filter((c) => c !== null);
  return {
    from: grok ? "Grok" : "ChatGPT",
    // An empty one isn't broken, but there is nothing to bring.
    chats: chats.filter((c) => c.said.some((s) => s.text || s.files?.length || s.pictures?.length)).sort((a, b) => b.usedAt - a.usedAt),
    broken: read.length - chats.length,
  };
}

/** The same persona each time, for whoever has nobody to take these chats yet. */
export const ownPersona = (from: Foreign["from"]): string => idFrom(from, "persona");

/** The chosen chats, with this persona; null: with a new one that is called like the app they come from. */
export function parcelFrom(foreign: Foreign, chosen: ReadonlySet<string>, persona: string | null, others: readonly Persona[] = []): Parcel {
  const parcel = emptyParcel(foreign.from);
  const id = persona ?? ownPersona(foreign.from);
  if (persona === null) parcel.personas.push({ ...newPersona(others), id, name: foreign.from });
  for (const c of foreign.chats) {
    if (!chosen.has(c.id)) continue;
    addTalk(parcel, { id: c.id, persona: id, title: c.title, createdAt: c.createdAt, usedAt: c.usedAt }, c.said);
    leave(parcel, "media", c.left.media);
    leave(parcel, "steps", c.left.steps);
  }
  leave(parcel, "broken", foreign.broken);
  return parcel;
}
