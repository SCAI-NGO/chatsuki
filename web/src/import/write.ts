// SPDX-License-Identifier: AGPL-3.0-or-later
import { bookmarkType } from "../chats/bookmark";
import { chatType, type Message, messageType } from "../chats/chat";
import { folderOf, memoryVaultName, type Note, type NoteVault, noteType, pathOf, tidyFolder, titleFor, titleOf, vaultNameProblem, vaultType } from "../notes/note";
import { i18n } from "../i18n/i18n";
import { memoryTextId, memoryVaultId, places } from "../memory/memory";
import { type Persona, personaType, portraitType } from "../personas/persona";
import { drawPicture, drawPortrait } from "../pictures/draw";
import { jpegName, pictureId, pictureType, sightType } from "../pictures/picture";
import type { General } from "../prompt/compose";
import type { Kept, RecordType, Storage } from "../storage/records";
import { entryType } from "../sync/entry";
import { apart } from "../state/trash";
import { type Counts, countsOf, type LooseNote, type Parcel, type Talk } from "./parcel";
import { idFrom } from "./value";

export interface Report {
  /** What the file held, and how much of it is new here. */
  held: Counts;
  added: Counts;
  /** Whether all that the file held is here now: looked up afterwards, not taken for granted. */
  whole: boolean;
  /** Pictures that the browser couldn't read. */
  unread: number;
  /** The texts for all personas: taken, or left because there are others here. */
  general: "taken" | "kept" | null;
}

type Draw = { portrait: typeof drawPortrait; picture: typeof drawPicture };

const low = (path: string) => path.normalize("NFC").toLowerCase();

/** Of what the file holds: what lies in the trash here. Who imports it wants it back. */
function backFrom<T extends { id: string }>(trashed: readonly T[], file: readonly { id: string }[]): T[] {
  const ids = new Set(file.map((x) => x.id));
  return trashed.filter((t) => ids.has(t.id));
}

/** Vaults under names nobody has taken, and notes at places nobody has; those from the trash, too. */
function placed(parcel: Parcel, kept: { vaults: readonly NoteVault[]; notes: readonly Note[] }, back: { vaults: readonly NoteVault[]; notes: readonly Note[] }): { vaults: NoteVault[]; notes: Note[] } {
  const ids = new Set(kept.vaults.map((v) => v.id));
  const names = [...kept.vaults];
  const returning = new Map(back.vaults.map((v) => [v.id, v]));
  const vaults = parcel.vaults
    .map((v) => returning.get(v.id) ?? v)
    .filter((v) => !ids.has(v.id))
    .map((v) => {
      const wanted = v.name.replaceAll("/", "-").replace(/^[\s_]+/, "").trim() || i18n.t("import.unnamed");
      let name = wanted;
      for (let n = 2; vaultNameProblem(name, names) === "taken"; n++) name = `${wanted} ${n}`;
      const vault = { ...v, name };
      names.push(vault);
      return vault;
    });
  const there = new Set(kept.notes.map((n) => n.id));
  const taken = new Set(kept.notes.map((n) => `${n.vault}/${low(n.path)}`));
  const returned = new Map(back.notes.map((n) => [n.id, { ...n, folder: folderOf(n), title: titleOf(n) }]));
  const notes = parcel.notes
    .map((n): LooseNote => returned.get(n.id) ?? n)
    .filter((n) => !there.has(n.id))
    .map(({ folder, title, ...note }): Note => {
      const where = tidyFolder(folder.split("/").map(titleFor).join("/"));
      // A file's name may only be so long, and these are to become files again one day.
      const wanted = [...titleFor(title)].slice(0, 120).join("").trim() || i18n.t("import.unnamed");
      let path = pathOf(where, wanted);
      for (let n = 2; taken.has(`${note.vault}/${low(path)}`); n++) path = pathOf(where, `${wanted} ${n}`);
      taken.add(`${note.vault}/${low(path)}`);
      return { ...note, path };
    });
  return { vaults, notes };
}

/** The chat under other ids, always the same ones for the same `turn`. */
function renamed({ chat, messages, bookmarks, pictures }: Talk, turn: number): Talk {
  const other = (id: string) => idFrom("again", turn, id);
  const id = other(chat.id);
  return {
    chat: { ...chat, id, tip: chat.tip && other(chat.tip) },
    messages: messages.map((m) => ({ ...m, id: other(m.id), chat: id, before: m.before && other(m.before) })),
    bookmarks: bookmarks.map((b) => ({ ...b, id: other(b.id), chat: id })),
    pictures: new Map([...pictures].map(([message, all]) => [other(message), all])),
  };
}

/**
 * Keeps what a file holds. What is here already stays as it is, whatever the file says: it may have been changed since.
 * A chat that has grown gets what is new. So the same file, or a newer one, can be imported again and again.
 */
