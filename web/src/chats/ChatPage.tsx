// SPDX-License-Identifier: AGPL-3.0-or-later
import { contextOf } from "@chatsuki/models";
import { ArrowUp, Car, ChevronDown, Download, ListTree, Plus, Square, SquarePen } from "lucide-react";
import { type ClipboardEvent, type DragEvent, type KeyboardEvent, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, Navigate, useLocation, useNavigate, useParams } from "react-router-dom";
import { ConnectForm } from "../models/ConnectForm";
import { CheckState, count, EffortChoice, ModelList } from "../models/ModelList";
import { knownId, shortModel } from "../models/records";
import { Trouble } from "../models/Trouble";
import { Face, Picture } from "../personas/Face";
import { PictureTooLarge } from "../pictures/draw";
import { Unseen, useEyes } from "../pictures/EyesChoice";
import { mostPictures, type Pictured } from "../pictures/picture";
import { Pictures } from "../pictures/Pictures";
import { tokensOfPicture } from "../pictures/view";
import { useSpot } from "../personas/looks";
import type { Persona } from "../personas/persona";
import { useBookmarks } from "../state/bookmarks";
import { beginChat, branch, canUseTools, choiceOf, chooseForChat, loadAllMessages, mayUse, openByPersona, openChat, renameChat, rewrite, send, setUnsent, setUnsentFiles, setUnsentPictures, showVersion, stopAnswer, trashChat, tryAgain, unsentKey, useChats } from "../state/chats";
import { changePersona } from "../state/data";
import { chooseUsual, isFree, loadOffers, useModels } from "../state/models";
import { dropUnsentPictures, takePicture } from "../state/pictures";
import { useShownPersonas, useShownVaults } from "../state/privacy";
import { useSearchers } from "../tools/web/services";
import { useExpert } from "../tools/expert/services";
import { AskingCard } from "../tools/mcp/AskingCard";
import { useMcp } from "../tools/mcp/services";
import { ToolSwitches } from "../tools/ToolSwitches";
import { Confirmed } from "../ui/Confirmed";
import { Button, fieldLook, IconButton, Labelled, Segmented, TextArea } from "../ui/controls";
import { setLook, textSizes, useLook } from "../theme/look";
import { download } from "../ui/download";
import { useTitle } from "../ui/hooks";
import { Moon } from "../ui/Moon";
import { BackLink } from "../ui/Page";
import { AttachPanel } from "./AttachPanel";
import { type Attached, isPicture, readFiles, type Refused } from "./attached";
import { firstWords } from "./bookmark";
import { BookmarkRow } from "./Bookmarks";
import { type Chat, type Message, opens, pathTo, tokensOf, versions } from "./chat";
import { asMarkdown, fileNameFor } from "./export";
import { Files } from "./Files";
import { titleOfChat } from "./ChatsPage";
import { withAccess } from "../notes/note";
import { AccessList } from "../notes/AccessList";
import { openVaults } from "../notes/tools";
import { finishDictation, useDictation } from "../voice/dictation";
import { useVoiceHere } from "../voice/here";
import { Shower, useShowers } from "../shower/Shower";
import { DictateButton, LiveButton, useAloud, VoiceBar } from "../voice/InChat";
import { useLive } from "../voice/live";
import { wakeOutput } from "../voice/output";
import { ComingAnswer, Mine, Theirs } from "./MessageView";
import { longDay, sameDay, shortTime } from "./time";

/** Drawn at once when a chat opens; a chat of years would take seconds. */
const shownAtFirst = 60;

const useChoice = (chat: Chat, persona: Persona) => {
  const usual = useModels((m) => m.usual);
  const connections = useModels((m) => m.connections);
  const choice = choiceOf(chat, persona, usual, connections);
  const profile = useModels((m) => (choice.model ? (m.known.get(knownId(choice.model))?.profile ?? null) : null));
  return { ...choice, profile, connected: connections.length > 0 };
};

