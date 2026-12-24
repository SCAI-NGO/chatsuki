// SPDX-License-Identifier: AGPL-3.0-or-later
import { i18n } from "../i18n/i18n";
import { tidyPhrases } from "../notes/triggers";
import { personaType } from "../personas/persona";
import { type Files, parseJson, UnreadableFile } from "./archive";
import { nearestSpot } from "./chatsundere";
import { addMemory, addNote, addTalk, addVault, emptyParcel, leave, type Parcel, type Said, thingsOf } from "./parcel";
import { idFrom, number, type Row, row, rows, text, texts, time } from "./value";

export const wantedOfChatsune = (name: string): boolean => /^[a-z_-]+\.json$/.test(name) || /^profile_image\.\w+$/.test(name);

const jsonOf = (files: Files, name: string): Row => {
  const bytes = files.get(name);
  return bytes ? row(parseJson(bytes)) : {};
};

/** The pictures of a message. Newer files name them among its events, sometimes a second time. */
const picturesOf = (m: Row): number => Math.max(rows(m.image_refs).length, rows(m.events).filter((e) => e.kind === "image").reduce((n, e) => n + (rows(e.refs).length || 1), 0));
const filesOf = (m: Row) => rows(m.attachments).map((a) => ({ name: text(a.display_name) || text(a.file_name) || text(a.name) || "file", text: i18n.t("import.picture") }));

/** A persona or a library of Chatsune, which came before Chatsundere. */
export function readChatsune(files: Files, blobs: ReadonlyMap<string, Blob>, manifest: Row): Parcel {
  if (manifest.version !== 1) throw new UnreadableFile("A newer version of Chatsune made this file.");
  const parcel = emptyParcel("Chatsune");
  const t = i18n.t;
  if (manifest.format === "chatsune/knowledge") {
    const library = jsonOf(files, "library.json");
    const vault = addVault(parcel, { id: idFrom("chatsune", "library", text(library.name)), name: text(library.name), about: text(library.description), adult: library.nsfw === true });
    const list = files.get("documents.json");
    const documents = list ? parseJson(list) : [];
    for (const d of rows(Array.isArray(documents) ? documents : row(documents).documents)) addNote(parcel, { id: idFrom(vault, text(d.title), text(d.content)), vault, title: text(d.title), text: text(d.content), triggers: tidyPhrases(texts(d.trigger_phrases)) });
    return parcel;
  }
  const p = jsonOf(files, "persona.json");
  if (!text(p.name)) throw new UnreadableFile("There is no persona in it.");
  const id = idFrom("chatsune", text(p.name));
  parcel.guessed = true;
  const persona = { ...personaType.fresh(id), name: text(p.name), tagline: text(p.tagline), instructions: text(p.system_prompt), adult: p.nsfw === true, memory: p.use_memory !== false, spot: nearestSpot(text(p.colour_scheme)) };
  const picture = [...blobs].find(([name]) => name.startsWith("profile_image."));
  if (picture) parcel.pictures.set(id, picture[1]);

  for (const s of rows(jsonOf(files, "sessions.json").sessions)) {
    const about = row(s.session_fields);
    const from = text(s.original_id);
    if (about.deleted_at) continue;
    if (!from) {
      leave(parcel, "broken");
      continue;
    }
    const chat = idFrom("chatsune", from);
    const said = rows(s.messages).flatMap((m, i): Said[] => {
      if (m.role !== "user" && m.role !== "assistant") return [];
      leave(parcel, "media", picturesOf(m) + rows(m.attachments).length);
      const at = time(m.created_at);
      return [
        {
          id: idFrom(chat, text(m.id) || i),
          by: m.role === "user" ? "user" : "persona",
          text: text(m.content).trim() ? text(m.content) : text(m.refusal_text),
          thinking: text(m.thinking),
          files: m.role === "user" ? filesOf(m) : [],
          ...(at !== undefined && { createdAt: at }),
          end: m.status === "aborted" ? "stopped" : "done",
        },
      ];
    });
    addTalk(parcel, { id: chat, persona: id, title: text(about.title), createdAt: time(about.created_at) ?? 0 }, said);
  }
  persona.createdAt = Math.min(...parcel.talks.map((k) => k.chat.createdAt), time(manifest.exported_at) ?? Date.now());

  const memory = jsonOf(files, "memory.json");
  const remembered = {
    bodies: rows(memory.memory_bodies).filter((b) => text(b.content).trim()).map((b) => ({ id: idFrom(id, text(b.content)), text: text(b.content), version: number(b.version) ?? 0, at: time(b.created_at) ?? persona.createdAt })),
    entries: rows(memory.journal_entries).filter((e) => text(e.content).trim()).map((e) => ({ text: text(e.content), at: time(e.created_at) ?? persona.createdAt, about: text(e.category), waits: e.state === "uncommitted", open: e.state !== "archived" })),
  };
  if (remembered.bodies.length + remembered.entries.length > 0) {
    const vault = addVault(parcel, { id: thingsOf(id), name: t("import.vaultOf", { name: persona.name, from: parcel.from }), about: t("import.vaultAbout"), adult: persona.adult, createdAt: persona.createdAt });
    addMemory(parcel, id, vault, remembered);
    if (persona.memory) persona.vaults = [{ vault, access: "read" }];
    // Up to the last thing it remembered its chats have been looked through.
    const until = Math.max(...[...remembered.bodies, ...remembered.entries].map((r) => r.at));
    for (const { chat } of parcel.talks) chat.learnedUntil = until;
  }
  parcel.personas.push(persona);
  return parcel;
}