export async function keepParcel(parcel: Parcel, storage: Storage, general: General, changeGeneral: (change: Partial<General>) => void, progress: (share: number) => void = () => {}, draw: Draw = { portrait: drawPortrait, picture: drawPicture }): Promise<Report> {
  const held = countsOf(parcel);
  const all = Object.values(held).reduce((a, b) => a + b, 0) || 1;
  let done = 0;
  const step = (n: number) => progress(Math.min(1, (done + n) / all));
  const add = async (kind: keyof Counts, work: (step: (n: number) => void) => Promise<number>) => {
    const added = await work(step);
    done += held[kind];
    step(0);
    return added;
  };

  const [chats, personas, vaults, notes] = await Promise.all([storage.list(chatType), storage.list(personaType), storage.list(vaultType), storage.list(noteType)]);
  const chatsHere = new Map(chats.map((c) => [c.id, c]));
  const trashed = { chats: apart(chats)[1], personas: apart(personas)[1], vaults: apart(vaults), notes: apart(notes) };
  const restore = async <T extends Kept & { deletedAt: number | null }>(type: RecordType<T>, back: readonly T[], where: (one: T) => Partial<T> = () => ({})) => {
    for (const r of back) await storage.change(type, r.id, { ...where(r), deletedAt: null } as Partial<T>);
    return back.length;
  };

  // A chat that was deleted here is deleted on all devices, and they would drop it again. It comes back as another one.
  const talks: Talk[] = [];
  for (const talk of parcel.talks) {
    let now = talk;
    for (let turn = 1; !chatsHere.has(now.chat.id) && (await storage.get(entryType, `${chatType.collection}/${now.chat.id}`)); turn++) now = renamed(talk, turn);
    talks.push(now);
  }

  // A file that doesn't say which persona it is of: its chats do, if they are here.
  const isReally = new Map<string, string>();
  if (parcel.guessed) for (const { chat } of talks) if (chatsHere.has(chat.id)) isReally.set(chat.persona, chatsHere.get(chat.id)!.persona);
  const really = (persona: string) => isReally.get(persona) ?? persona;

  const personasHere = new Map(personas.map((p) => [p.id, p]));
  const back = { vaults: backFrom(trashed.vaults[1], parcel.vaults), notes: backFrom(trashed.notes[1], parcel.notes) };
  const place = placed(parcel, { vaults: trashed.vaults[0], notes: trashed.notes[0] }, back);
  const returning = <T extends { id: string }>(placed: readonly T[], from: readonly { id: string }[]) => placed.filter((x) => from.some((b) => b.id === x.id));
  const added: Counts = { personas: 0, chats: 0, messages: 0, pictures: 0, vaults: 0, notes: 0 };
  let unread = 0;
  const lost = new Set<string>();

  added.vaults = await add("vaults", async (s) => (await restore(vaultType, returning(place.vaults, back.vaults), ({ name }) => ({ name }))) + (await storage.add(vaultType, place.vaults, s)));
  const fresh: Persona[] = [];
  for (const p of parcel.personas) {
    const here = personasHere.get(really(p.id));
    if (here) {
      // Its vaults that are new here are of no use to it otherwise. Those it had before may have been taken away on purpose.
      const more = p.vaults.filter((g) => place.vaults.some((v) => v.id === g.vault) && !here.vaults.some((h) => h.vault === g.vault));
      if (more.length > 0) await storage.change(personaType, here.id, { vaults: [...here.vaults, ...more] });
      continue;
    }
    const picture = parcel.pictures.get(p.id);
    let portrait: string | null = null;
    if (picture) {
      try {
        const drawn = { id: idFrom("portrait", p.id), ...(await draw.portrait(new File([picture], "picture"))) };
        await storage.put(portraitType, drawn);
        portrait = drawn.id;
      } catch {
        unread++;
      }
    }
    fresh.push({ ...p, portrait });
  }
  added.personas = await add("personas", async (s) => (await restore(personaType, backFrom(trashed.personas, parcel.personas.map((p) => ({ id: really(p.id) }))))) + (await storage.add(personaType, fresh, s)));
  added.notes = await add("notes", async (s) => (await restore(noteType, returning(place.notes, back.notes), ({ path }) => ({ path }))) + (await storage.add(noteType, place.notes, s)));
  for (const { persona: of, text, facts } of parcel.memories) {
    const persona = really(of);
    const vault = memoryVaultId(persona);
    // Where it has begun to remember here, that stands.
    if (notes.some((n) => n.vault === vault && n.text.trim())) continue;
    const note = (id: string, path: string, text: string, at: number): Note => ({ ...noteType.fresh(id), vault, path, text, createdAt: at, writtenAt: at });
    await storage.add(vaultType, [{ ...vaultType.fresh(vault), name: memoryVaultName(persona), createdAt: Date.now() }]);
    if (text.trim() && (await storage.change(noteType, memoryTextId(persona), { text })) === undefined) await storage.add(noteType, [note(memoryTextId(persona), places.text, text, Date.now())]);
    await storage.add(noteType, facts.map((f, i) => note(idFrom("memory fact", persona, f.text), pathOf(places.facts, `${new Date(f.at).toISOString().slice(0, 10)} ${i + 1}`), f.text, f.at)));
  }
  // Messages before their chats: a chat never names one that isn't there.
  added.messages = await add("messages", (s) => storage.add(messageType, talks.filter((k) => k.pictures.size === 0).flatMap((k) => k.messages), s));
  // Chat by chat, so that an import that stops has something to go on from.
  added.pictures = await add("pictures", async (s) => {
    let [looked, taken] = [0, 0];
    for (const talk of talks) {
      if (talk.pictures.size === 0) continue;
      const shown = new Map<string, Message>();
      for (const [id, loose] of talk.pictures) {
        // One that came in before its pictures could gets them now.
        const here = await storage.get(messageType, id);
        const message = here ?? talk.messages.find((m) => m.id === id)!;
        const pictures = [...message.pictures];
        let files = message.files;
        for (const { id: own, name, open, sight } of loose) {
          s(++looked);
          const picture = pictureId(talk.chat.id, own);
          if (pictures.some((p) => p.id === picture)) continue;
          const drawn = await open().then(draw.picture).catch(() => null);
          if (!drawn) {
            unread++;
            lost.add(picture);
            if (!here && message.by === "user") files = [...files, { name, text: sight?.text || i18n.t("import.picture") }];
            continue;
          }
          await storage.put(pictureType, { id: picture, type: drawn.type, bytes: drawn.bytes });
          if (sight) await storage.put(sightType, { id: picture, ...sight });
          pictures.push({ id: picture, name: jpegName(name), width: drawn.width, height: drawn.height });
          // What stood there in its place.
          if (here) {
            const place = files.findIndex((f) => f.name === name && (f.text === sight?.text || f.text === i18n.t("import.picture")));
            files = files.filter((_, i) => i !== place);
          }
          taken++;
        }
        if (!here) shown.set(id, { ...message, pictures, files });
        else if (pictures.length > here.pictures.length) await storage.change(messageType, id, { pictures, files });
      }
      added.messages += await storage.add(messageType, talk.messages.map((m) => shown.get(m.id) ?? m));
    }
    return taken;
  });
  added.chats = await add("chats", async (s) => (await restore(chatType, backFrom(trashed.chats, talks.map((k) => k.chat)))) + (await storage.add(chatType, talks.filter((k) => !chatsHere.has(k.chat.id)).map(({ chat }) => ({ ...chat, persona: really(chat.persona) })), s)));
  for (const { chat, messages } of talks) {
    const here = chatsHere.get(chat.id);
    // Only where nobody has gone on writing here; else the file's new end is there as another version.
    if (here && here.tip !== chat.tip && messages.some((m) => m.id === here.tip)) await storage.change(chatType, here.id, { tip: chat.tip, usedAt: Math.max(here.usedAt, chat.usedAt) });
  }
  // A bookmark somebody took away would come back with every import, so only new chats bring theirs.
  await storage.add(bookmarkType, talks.filter((k) => !chatsHere.has(k.chat.id)).flatMap((k) => k.bookmarks));

  let told: Report["general"] = null;
  if (parcel.general) {
    const change: Partial<General> = {};
    for (const field of ["instructions", "aboutMe"] as const) if (parcel.general[field].trim() && !general[field].trim()) change[field] = parcel.general[field];
    if (Object.keys(change).length > 0) changeGeneral(change);
    told = (["instructions", "aboutMe"] as const).every((f) => !parcel.general![f].trim() || f in change || general[f] === parcel.general![f]) ? "taken" : "kept";
  }

  const idsOf = async <T extends Kept>(type: RecordType<T>) => new Set((await storage.list(type)).map((r) => r.id));
  const [p, c, said, v, n] = await Promise.all([idsOf(personaType), idsOf(chatType), storage.list(messageType), idsOf(vaultType), idsOf(noteType)]);
  const m = new Set(said.map((x) => x.id));
  const named = new Set(said.flatMap((x) => x.pictures.map((y) => y.id)));
  const pictured = talks.every((k) => [...k.pictures.values()].flat().every((x) => [named, lost].some((all) => all.has(pictureId(k.chat.id, x.id)))));
  const whole = parcel.personas.every((x) => p.has(really(x.id))) && talks.every((k) => c.has(k.chat.id)) && talks.every((k) => k.messages.every((x) => m.has(x.id))) && pictured && parcel.vaults.every((x) => v.has(x.id)) && parcel.notes.every((x) => n.has(x.id));
  return { held, added, whole, unread, general: told };
}