/** Which model answers, how long it thinks, and how full the chat is. */
function ModelPanel({ chat, persona, full }: { chat: Chat; persona: Persona; full: number | null }) {
  const { t } = useTranslation();
  const { model, effort, profile } = useChoice(chat, persona);
  const [scope, setScope] = useState<"chat" | "always">("chat");
  const apply = (change: Partial<Pick<Chat, "model" | "effort">>, to = scope) => {
    if (to === "chat") {
      void chooseForChat(chat.id, change);
      return;
    }
    changePersona(persona.id, change);
    void chooseForChat(chat.id, Object.fromEntries(Object.keys(change).map((k) => [k, null])));
  };
  return (
    <>
      {full !== null && (
        <p className="flex items-center gap-3 text-sm text-ink2">
          <Moon full={full} size={24} />
          <span>
            <b className="block text-ink">{t("talk.context", { percent: Math.round(full * 100) })}</b>
            {t("talk.contextText")}
          </span>
        </p>
      )}
      <Segmented
        label={t("talk.scope")}
        value={scope}
        choices={[
          { value: "chat", label: t("talk.scopeChat") },
          { value: "always", label: t("talk.scopeAlways", { name: persona.name || t("gallery.unnamed") }) },
        ]}
        change={(to) => {
          setScope(to);
          if (to === "always") apply({ model, effort }, to);
        }}
      />
      <ModelList chosen={model} choose={(m) => apply({ model: m })} />
      {model && <EffortChoice profile={profile} value={effort} change={(e) => apply({ effort: e })} />}
      {model && <CheckState model={model} />}
      <Link to="/settings/models" className="inline-flex min-h-11 items-center justify-self-start text-sm text-ink2 underline underline-offset-4 hover:text-ink">
        {t("talk.toModels")}
      </Link>
    </>
  );
}

/** Which vaults are open here: those of the persona, and more for this chat alone. */
function VaultsHere({ chat, persona }: { chat: Chat; persona: Persona }) {
  const { t } = useTranslation();
  const vaults = useShownVaults();
  if (vaults.length === 0) return null;
  const name = persona.name || t("gallery.unnamed");
  const always = (id: string) => persona.vaults.find((g) => g.vault === id)?.access;
  const whole = vaults.filter((v) => always(v.id) === "write");
  const others = vaults.filter((v) => always(v.id) !== "write");
  return (
    <section className="grid gap-3">
      <div className="text-ink2">
        <h2 className="text-sm font-semibold text-ink3">{t("talk.vaults")}</h2>
        {others.length > 0 && <p>{t("talk.vaultsText")}</p>}
        {whole.length > 0 && <p>{t("talk.vaultsAlways", { name, vaults: whole.map((v) => v.name).join(", ") })}</p>}
      </div>
      <AccessList
        rows={others.map((v) => ({ id: v.id, name: v.name, about: v.about, least: always(v.id), access: chat.vaults.find((g) => g.vault === v.id)?.access ?? always(v.id) }))}
        change={(id, access) => void chooseForChat(chat.id, { vaults: withAccess(chat.vaults, id, access === always(id) ? null : access) })}
      />
    </section>
  );
}

/** What else the persona may use here. */
function ToolsHere({ chat, persona }: { chat: Chat; persona: Persona }) {
  const { t } = useTranslation();
  return <ToolSwitches tools={chat.tools} always={{ tools: persona.tools, name: persona.name || t("gallery.unnamed") }} change={(tools) => void chooseForChat(chat.id, { tools })} />;
}

/** Says why what was opened for a persona stays closed to the model. */
function ToolsShut({ chat, persona }: { chat: Chat; persona: Persona }) {
  const { t } = useTranslation();
  const vaults = useShownVaults();
  const { model, effort, profile } = useChoice(chat, persona);
  const connection = model?.connection;
  useEffect(() => void (connection && loadOffers(connection)), [connection]);
  const check = useModels((m) => m.checks.get(model ? knownId(model) : ""));
  const offered = useModels((m) => m.offered.get(connection ?? ""));
  const web = useSearchers().now && mayUse(chat, persona, "web");
  const expert = useExpert() && mayUse(chat, persona, "expert");
  const server = useMcp((m) => m.servers.some((s) => mayUse(chat, persona, s.id)));
  if (!model || (!web && !expert && !server && openVaults(vaults, persona.vaults, chat.vaults).length === 0) || (profile && canUseTools(profile, effort))) return null;
  // On one's own hardware it is looked at with the next message, if it isn't just now; unless that failed.
  if (!profile && (!offered || offered === "asking" || (isFree(model) && !(check && "trouble" in check)))) return null;
  const name = persona.name || t("gallery.unnamed");
  return <p className="mx-auto w-full max-w-[720px] flex-none px-4 pt-2 text-sm text-ink2 md:px-6">{t(profile ? "talk.noTools" : "talk.toolsUnchecked", { name })}</p>;
}

