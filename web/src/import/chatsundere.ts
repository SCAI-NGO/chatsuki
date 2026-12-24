// SPDX-License-Identifier: AGPL-3.0-or-later
import { speakers } from "@chatsuki/voice";
import type { Step } from "../chats/step";
import { stepId } from "../chats/step";
import { i18n } from "../i18n/i18n";
import type { Grant } from "../notes/note";
import { tidyPhrases } from "../notes/triggers";
import { type Persona, personaType, temperature } from "../personas/persona";
import { type Spot, spotNames, spots } from "../theme/spots";
import { shortModel } from "../models/records";
import type { VoiceRef } from "../voice/records";
import { type Files, parseJson, UnreadableFile } from "./archive";
import { addMemory, addNote, addTalk, addVault, emptyParcel, leave, type LoosePicture, type Parcel, type Said, thingsOf } from "./parcel";
import { idFrom, isRow, number, type Row, row, rows, text, texts, time } from "./value";

/** The files of an export that are read. Sound and films stay in it. */
export const wantedOfChatsundere = (name: string): boolean => /^[a-z-]+\.json$/.test(name) || /^avatar\.\w+$/.test(name) || /^blobs\/[^/.]+\.(webp|png|jpe?g|gif)$/.test(name);

type Tables = Readonly<Record<string, Row[]>>;

const tableNames = ["providers", "mcp-servers", "mindspaces", "personas", "avatars", "chats", "messages", "pills", "attachments", "artefacts", "compactions", "memory-journal", "memory-bodies", "seed-templates", "libraries", "documents", "projects", "project-files"];

function jsonOf(files: Files, name: string): unknown {
  const bytes = files.get(`${name}.json`);
  return bytes && parseJson(bytes);
}

function accountTables(files: Files, manifest: Row): Tables {
  const counts = row(manifest.counts);
  return Object.fromEntries(
    tableNames.map((name) => {
      const all = rows(jsonOf(files, name));
      // The file says itself how much was in it. Half of somebody's chats must not pass for all of them.
      if (number(counts[name]) !== undefined && counts[name] !== all.length) throw new UnreadableFile(`${name} isn't whole.`);
      return [name, all];
    }),
  );
}

/** The older file with one persona: its tables, and an id where the file has none. */
function personaTables(files: Files): { tables: Tables; guessed: boolean } {
  const persona = jsonOf(files, "persona");
  if (!isRow(persona)) throw new UnreadableFile("There is no persona in it.");
  const memory = row(jsonOf(files, "memory"));
  const [chats, artefacts, journal, bodies] = [rows(jsonOf(files, "chats")), rows(jsonOf(files, "artefacts")), rows(memory.journal), rows(memory.bodies)];
  const known = [...chats, ...artefacts, ...journal, ...bodies].map((r) => text(r.personaId)).find(Boolean);
  const id = known ?? idFrom("chatsundere", text(persona.name));
  const own = (all: Row[]) => all.map((r) => ({ ...r, personaId: id }));
  return {
    guessed: !known,
    tables: {
      personas: [{ ...persona, id }],
      chats: own(chats),
      messages: rows(jsonOf(files, "messages")),
      pills: rows(jsonOf(files, "pills")),
      attachments: rows(jsonOf(files, "attachments")),
      artefacts: own(artefacts),
      compactions: rows(jsonOf(files, "compactions")),
      "memory-journal": own(journal),
      "memory-bodies": own(bodies),
    },
  };
}

