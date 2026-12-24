// SPDX-License-Identifier: AGPL-3.0-or-later
import { Bookmark as BookmarkIcon, Eye, EyeOff, FileText, Library, LockKeyhole, Plus, Search, Sparkles, SquarePen } from "lucide-react";
import { type KeyboardEvent, type ReactNode, useEffect, useId, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router-dom";
import { firstWords } from "../chats/bookmark";
import { type Chat, type Message, plainText } from "../chats/chat";
import { titleOfChat } from "../chats/ChatsPage";
import { findInNotes, type FoundNote } from "../notes/eidolon";
import { folderOf, type Note, titleOf } from "../notes/note";
import { Face } from "../personas/Face";
import type { Persona } from "../personas/persona";
import { settingsSections } from "../settings/SettingsPage";
import { setHidePrivate, useHidePrivate, useShownChats, useShownPersonas, useShownVaults } from "../state/privacy";
import { loadAllMessages, useChats } from "../state/chats";
import { useBookmarks } from "../state/bookmarks";
import { findByMeaning, lookForModel, useMeaning } from "../state/meaning";
import { useNotes } from "../state/notes";
import { lockNow, useVault } from "../state/vault";
import { findPersonas, foldFast, matches, passage, type Piece } from "./find";

interface Entry {
  id: string;
  picture: ReactNode;
  title: string;
  below?: ReactNode;
  run: () => void;
  /** Its name says what it did, so the list stays open. */
  stays?: boolean;
}

const Glyph = ({ children }: { children: ReactNode }) => <span className="grid size-10 flex-none place-items-center rounded-[11px] bg-soft text-ink2">{children}</span>;
const Passage = ({ pieces }: { pieces: readonly Piece[] }) => pieces.map((p, n) => (p.hit ? <mark key={n} className="rounded-[3px] bg-tint text-spot">{p.text}</mark> : p.text));

/** Notes called so, then those that say it. */
function useFoundNotes(typed: string): { note: Note; line?: string }[] {
  const vaults = useShownVaults();
  const all = useNotes((d) => d.notes);
  const [found, setFound] = useState<{ typed: string; notes: FoundNote[] }>({ typed: "", notes: [] });
  const shown = vaults.map((v) => v.id).join();
  useEffect(() => {
    let wanted = true;
    void findInNotes(vaults, all, typed).then((notes) => wanted && setFound({ typed, notes }));
    return () => {
      wanted = false;
    };
    // `shown` stands for the vaults, whose list is another one each time.
  }, [typed, all, shown]);
  if (!typed.trim()) return [];
  const open = new Set(vaults.map((v) => v.id));
  const named = all.filter((n) => open.has(n.vault) && matches(titleOf(n), typed)).slice(0, 20);
  // The finds of the letters before stay until the new ones are there, but none that are gone or hidden since.
  const said = found.notes.filter((f) => all.includes(f.note) && open.has(f.note.vault));
  const lines = new Map(said.map((f) => [f.note, f.line]));
  return [...named.map((note) => ({ note, line: lines.get(note) })), ...said.filter((f) => !named.includes(f.note))];
}

const pause = 300;
/** Notes that mean what was typed, best first; those of the last question stay until the next ones are there. */
function useNearNotes(typed: string): { note: Note; line: string }[] {
  const on = useMeaning((m) => m.on);
  const vaults = useShownVaults();
  const all = useNotes((d) => d.notes);
  const [near, setNear] = useState<{ note: Note; line: string }[]>([]);
  const open = new Set(vaults.map((v) => v.id));
  // Two letters mean nothing yet, except where a letter is a word.
  const question = on && (typed.trim().length > 2 || /\p{Script=Han}/u.test(typed)) ? typed.trim() : "";
  const shown = [...open].join();
  useEffect(() => {
    if (!question) {
      setNear([]);
      return;
    }
    let wanted = true;
    const timer = setTimeout(
      () =>
        void findByMeaning(all.filter((n) => open.has(n.vault)), question, 8).then(
          (hits) => wanted && setNear(hits.map(({ document, chunk }) => ({ note: document.note, line: chunk.text }))),
          () => wanted && setNear([]),
        ),
      pause,
    );
    return () => {
      wanted = false;
      clearTimeout(timer);
    };
    // `shown` stands for the vaults, whose list is another one each time.
  }, [question, all, shown]);
  return near.filter((n) => all.includes(n.note) && open.has(n.note.vault));
}

/** What a message says as it is shown: a persona's with TEAL's emojis in place of its tags. */
const plain = new WeakMap<Message, string>();
/** A message as it is searched; made once, as folding letter by letter takes long over thousands of them. */
const plainOf = (m: Message) => {
  const known = plain.get(m) ?? foldFast(plainText(m));
  plain.set(m, known);
  return known;
};

/** Chats called so, then those in which it was said, each with the last place. */
function useFoundChats(typed: string): { chat: Chat; persona: Persona; said?: Message }[] {
  const chats = useShownChats();
  const messages = useChats((d) => d.messages);
  const looks = typed.trim() !== "";
  useEffect(() => {
    if (looks) void loadAllMessages().catch(() => {});
  }, [looks]);
  const { t } = useTranslation();
  const said = useMemo(() => {
    const words = foldFast(typed).split(/\s+/).filter(Boolean);
    const found = new Map<string, Message>();
    if (words.length === 0) return found;
    for (const m of messages.values()) if ((found.get(m.chat)?.createdAt ?? -1) < m.createdAt && words.every((w) => plainOf(m).includes(w))) found.set(m.chat, m);
    return found;
  }, [messages, typed]);
  if (!looks) return chats.slice(0, 5);
  const named = chats.filter(({ chat, persona }) => matches(titleOfChat(chat, persona, t("gallery.unnamed")), typed));
  return [...named, ...chats.filter((c) => said.has(c.chat.id) && !named.includes(c))].slice(0, 20).map((c) => ({ ...c, said: said.get(c.chat.id) }));
}

/** Everything that fits what was typed, in groups. */
function useFound(typed: string): { title: string; entries: Entry[] }[] {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const personas = useShownPersonas();
  const hide = useHidePrivate();
  const locked = useVault((v) => v.locked);
  const vaults = useShownVaults();
  const notes = useFoundNotes(typed);
  const near = useNearNotes(typed).filter((n) => !notes.some((f) => f.note === n.note));
  const chats = useFoundChats(typed);
  const shownChats = useShownChats();
  const messages = useChats((d) => d.messages);
  // Those with a name of their own; the others are found by what the message says.
  const marked = [...useBookmarks().values()].filter((b) => typed.trim() && b.name && matches(b.name, typed));
  const word = typed.trim().split(/\s+/)[0] ?? "";
  const icon = { size: 20, strokeWidth: 1.75 };
  const commands: Entry[] = [
    { id: "chat", picture: <SquarePen {...icon} />, title: t("talk.new"), run: () => navigate("/chats/new") },
    { id: "new", picture: <Plus {...icon} />, title: t("nav.newPersona"), run: () => navigate("/personas/new") },
    { id: "private", picture: hide ? <Eye {...icon} /> : <EyeOff {...icon} />, title: hide ? t("search.showPrivate") : t("privacy.hide"), run: () => setHidePrivate(!hide), stays: true },
    ...(locked ? [{ id: "lock", picture: <LockKeyhole {...icon} />, title: t("lock.now"), run: () => void lockNow() }] : []),
  ];
  const places: Entry[] = settingsSections.map(({ id, Icon }) => ({ id: `settings-${id}`, picture: <Icon {...icon} />, title: t(`settings.${id}`), below: t(`settings.${id}Text`), run: () => navigate(`/settings/${id}`) }));
  const placeOf = (note: Note) => [vaults.find((v) => v.id === note.vault)?.name, folderOf(note)].filter(Boolean).join(" / ");
  const fits = (e: Entry) => matches(`${e.title} ${typeof e.below === "string" ? e.below : ""}`, typed);
  const glyph = (e: Entry) => ({ ...e, picture: <Glyph>{e.picture}</Glyph> });
  return [
    {
      title: t("nav.personas"),
      entries: findPersonas(personas, typed).map(({ persona, passage }) => ({
        id: `persona-${persona.id}`,
        picture: <Face persona={persona} size={40} />,
        title: persona.name || t("gallery.unnamed"),
        below: passage ? <Passage pieces={passage} /> : persona.tagline,
        run: () => navigate(`/personas/${persona.id}`),
      })),
    },
    {
      title: t("nav.chats"),
      entries: chats.map(({ chat, persona, said }) => {
        const pieces = said && (passage(plainText(said), typed) ?? passage(plainText(said), word));
        return {
          id: `chat-${chat.id}`,
          picture: <Face persona={persona} size={40} />,
          title: titleOfChat(chat, persona, t("gallery.unnamed")),
          below: pieces ? <Passage pieces={pieces} /> : persona.name,
          run: () => navigate(`/chats/${chat.id}`, { state: said && { message: said.id } }),
        };
      }),
    },
    {
      title: t("talk.bookmarks"),
      entries: marked.flatMap((b) => {
        const chat = shownChats.find((c) => c.chat.id === b.chat);
        const message = messages.get(b.id);
        if (!chat || !message) return [];
        return [glyph({ id: `bookmark-${b.id}`, picture: <BookmarkIcon {...icon} />, title: b.name, below: firstWords(message), run: () => navigate(`/chats/${b.chat}`, { state: { message: b.id } }) })];
      }),
    },
    {
      title: t("nav.vaults"),
      entries: vaults
        .filter((v) => matches(`${v.name} ${v.about}`, typed))
        .map((v) => glyph({ id: `vault-${v.id}`, picture: <Library {...icon} />, title: v.name, below: v.about, run: () => navigate(`/vaults/${v.id}`) })),
    },
    {
      title: t("notes.all"),
      entries: notes.map(({ note, line }) => {
        const pieces = line && (passage(line, typed) ?? passage(line, word));
        return glyph({
          id: `note-${note.id}`,
          picture: <FileText {...icon} />,
          title: titleOf(note),
          below: (
            <>
              {placeOf(note)}
              {line && <> · {pieces ? <Passage pieces={pieces} /> : line}</>}
            </>
          ),
          run: () => navigate(`/vaults/${note.vault}/${note.id}`),
        });
      }),
    },
    {
      title: t("search.related"),
      entries: near.map(({ note, line }) =>
        glyph({ id: `near-${note.id}`, picture: <Sparkles {...icon} />, title: titleOf(note), below: `${placeOf(note)} · ${line.replace(/\s+/g, " ").slice(0, 200)}`, run: () => navigate(`/vaults/${note.vault}/${note.id}`) }),
      ),
    },
    { title: t("search.commands"), entries: commands.filter(fits).map(glyph) },
    { title: t("settings.title"), entries: places.filter(fits).map(glyph) },
  ].filter((g) => g.entries.length > 0);
}

/** The field and what it finds. `done` is told when something was chosen. */
export function SearchList({ focus, done }: { focus?: boolean; done?: () => void }) {
  const { t } = useTranslation();
  const [typed, setTyped] = useState("");
  const [at, setAt] = useState(-1);
  const list = useRef<HTMLDivElement>(null);
  const id = useId();
  const groups = useFound(typed);
  const entries = groups.flatMap((g) => g.entries);
  const couldMean = useMeaning((m) => !m.on && m.offered === true) && typed.trim() !== "";
  const hasNotes = useShownVaults().length > 0;
  useEffect(() => void (hasNotes && lookForModel()), [hasNotes]);
  // What is chosen by Enter: the first find, unless the arrows went elsewhere.
  const current = at >= 0 ? Math.min(at, entries.length - 1) : typed.trim() ? 0 : -1;
  const chosen = entries[current];
  const place = (e: Entry) => `${id}-${e.id}`;

  useEffect(() => {
    if (at >= 0) list.current!.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [at]);

  const run = (entry: Entry) => {
    if (!entry.stays) done?.();
    entry.run();
  };
  const press = (e: KeyboardEvent) => {
    if (e.nativeEvent.isComposing || entries.length === 0) return;
    if (e.key === "ArrowDown") setAt((current + 1) % entries.length);
    else if (e.key === "ArrowUp") setAt(current <= 0 ? entries.length - 1 : current - 1);
    else if (e.key === "Enter" && chosen) run(chosen);
    else return;
    e.preventDefault();
  };
  return (
    <>
      <label className="flex h-12.5 flex-none items-center gap-2.5 rounded-[14px] bg-soft px-3.5 text-ink3 focus-within:ring-2 focus-within:ring-spot focus-within:ring-inset">
        <Search size={20} strokeWidth={1.75} className="flex-none" />
        <input
          type="text"
          role="combobox"
          aria-label={t("nav.search")}
          aria-expanded={entries.length > 0}
          aria-controls={`${id}-list`}
          aria-activedescendant={chosen && place(chosen)}
          aria-autocomplete="list"
          autoComplete="off"
          spellCheck={false}
          enterKeyHint="go"
          autoFocus={focus}
          placeholder={t("search.hint")}
          value={typed}
          onChange={(e) => {
            setTyped(e.target.value);
            setAt(-1);
          }}
          onKeyDown={press}
          className="h-full min-w-0 flex-1 bg-transparent text-ink outline-none placeholder:text-ink3"
        />
      </label>
      <div ref={list} id={`${id}-list`} role="listbox" aria-label={t("nav.search")} className="-mx-2.5 min-h-0 overflow-y-auto overscroll-contain px-2.5 pb-2">
        {groups.map((g) => (
          <div key={g.title} role="group" aria-label={g.title}>
            <p aria-hidden="true" className="pt-4 pb-1 text-sm font-semibold text-ink3">
              {g.title}
            </p>
            {g.entries.map((e) => (
              <div
                key={e.id}
                id={place(e)}
                role="option"
                aria-selected={e === chosen}
                onClick={() => run(e)}
                className="-mx-2.5 flex min-h-13 cursor-pointer items-center gap-3 rounded-xl px-2.5 py-1.5 hover:bg-soft aria-selected:bg-soft"
              >
                {e.picture}
                <span className="min-w-0 flex-1 leading-snug">
                  <b className="block truncate font-semibold">{e.title}</b>
                  {e.below && <small className="line-clamp-2 text-sm text-ink3 [overflow-wrap:anywhere]">{e.below}</small>}
                </span>
              </div>
            ))}
          </div>
        ))}
      </div>
      {entries.length === 0 && (
        <p role="status" className="py-8 text-center text-ink3">
          <b className="block text-ink">{t("search.none")}</b>
          {t("search.noneText")}
        </p>
      )}
      {couldMean && hasNotes && (
        <Link to="/settings/search" onClick={done} className="flex min-h-11 flex-none items-center gap-2.5 text-sm text-ink2 underline-offset-4 hover:text-ink hover:underline">
          <Sparkles size={16} className="flex-none text-spot" />
          {t("search.offer")}
        </Link>
      )}
    </>
  );
}