/** The bookmarks of this chat, and everything the user wrote in it, to go there. */
function Places({ path, persona, go }: { path: readonly Message[]; persona: Persona; go: (message: string) => void }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const bookmarks = useBookmarks();
  const marked = path.filter((m) => bookmarks.has(m.id));
  const mine = path.filter((m) => m.by === "user");
  return (
    <>
      {marked.length > 0 && (
        <section>
          <h2 className="text-sm font-semibold text-ink3">{t("talk.bookmarks")}</h2>
          <ul>
            {marked.map((m) => (
              <BookmarkRow key={m.id} bookmark={bookmarks.get(m.id)!} message={m} below={`${m.by === "user" ? t("talk.you") : persona.name || t("gallery.unnamed")} · ${shortTime(m.createdAt)}`} go={() => go(m.id)} />
            ))}
          </ul>
        </section>
      )}
      {mine.length > 1 && (
        <section className="grid gap-1">
          <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="-mx-2.5 flex min-h-12 items-center gap-3 rounded-xl px-2.5 py-1.5 text-left leading-snug hover:bg-soft">
            <ListTree size={18} strokeWidth={1.75} className="flex-none text-ink3" />
            <span className="flex-1">
              <b className="block font-semibold">{t("talk.contents")}</b>
              <small className="block text-sm text-ink3">{t("talk.contentsText")}</small>
            </span>
            <ChevronDown size={16} className={`flex-none text-ink3 ${open ? "rotate-180" : ""}`} />
          </button>
          {open && (
            <ol className="max-h-[40dvh] overflow-y-auto overscroll-contain">
              {mine.map((m) => (
                <li key={m.id}>
                  <button type="button" onClick={() => go(m.id)} className="flex min-h-11 w-full items-center gap-3 rounded-xl px-2.5 text-left hover:bg-soft">
                    <span className="min-w-0 flex-1 truncate">{firstWords(m)}</span>
                    <small className="flex-none text-[0.8125rem] text-ink3">{shortTime(m.createdAt)}</small>
                  </button>
                </li>
              ))}
            </ol>
          )}
        </section>
      )}
    </>
  );
}

/** Everything about the chat but its model: where to go from here, its vaults, its places, its name and its end. */
function DetailsPanel({ chat, persona, path, go }: { chat: Chat; persona: Persona; path: readonly Message[]; go: (message: string) => void }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const look = useLook();
  const name = persona.name || t("gallery.unnamed");
  const [title, setTitle] = useState(titleOfChat(chat, persona, ""));
  const save = () => {
    const title = titleOfChat(chat, persona, name);
    const ends = { stopped: t("talk.ends.stopped"), length: t("talk.ends.length"), failed: t("talk.ends.failed") };
    download(new Blob([asMarkdown(path, { title, persona: name, you: t("talk.you"), ends })], { type: "text/markdown" }), fileNameFor(title, chat.createdAt));
  };
  const keep = () => {
    if (title.trim() && title.trim() !== titleOfChat(chat, persona, "")) void renameChat(chat.id, title);
  };
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
        <Link to={`/personas/${persona.id}`} className="inline-flex min-h-11 items-center text-ink2 underline underline-offset-4 hover:text-ink">
          {t("talk.toPersona", { name })}
        </Link>
        {chat.tip !== null && persona.chatMode === "topic" && (
          <Link to={`/chats/new/${persona.id}`} className="inline-flex min-h-11 items-center gap-2 text-ink2 underline underline-offset-4 hover:text-ink">
            <SquarePen size={17} strokeWidth={1.75} />
            {t("talk.newWith", { name })}
          </Link>
        )}
      </div>
      <Places path={path} persona={persona} go={go} />
      <VaultsHere chat={chat} persona={persona} />
      <ToolsHere chat={chat} persona={persona} />
      <Segmented label={t("appearance.textSize")} value={look.textSize} choices={textSizes.map((s) => ({ value: s, label: t(`appearance.textSizes.${s}`) }))} change={(textSize) => setLook({ textSize })} />
      {chat.tip !== null && (
        <>
          <Labelled label={t("talk.title")}>
            {(ids) => <input {...ids} type="text" autoComplete="off" maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} onBlur={keep} onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && keep()} className={`${fieldLook} h-11`} />}
          </Labelled>
          <div className="grid justify-items-start gap-1.5">
            <Button onClick={save}>
              <Download size={18} />
              {t("talk.export")}
            </Button>
            <p className="text-sm text-ink3">{t("talk.exportText")}</p>
          </div>
          <Confirmed action={t("talk.remove")} question={t("talk.removeQuestion")} why={t("remove.trashText")} run={() => void trashChat(chat.id).then(() => navigate("/chats", { replace: true }))} />
        </>
      )}
    </>
  );
}