/** The older file with one library. */
function libraryTables(files: Files): Tables {
  const library = jsonOf(files, "library");
  if (!isRow(library)) throw new UnreadableFile("There is no library in it.");
  const documents = rows(jsonOf(files, "documents"));
  const id = documents.map((d) => text(d.libraryId)).find(Boolean) ?? idFrom("chatsundere", "library", text(library.name));
  return { libraries: [{ ...library, id }], documents: documents.map((d) => ({ ...d, libraryId: id })) };
}

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
/** The colour of ours that is closest to this one. */
export function nearestSpot(colour: string): Spot {
  if (!/^#[0-9a-f]{6}$/i.test(colour)) return "crimson";
  const hue = (hex: string) => {
    const rgb = channels(hex);
    const [high, low] = [Math.max(...rgb), Math.min(...rgb)];
    // By hue and not by lightness: ours are all as light as text needs them.
    return high === low ? null : rgb.map((v) => (v - low) / (high - low));
  };
  const wanted = hue(colour);
  if (!wanted) return "blue";
  const far = (s: Spot) => hue(spots[s].light)!.reduce((sum, v, i) => sum + (v - wanted[i]!) ** 2, 0);
  return spotNames.reduce((best, s) => (far(s) < far(best) ? s : best));
}

const grokVoices = ["Ara", "Eve", "Leo", "Rex", "Sal"];
/**
 * Only Grok's five, which are the same everywhere. A voice of ElevenLabs may be anybody's, and whether it is a grown-up's
 * is found out where voices are listed, so that one is chosen anew.
 */
function voiceOf(id: unknown, picked: string, providers: readonly Row[]): VoiceRef | null {
  const name = grokVoices.find((v) => v.toLowerCase() === text(id).toLowerCase());
  if (!name) return null;
  const service = picked ? picked.split(":")[0]! : providers.some((p) => p.id === "xai") ? "xai" : "nano-gpt";
  const speaker = { xai: "xai/grok-tts", "nano-gpt": "nano-gpt/xai-tts" }[service];
  return speaker && speakers.some((s) => s.id === speaker) ? { speaker, voice: name.toLowerCase(), name } : null;
}

const grantsFrom = (ids: unknown): Grant[] => [...new Set(texts(ids))].map((vault) => ({ vault, access: "read" }));

function personaFrom(p: Row, id: string, voices: { picked: string; providers: readonly Row[] }): Persona {
  const warm = number(p.temperature) ?? temperature.usual;
  return personaType.read({
    ...personaType.fresh(id),
    name: text(p.name),
    tagline: text(p.tagline),
    spot: nearestSpot(text(p.colour)),
    font: { sans: "sans", serif: "serif", cursive: "handwriting" }[text(p.font)] ?? "app",
    instructions: text(p.instructions),
    tonality: p.chatsundereTonality ?? true,
    adult: p.adultPersona,
    roleplay: p.roleplay,
    narration: p.narration,
    greeting: p.greetingEnabled,
    greetingInstructions: text(p.greetingInstructions),
    timeAwareness: p.timeAwareness ?? null,
    memory: p.useMemory ?? true,
    memoryInstructions: text(p.memoryInstructions),
    aboutMe: text(p.aboutMeOverride),
    temperature: Math.min(temperature.max, Math.max(temperature.min, warm)),
    vaults: grantsFrom(p.libraryIds),
    voice: voiceOf(p.voice, voices.picked, voices.providers),
    narratorVoice: voiceOf(p.narratorVoice, voices.picked, voices.providers),
    createdAt: time(p.createdAt) ?? 0,
  });
}

const by = <T extends Row>(all: readonly T[], field: string): Map<string, T[]> => {
  const map = new Map<string, T[]>();
  for (const r of all) {
    const key = text(r[field]);
    const same = map.get(key);
    if (same) same.push(r);
    else map.set(key, [r]);
  }
  return map;
};
const inOrder = (a: Row, b: Row) => (time(a.createdAt) ?? 0) - (time(b.createdAt) ?? 0) || (text(a.id) < text(b.id) ? -1 : 1);

/** Its tools that are here too, under another name. */
const renamed: Record<string, string> = { web_search: "search_web", web_fetch: "open_page" };

export function stepFrom(pill: Row, at: number): Step | null {
  const p = row(pill.payload);
  const tool = text(p.name);
  // Servers refuse a chat with a tool's name they couldn't have given.
  if (pill.kind !== "tool-call" || !/^[A-Za-z0-9_-]{1,64}$/.test(tool)) return null;
  let input: Record<string, string> = {};
  try {
    input = Object.fromEntries(Object.entries(row(JSON.parse(text(p.argumentsJson) || "{}"))).map(([k, v]) => [k, typeof v === "string" ? v : JSON.stringify(v)]));
  } catch {
    // Cut off while it was written: that it was asked is still true.
  }
  if (tool === "web_fetch") input = { address: input.url ?? "" };
  const failed = text(p.error);
  return { id: stepId(), tool: Object.hasOwn(renamed, tool) ? renamed[tool]! : tool, input, result: failed || (typeof p.result === "string" ? p.result : JSON.stringify(p.result ?? "")), ok: pill.status === "completed" && !failed, note: null, at };
}

/** The picture of an attachment or artefact, if it is in the file. */
type Shown = (one: Row) => LoosePicture | undefined;

function saidFrom(m: Row, pills: ReadonlyMap<string, Row>, attached: readonly Row[], shown: Shown, made: ReadonlyMap<string, Row>, parcel: Parcel): Said | null {
  const role = text(m.role);
  if (role !== "user" && role !== "persona") return null;
  let said = "";
  const thinking: string[] = [];
  const steps: Step[] = [];
  const pictures: LoosePicture[] = [];
  for (const block of rows(m.contentBlocks)) {
    if (block.type === "text") said += said && !/\s$/.test(said) && !/^\s/.test(text(block.text)) && steps.at(-1)?.at === said.length ? `\n\n${text(block.text)}` : text(block.text);
    else if (block.type === "reasoning" && text(block.text).trim()) thinking.push(text(block.text));
    else if (block.type === "pill") {
      const pill = pills.get(text(block.pillId));
      const step = pill && stepFrom(pill, said.length);
      if (step) steps.push(step);
      // What it drew, or got from a tool.
      for (const id of texts(row(pill?.payload).artefactIds)) {
        const picture = made.has(id) && shown(made.get(id)!);
        if (picture) pictures.push(picture);
      }
    }
  }
  const files = [...attached].sort((a, b) => (number(a.order) ?? 0) - (number(b.order) ?? 0)).flatMap((a) => {
    const name = text(a.fileName) || "file";
    if (a.kind === "text") return [{ name, text: text(a.text) }];
    const picture = shown(a);
    if (picture) {
      pictures.push(picture);
      return [];
    }
    leave(parcel, "media");
    return [{ name, text: text(row(a.visionDescription).text) || i18n.t("import.picture") }];
  });
  return {
    id: text(m.id),
    by: role,
    text: said,
    thinking: thinking.join("\n\n"),
    steps,
    files,
    pictures,
    ...(time(m.createdAt) !== undefined && { createdAt: time(m.createdAt)! }),
    ...(number(m.utcOffsetMinutes) !== undefined && { offset: number(m.utcOffsetMinutes)! }),
    end: m.streamingState === "incomplete" ? "stopped" : "done",
  };
}

const fenced = (language: string, code: string) => {
  const fence = "`".repeat(Math.max(3, ...[...code.matchAll(/`{3,}/g)].map((m) => m[0].length + 1)));
  return `${fence}${language}\n${code}\n${fence}`;
};
const extension = (name: string) => /\.(\w{1,12})$/.exec(name)?.[1]?.toLowerCase() ?? "";

/** What Chatsundere wrote, as Chatsuki's records: everything there was, or one persona or library. */
export function readChatsundere(files: Files, blobs: ReadonlyMap<string, Blob>, manifest: Row): Parcel {
  const format = text(manifest.format);
  if (manifest.version !== 1) throw new UnreadableFile("A newer version of Chatsundere made this file.");
  const parcel = emptyParcel("Chatsundere");
  let tables: Tables;
  if (format === "chatsundere/account") tables = accountTables(files, manifest);
  else if (format === "chatsundere/knowledge") tables = libraryTables(files);
  else ({ tables, guessed: parcel.guessed } = personaTables(files));
  const byId = new Map([...blobs].map(([name, blob]) => [name.replace(/^blobs\/|\.\w+$/g, ""), blob]));
  const table = (name: string): Row[] => tables[name] ?? [];
  /** The rows with an id; what has none can't be told apart from others. */
  const named = (name: string): (Row & { id: string })[] =>
    table(name).filter((r): r is Row & { id: string } => {
      if (text(r.id)) return true;
      leave(parcel, "broken");
      return false;
    });
  const settings = row(jsonOf(files, "settings"));
  const t = i18n.t;

  if (text(settings.globalInstructions).trim() || text(settings.globalAboutMe).trim()) parcel.general = { instructions: text(settings.globalInstructions), aboutMe: text(settings.globalAboutMe) };
  leave(parcel, "services", table("providers").length + table("mcp-servers").length);
  leave(parcel, "looks", table("mindspaces").length);
  leave(parcel, "summaries", table("compactions").length);
  leave(parcel, "drafts", table("chats").filter((c) => text(c.draftInput).trim()).length);
  for (const m of rows(manifest.missing)) parcel.missing.push([text(m.name), text(m.owner), text(m.chat)].filter(Boolean).join(" · "));

  for (const l of named("libraries")) addVault(parcel, { id: l.id, name: text(l.name), about: text(l.description), adult: l.nsfw === true, createdAt: time(l.createdAt) ?? 0 });
  const libraries = new Set(parcel.vaults.map((v) => v.id));
  for (const d of named("documents")) {
    if (!libraries.has(text(d.libraryId))) leave(parcel, "broken");
    else addNote(parcel, { id: d.id, vault: text(d.libraryId), title: text(d.title), text: text(d.content), triggers: tidyPhrases(texts(d.triggerPhrases)), triggeredByPersona: d.triggerOnCompanion === true, createdAt: time(d.createdAt) ?? 0, writtenAt: time(d.updatedAt) ?? time(d.createdAt) ?? 0 });
  }

  const voices = { picked: text(settings.ttsOffering), providers: table("providers") };
  const [journal, bodies, artefacts] = [by(table("memory-journal"), "personaId"), by(table("memory-bodies"), "personaId"), by(named("artefacts"), "personaId")];
  const personas = named("personas");
  for (const p of personas) {
    const persona = personaFrom(p, p.id, voices);
    if ((text(p.voice) && !persona.voice) || (text(p.narratorVoice) && !persona.narratorVoice)) leave(parcel, "voices");
    const picture = byId.get(format === "chatsundere/account" ? p.id : "avatar");
    if (picture) parcel.pictures.set(p.id, picture);
    const made = (artefacts.get(p.id) ?? []).filter((a) => a.kind === "text");
    const remembered = {
      bodies: (bodies.get(p.id) ?? []).filter((b) => text(b.content).trim()).map((b) => ({ id: text(b.id), text: text(b.content), version: number(b.version) ?? 0, at: time(b.createdAt) ?? 0 })),
      entries: (journal.get(p.id) ?? []).filter((e) => text(e.content).trim()).map((e) => ({ text: text(e.content), at: time(e.createdAt) ?? 0, about: text(e.category), waits: e.state === "uncommitted", open: e.state !== "archived" })),
    };
    const remembers = remembered.bodies.length + remembered.entries.length > 0;
    if (made.length > 0 || remembers) {
      const vault = addVault(parcel, { id: thingsOf(p.id), name: t("import.vaultOf", { name: persona.name || t("gallery.unnamed"), from: parcel.from }), about: t("import.vaultAbout"), adult: persona.adult, createdAt: persona.createdAt });
      if (remembers) {
        addMemory(parcel, p.id, vault, remembered);
        if (persona.memory) persona.vaults.push({ vault, access: "read" });
      }
      for (const a of made) {
        const kind = text(a.format);
        const code = kind === "code" ? extension(text(a.fileName)) : kind;
        addNote(parcel, { id: a.id, vault, folder: t("import.artefacts"), title: text(a.title) || text(a.fileName), text: kind === "markdown" ? text(a.content) : fenced(code, text(a.content)), createdAt: time(a.createdAt) ?? 0, writtenAt: time(a.updatedAt) ?? time(a.createdAt) ?? 0 });
      }
    }
    parcel.personas.push(persona);
  }

  const messages = by(named("messages"), "chatId");
  const pills = new Map(named("pills").map((p) => [p.id, p]));
  const attached = by(table("attachments").filter((a) => a.state !== "deleted"), "messageId");
  const shown: Shown = (one) => {
    const blob = one.kind === "image" ? byId.get(text(one.id)) : undefined;
    const told = row(one.visionDescription);
    return blob && { id: idFrom("picture", text(one.id)), name: text(one.fileName) || text(one.title), open: async () => blob, ...(text(told.text) && { sight: { text: text(told.text), model: shortModel(text(told.model)) || parcel.from } }) };
  };
  const drawn = new Map(table("artefacts").filter((a) => a.kind !== "text").map((a) => [text(a.id), a]));
  const here = new Set(personas.map((p) => p.id));
  for (const c of named("chats")) {
    if (!here.has(text(c.personaId))) {
      leave(parcel, "broken");
      continue;
    }
    const own = [...(messages.get(c.id) ?? [])].sort(inOrder);
    const said = own.map((m) => saidFrom(m, pills, attached.get(text(m.id)) ?? [], shown, drawn, parcel)).filter((s) => s !== null);
    const marks = own.filter((m) => m.bookmarked === true).map((m) => ({ message: text(m.id), name: text(m.bookmarkLabel) }));
    addTalk(parcel, { id: c.id, persona: text(c.personaId), title: text(c.title), learnedUntil: Math.max(0, ...own.filter((m) => text(m.id) <= text(c.lastExtractedMessageId)).map((m) => time(m.createdAt) ?? 0)), vaults: grantsFrom(c.libraryIds), createdAt: time(c.createdAt) ?? 0 }, said, marks);
  }

  const placed = new Set(parcel.talks.flatMap((k) => [...k.pictures.values()].flat().map((p) => p.id)));
  leave(parcel, "media", [...drawn.keys()].filter((id) => !placed.has(idFrom("picture", id))).length);

  const templates = named("seed-templates");
  if (templates.length > 0) {
    const vault = addVault(parcel, { id: idFrom("chatsundere", "templates"), name: t("import.templates", { from: parcel.from }), adult: templates.some((s) => s.nsfw === true) });
    for (const s of templates) {
      const turns = [...(text(s.greeting) ? [{ role: "persona", text: s.greeting }] : []), ...rows(s.body)];
      addNote(parcel, { id: s.id, vault, title: text(s.name), text: [text(s.description), ...turns.map((u) => `**${u.role === "persona" ? t("import.persona") : t("import.you")}:** ${text(u.text)}`)].filter(Boolean).join("\n\n"), createdAt: time(s.createdAt) ?? 0 });
    }
  }
  for (const p of named("projects")) addVault(parcel, { id: p.id, name: text(p.name), createdAt: time(p.createdAt) ?? 0 });
  const projects = new Set(table("projects").map((p) => text(p.id)));
  for (const f of named("project-files")) {
    if (f.kind !== "markdown") leave(parcel, "media");
    else if (!projects.has(text(f.projectId))) leave(parcel, "broken");
    else {
      const path = text(f.path).split("/").filter(Boolean);
      addNote(parcel, { id: f.id, vault: text(f.projectId), folder: path.slice(0, -1).join("/"), title: (path.at(-1) ?? "").replace(/\.md$/i, ""), text: text(f.text), createdAt: time(f.createdAt) ?? 0, writtenAt: time(f.updatedAt) ?? 0 });
    }
  }
  return parcel;
}