const noFiles: readonly Attached[] = [];
const noPictures: readonly Pictured[] = [];
/** Takes in what is given along with the next message, and says what couldn't be. */
function useFiles(key: string) {
  const files = useChats((d) => d.unsentFiles.get(key) ?? noFiles);
  const pictures = useChats((d) => d.unsentPictures.get(key) ?? noPictures);
  const [refused, setRefused] = useState<Refused[]>([]);
  const [drawing, setDrawing] = useState(0);
  const picturesNow = () => useChats.getState().unsentPictures.get(key) ?? noPictures;
  const addPicture = async (file: File): Promise<Refused | undefined> => {
    const { name } = file;
    if (picturesNow().length >= mostPictures) return { name, why: "many" };
    try {
      const made = await takePicture(file);
      setUnsentPictures(key, [...picturesNow(), made]);
      return undefined;
    } catch (e) {
      return { name, why: e instanceof PictureTooLarge ? "large" : "unread" };
    }
  };
  const add = async (chosen: File[]) => {
    if (chosen.length === 0) return;
    const now = await readFiles(chosen.filter((f) => !isPicture(f)), useChats.getState().unsentFiles.get(key) ?? noFiles);
    setUnsentFiles(key, now.files);
    setRefused(now.refused);
    setDrawing((n) => n + 1);
    // One after the other: a photo takes much memory while it is drawn.
    for (const f of chosen.filter(isPicture)) {
      const why = await addPicture(f);
      if (why) setRefused((all) => [...all, why]);
    }
    setDrawing((n) => n - 1);
  };
  const removePicture = (id: string) => {
    const all = picturesNow();
    setUnsentPictures(key, all.filter((p) => p.id !== id));
    void dropUnsentPictures(all.filter((p) => p.id === id)).catch(() => {});
    setRefused([]);
  };
  const change = (left: readonly Attached[]) => {
    setUnsentFiles(key, left);
    setRefused([]);
  };
  /** They go along with the message now. */
  const taken = () => {
    change([]);
    setUnsentPictures(key, []);
  };
  return { files, pictures, refused, drawing: drawing > 0, add, change, removePicture, taken };
}

const whyRefused = { kind: "talk.notText", size: "talk.tooLarge", unread: "talk.pictureUnread", large: "talk.pictureTooLarge", many: "talk.picturesMany" } as const;

function Composer({ chat, persona, busy, ready, room, sent, given }: { chat: Chat; persona: Persona; busy: boolean; ready: boolean; /** What the model can read at once, if that is known. */ room: number | null; sent: () => void; given: ReturnType<typeof useFiles> }) {
  const { t } = useTranslation();
  const key = unsentKey(chat);
  const text = useChats((d) => d.unsent.get(key) ?? "");
  const { files, pictures, refused, drawing, add, change, removePicture, taken } = given;
  const { model } = useChoice(chat, persona);
  const [adding, setAdding] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const size = useMemo(() => files.reduce((n, f) => n + tokensOf(f.text), 0) + pictures.reduce((n, p) => n + tokensOfPicture(p), 0), [files, pictures]);
  const empty = !text.trim() && files.length === 0 && pictures.length === 0;
  const dictating = useDictation((d) => d.chat === chat.id && d.phase !== "off");
  const live = useLive((l) => l.chat === chat.id);
  const submit = async () => {
    if (busy || !ready || drawing || (empty && !dictating)) return;
    // The answer may be read aloud, and only a tap gives a page its voice.
    wakeOutput();
    // What was just said belongs to the message.
    if (dictating && !(await finishDictation())) return;
    const text = useChats.getState().unsent.get(key) ?? "";
    if (!text.trim() && files.length === 0 && pictures.length === 0) return;
    setUnsent(key, "");
    taken();
    setAdding(false);
    sent();
    void send(chat.id, persona, text, files, pictures);
  };
  const press = (e: KeyboardEvent) => {
    if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
    // On a phone's keyboard Enter is a new line; there is a button beside it. With Ctrl it sends everywhere.
    if (!e.ctrlKey && !e.metaKey && window.matchMedia("(pointer: coarse)").matches) return;
    e.preventDefault();
    void submit();
  };
  const paste = (e: ClipboardEvent) => {
    const pasted = [...e.clipboardData.files];
    // Office programs put a picture of the text beside it.
    if (pasted.length === 0 || !ready || e.clipboardData.getData("text/plain")) return;
    e.preventDefault();
    void add(pasted);
  };
  const label = t("talk.message", { name: persona.name || t("gallery.unnamed") });
  return (
    <div ref={box} className="mx-auto grid w-full max-w-[768px] flex-none grid-cols-1 gap-2 px-3 pt-1.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:px-6">
      {adding && (
        <AttachPanel
          add={(chosen) => {
            setAdding(false);
            void add(chosen);
            box.current!.querySelector("textarea")!.focus();
          }}
        />
      )}
      <Pictures pictures={pictures} remove={removePicture} />
      {drawing && (
        <p role="status" className="text-sm text-ink2">
          {t("talk.readying")}
        </p>
      )}
      <Files files={files} remove={(at) => change(files.filter((_, n) => n !== at))} />
      {refused.map((r, n) => (
        <p key={n} role="alert" className="text-sm text-danger">
          {t(whyRefused[r.why], { name: r.name, n: mostPictures })}
        </p>
      ))}
      {pictures.length > 0 && model && <Unseen model={model} />}
      {room !== null && size > room && <p className="text-sm text-ink2">{t("talk.tooLong", { n: count(size), room: count(room) })}</p>}
      <div className="flex min-w-0 items-end gap-2">
        <IconButton label={t("talk.attach")} aria-expanded={adding} disabled={!ready} className="rounded-full! disabled:text-ink3!" onClick={() => setAdding(!adding)}>
          <Plus size={22} strokeWidth={1.75} className={adding ? "rotate-45" : ""} />
        </IconButton>
        <TextArea aria-label={label} placeholder={label} rows={1} value={text} disabled={!ready} onChange={(e) => setUnsent(key, e.target.value)} onKeyDown={press} onPaste={paste} className="max-h-[40dvh] rounded-[22px]! overflow-y-auto!" />
        {ready && !live && <DictateButton chat={chat.id} />}
        {busy ? (
          <IconButton label={t("talk.stop")} className="rounded-full! bg-ink text-bg!" onClick={() => stopAnswer(chat.id)}>
            <Square size={16} fill="currentColor" />
          </IconButton>
        ) : ready && empty && !drawing && !dictating && !live ? (
          <LiveButton chat={chat.id} persona={persona} />
        ) : (
          <IconButton label={t("talk.send")} disabled={!ready || drawing || (empty && !dictating)} className="rounded-full! bg-ink text-bg! disabled:bg-soft disabled:text-ink3!" onClick={() => void submit()}>
            <ArrowUp size={20} />
          </IconButton>
        )}
      </div>
    </div>
  );
}

/** What stands in the place of messages while there is no model to talk to. */
function NoModel({ connected }: { connected: boolean }) {
  const { t } = useTranslation();
  return (
    <section className="mx-auto grid w-full max-w-md gap-4 pt-4">
      <div>
        <h2 className="font-display text-xl font-bold">{connected ? t("models.choose") : t("models.first")}</h2>
        <p className="text-ink2">{connected ? t("models.usualText") : t("models.text")}</p>
      </div>
      {connected ? <ModelList chosen={null} choose={(m) => void chooseUsual(m)} /> : <ConnectForm />}
    </section>
  );
}

function ChatView({ chat, persona }: { chat: Chat; persona: Persona }) {
  const { t } = useTranslation();
  const { state, key: visit } = useLocation();
  const navigate = useNavigate();
  const wanted = (state as { message?: string } | null)?.message;
  useTitle(t("nav.chats"));
  const messages = useChats((d) => d.messages);
  const coming = useChats((d) => d.coming.get(chat.id));
  const failed = useChats((d) => d.failed.get(chat.id));
  const { model, profile, connected } = useChoice(chat, persona);
  const eyes = useEyes();
  const [panel, setPanel] = useState<"model" | "details">();
  const [loaded, setLoaded] = useState(chat.tip === null);
  const [all, setAll] = useState(false);
  const { path, places } = useMemo(() => ({ path: pathTo(messages, coming ? coming.before : chat.tip), places: versions(messages, chat.id) }), [messages, chat.tip, chat.id, coming?.before, coming === undefined]);
  const busy = coming !== undefined;
  useVoiceHere(chat.id);
  useAloud(coming?.id, chat.id, persona);
  useShowers(chat.id);
  const last = path.at(-1);
  const shown = all ? path : path.slice(-shownAtFirst);

  useEffect(() => {
    let here = true;
    void openChat(chat.id).then(() => here && setLoaded(true));
    // The other versions of a message, in the background.
    void loadAllMessages().catch(() => {});
    return () => {
      here = false;
    };
  }, [chat.id, chat.tip]);
  const hasModel = model !== null;
  useEffect(() => {
    if (hasModel) openByPersona(chat.id, persona);
    // Once, when the chat opens or gets its model; not whenever the persona changes.
  }, [chat.id, hasModel]);

  // Stays at the end while an answer grows, unless somebody has scrolled up to read.
  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  const [away, setAway] = useState(false);
  const toEnd = () => {
    atEnd.current = true;
    setAway(false);
    scroller.current!.scrollTop = scroller.current!.scrollHeight;
  };
  useLayoutEffect(() => {
    const follow = () => {
      if (atEnd.current) scroller.current!.scrollTop = scroller.current!.scrollHeight;
    };
    follow();
    const grows = new ResizeObserver(follow);
    grows.observe(content.current!);
    grows.observe(scroller.current!);
    return () => grows.disconnect();
  }, []);
  const top = useRef(0);
  const scrolled = () => {
    const s = scroller.current!;
    // Something tall may have come in since it was last at the end; only who goes up leaves it.
    atEnd.current = s.scrollHeight - s.scrollTop - s.clientHeight < 40 || (atEnd.current && s.scrollTop >= top.current);
    top.current = s.scrollTop;
    setAway(!atEnd.current);
  };
  // Somebody came here from the search.
  useEffect(() => {
    if (!wanted || !loaded || !messages.has(wanted)) return;
    if (!path.some((m) => m.id === wanted)) {
      void showVersion(chat.id, wanted);
      return;
    }
    atEnd.current = false;
    setAll(true);
    requestAnimationFrame(() => document.getElementById(`m-${wanted}`)?.scrollIntoView({ block: "center" }));
    // `visit`: the same place may be wanted twice.
  }, [wanted, visit, loaded, messages.has(wanted ?? "")]);

  // The same function each time, or every message would be drawn anew with every piece of an answer.
  const personaNow = useRef(persona);
  personaNow.current = persona;
  const change = useCallback((id: string, text: string, files: readonly Attached[], pictures: readonly Pictured[]) => void rewrite(id, personaNow.current, text, files, pictures), []);
  const goOn = useCallback(
    (from: string) => {
      const now = useChats.getState().chats.find((c) => c.id === chat.id)!;
      void branch(from, titleOfChat(now, personaNow.current, t("gallery.unnamed"))).then((made) => made && navigate(`/chats/${made}`));
    },
    [chat.id, navigate, t],
  );
  const [openedAt] = useState(Date.now);
  const goTo = (message: string) => {
    setPanel(undefined);
    navigate(`/chats/${chat.id}`, { replace: true, state: { message } });
  };
  const given = useFiles(unsentKey(chat));
  const [over, setOver] = useState(false);
  const again = useCallback(() => void tryAgain(chat.id, personaNow.current), [chat.id]);

  const used = [...path].reverse().find((m) => m.usage)?.usage;
  const room = profile && contextOf(profile);
  const full = used && room ? Math.min(1, (used.input + used.output) / room) : null;
  const title = chat.tip === null ? t("talk.new") : titleOfChat(chat, persona, t("gallery.unnamed"));
  const below = title === persona.name ? persona.tagline : persona.name;
  const turn = (which: typeof panel) => setPanel(panel === which ? undefined : which);
  const message = (m: Message, n: number) => {
    const before = shown[n - 1];
    const common = { message: m, versions: places.get(m.id), busy, rewrite: change, branch: goOn };
    return (
      <div key={m.id} className="contents">
        {(!before || !sameDay(before.createdAt, m.createdAt)) && <p className="self-center text-[0.8125rem] text-ink3">{longDay(m.createdAt)}</p>}
        {m.by === "user" ? <Mine {...common} /> : <Theirs {...common} persona={persona} fresh={m.createdAt > openedAt} again={m === last && hasModel ? again : undefined} />}
      </div>
    );
  };

  const carriesFiles = (e: DragEvent) => hasModel && e.dataTransfer.types.includes("Files");
  return (
    <div
      style={useSpot(persona)}
      className="relative flex min-h-0 flex-1 flex-col"
      onDragOver={(e) => {
        if (!carriesFiles(e)) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setOver(false)}
      onDrop={(e) => {
        setOver(false);
        if (!carriesFiles(e)) return;
        e.preventDefault();
        void given.add([...e.dataTransfer.files]);
      }}
    >
      <Shower />
      {over && <p className="pointer-events-none absolute inset-3 z-10 grid place-items-center rounded-2xl border-2 border-dashed border-spot bg-tint font-display text-xl font-bold text-spot">{t("talk.drop")}</p>}
      <header className="flex min-h-15 flex-none items-center gap-1 border-b border-line py-1.5 pr-3.5 pl-1 md:pl-3">
        <BackLink to="/chats" />
        <button type="button" aria-expanded={panel === "details"} onClick={() => turn("details")} className="flex min-w-0 flex-1 items-center gap-3 rounded-xl px-2 py-1 text-left hover:bg-soft">
          <Face persona={persona} size={36} />
          <span className="min-w-0 leading-tight">
            <h1 className="truncate font-display font-bold">{title}</h1>
            {below && <small className="block truncate text-[0.8125rem] text-ink3">{below}</small>}
          </span>
          <ChevronDown size={16} className={`flex-none text-ink3 ${panel === "details" ? "rotate-180" : ""}`} />
        </button>
        {hasModel && (
          <button
            type="button"
            aria-label={t("car.open")}
            title={t("car.open")}
            onClick={() => {
              // The browser lets nothing sound that doesn't begin with a tap, and this is the last one for a while.
              wakeOutput();
              navigate(`/chats/${chat.id}/car`, { state: { tapped: true } });
            }}
            className="grid size-11 flex-none place-items-center rounded-full text-ink2 hover:bg-soft hover:text-ink"
          >
            <Car size={20} strokeWidth={1.75} />
          </button>
        )}
        {model && (
          <button
            type="button"
            aria-expanded={panel === "model"}
            aria-label={`${t("models.model")}: ${shortModel(model.model)}${full === null ? "" : `, ${t("talk.context", { percent: Math.round(full * 100) })}`}`}
            onClick={() => turn("model")}
            className="flex h-10 max-w-[44%] flex-none items-center gap-2 rounded-full pr-3.5 pl-2.5 text-sm font-medium ring-[1.5px] ring-inset ring-line hover:ring-ink3"
          >
            <Moon full={full ?? 0} />
            <span className="truncate">{shortModel(model.model)}</span>
          </button>
        )}
      </header>
      {panel && (
        <div className="max-h-[65%] flex-none overflow-y-auto overscroll-contain border-b border-line bg-side">
          <div className="mx-auto grid max-w-[720px] grid-cols-1 gap-5 px-4 py-4 md:px-6">{panel === "model" ? <ModelPanel chat={chat} persona={persona} full={full} /> : <DetailsPanel chat={chat} persona={persona} path={path} go={goTo} />}</div>
        </div>
      )}
      <div ref={scroller} data-scroller onScroll={scrolled} className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div ref={content} className="mx-auto flex max-w-[720px] flex-col gap-4 px-4 py-5 md:px-6">
          {!hasModel ? (
            <NoModel connected={connected} />
          ) : (
            loaded &&
            path.length === 0 &&
            !busy &&
            !failed &&
            !opens(persona) && (
              <div className="grid justify-items-center gap-3 pt-6 text-center">
                <div className="size-40 overflow-hidden rounded-full">
                  <Picture persona={persona} alt="" />
                </div>
                <p className="font-display text-xl font-bold">{persona.name}</p>
                {persona.tagline && <p className="text-ink2">{persona.tagline}</p>}
              </div>
            )
          )}
          {shown.length < path.length && (
            <Button className="self-center" onClick={() => setAll(true)}>
              {t("talk.earlier")}
            </Button>
          )}
          {shown.map(message)}
          {coming && <ComingAnswer persona={persona} thinking={coming.thinking} text={coming.text} steps={coming.steps} checks={coming.checks} expert={coming.expert} describes={coming.describes && eyes ? shortModel(eyes.model) : undefined} />}
          <AskingCard chat={chat.id} persona={persona.name || t("gallery.unnamed")} />
          {!busy && hasModel && (failed || last?.by === "user") && (
            <div className="grid justify-items-start gap-3 rounded-2xl bg-side px-4 py-3.5">
              {failed ? <Trouble failure={failed} /> : <p className="text-ink2">{t("talk.unanswered")}</p>}
              <Button onClick={again}>{t("start.again")}</Button>
            </div>
          )}
        </div>
      </div>
      <div className="relative">
        {away && (
          <IconButton label={t("talk.toEnd")} onClick={toEnd} className="absolute! -top-12 left-1/2 -translate-x-1/2 rounded-full! bg-raise shadow-lg ring-1 ring-line">
            <ChevronDown size={20} />
          </IconButton>
        )}
        <ToolsShut chat={chat} persona={persona} />
        <VoiceBar chat={chat.id} persona={persona} />
        <Composer chat={chat} persona={persona} busy={busy} ready={hasModel} room={room} sent={toEnd} given={given} />
      </div>
    </div>
  );
}

/** A chat, by its own address or, before its first message, by its persona's. */
export function ChatPage() {
  const { id, persona: withPersona } = useParams();
  const navigate = useNavigate();
  const personas = useShownPersonas();
  const begun = useChats((d) => (withPersona ? d.begun.get(withPersona) : undefined));
  const [seen, setSeen] = useState<string>();
  const kept = useChats((d) => d.chats.find((c) => c.id === (id ?? seen)));
  const chat = begun ?? kept;
  const persona = personas.find((p) => p.id === (chat?.persona ?? withPersona));
  useEffect(() => {
    if (!withPersona || !persona) return;
    if (begun) setSeen(begun.id);
    // It has its first message now, and with it an address of its own.
    else if (kept) navigate(`/chats/${kept.id}`, { replace: true });
    else beginChat(withPersona);
  }, [withPersona, persona?.id, begun?.id, kept?.id]);
  if (!persona || (id && !chat)) return <Navigate to="/chats" replace />;
  return chat ? <ChatView key={chat.id} chat={chat} persona={persona} /> : null;
}
