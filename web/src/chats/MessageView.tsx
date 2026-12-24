// SPDX-License-Identifier: AGPL-3.0-or-later
import { Bookmark, Check, ChevronDown, ChevronLeft, ChevronRight, Copy, Ellipsis, FilePlus, GitBranch, Pencil, RotateCcw, Sparkles } from "lucide-react";
import { memo, type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";
import { ReadButton } from "../voice/InChat";
import { Face } from "../personas/Face";
import { fontClass } from "../personas/looks";
import type { Pictured } from "../pictures/picture";
import { Pictures } from "../pictures/Pictures";
import type { Persona } from "../personas/persona";
import { toggleBookmark, useBookmarks } from "../state/bookmarks";
import { type Coming, showVersion } from "../state/chats";
import { Said } from "../teal/Said";
import { Button, IconButton, TextArea } from "../ui/controls";
import { type Attached, givenBy } from "./attached";
import { type Message, plainText } from "./chat";
import { Files } from "./Files";
import { piecesOf, type Step } from "./step";
import { Steps } from "./Steps";
import { dayAndTime } from "./time";
import { ToNote } from "./ToNote";

const icon = { size: 17, strokeWidth: 1.75 };
const small = "size-10! text-ink3!";

function CopyButton({ text }: { text: string }) {
  const { t } = useTranslation();
  const [done, setDone] = useState(false);
  const copy = () =>
    void navigator.clipboard.writeText(text).then(() => {
      setDone(true);
      setTimeout(() => setDone(false), 1500);
    });
  return (
    <IconButton label={done ? t("lock.copied") : t("lock.copy")} className={small} onClick={copy}>
      {done ? <Check {...icon} /> : <Copy {...icon} />}
    </IconButton>
  );
}

/** Steps through what else was written in this place. */
function Versions({ message, all, disabled }: { message: Message; all: readonly string[]; disabled: boolean }) {
  const { t } = useTranslation();
  const at = all.indexOf(message.id);
  const go = (to: number) => void showVersion(message.chat, all[to]!);
  return (
    <span className="flex items-center text-sm text-ink3 tabular-nums">
      <IconButton label={t("talk.versionBefore")} className={small} disabled={disabled || at === 0} onClick={() => go(at - 1)}>
        <ChevronLeft {...icon} />
      </IconButton>
      {t("talk.version", { n: at + 1, of: all.length })}
      <IconButton label={t("talk.versionAfter")} className={small} disabled={disabled || at === all.length - 1} onClick={() => go(at + 1)}>
        <ChevronRight {...icon} />
      </IconButton>
    </span>
  );
}

function BookmarkButton({ message }: { message: Message }) {
  const { t } = useTranslation();
  const on = useBookmarks((all) => all.has(message.id));
  return (
    <IconButton label={on ? t("talk.unbookmark") : t("talk.bookmark")} aria-pressed={on} className={`size-10! ${on ? "text-spot!" : "text-ink3!"}`} onClick={() => void toggleBookmark(message)}>
      <Bookmark {...icon} fill={on ? "currentColor" : "none"} />
    </IconButton>
  );
}

const wide = "inline-flex min-h-10 items-center gap-2 rounded-[11px] px-2.5 text-sm text-ink2 hover:bg-soft hover:text-ink";

/** What is done with a message more seldom, unfolded below it, and when it was written by whom. */
function More({ message, branch, mine }: { message: Message; branch: (id: string) => void; mine?: boolean }) {
  const { t } = useTranslation();
  const [noting, setNoting] = useState(false);
  return (
    <div className={`grid gap-2 pb-2 ${mine ? "justify-items-end text-right" : "justify-items-start"}`}>
      <div className={`-mx-2.5 flex flex-wrap ${mine ? "justify-end" : ""}`}>
        <button type="button" onClick={() => branch(message.id)} className={wide}>
          <GitBranch {...icon} />
          {t("talk.branch")}
        </button>
        {plainText(message).trim() && (
          <button type="button" aria-expanded={noting} onClick={() => setNoting(!noting)} className={wide}>
            <FilePlus {...icon} />
            {t("talk.toNote")}
          </button>
        )}
      </div>
      {noting && <ToNote message={message} />}
      <small className="text-[0.8125rem] text-ink3">{[dayAndTime(message.createdAt), message.model].filter(Boolean).join(" · ")}</small>
    </div>
  );
}

function MoreButton({ open, turn }: { open: boolean; turn: () => void }) {
  const { t } = useTranslation();
  return (
    <IconButton label={t("talk.more")} aria-expanded={open} className={small} onClick={turn}>
      <Ellipsis {...icon} />
    </IconButton>
  );
}

export interface MessageProps {
  message: Message;
  versions?: readonly string[];
  /** An answer is coming: nothing can be changed. */
  busy: boolean;
  rewrite: (id: string, text: string, files: readonly Attached[], pictures: readonly Pictured[]) => void;
  /** Goes on in a chat of its own from here. */
  branch: (id: string) => void;
}

/** What the user wrote. */
export const Mine = memo(function Mine({ message, versions, busy, rewrite, branch }: MessageProps) {
  const { t } = useTranslation();
  const [text, setText] = useState<string>();
  const [files, setFiles] = useState<readonly Attached[]>([]);
  const [pictures, setPictures] = useState<readonly Pictured[]>([]);
  const [more, setMore] = useState(false);
  if (text !== undefined)
    return (
      <div className="grid w-full grid-cols-1 gap-2 self-end">
        <Pictures pictures={pictures} remove={(id) => setPictures(pictures.filter((p) => p.id !== id))} />
        <Files files={files} remove={(at) => setFiles(files.filter((_, n) => n !== at))} />
        <TextArea autoFocus aria-label={t("talk.edit")} rows={2} value={text} onChange={(e) => setText(e.target.value)} />
        <div className="flex justify-end gap-2">
          <Button onClick={() => setText(undefined)}>{t("common.cancel")}</Button>
          <Button
            look="main"
            disabled={busy || !(text.trim() || files.length > 0 || pictures.length > 0)}
            onClick={() => {
              setText(undefined);
              rewrite(message.id, text, files, pictures);
            }}
          >
            {t("talk.send")}
          </Button>
        </div>
      </div>
    );
  return (
    <div id={`m-${message.id}`} className="grid max-w-[84%] min-w-0 grid-cols-1 justify-items-end self-end">
      {message.pictures.length > 0 && (
        <div className="w-full pb-2">
          <Pictures pictures={message.pictures} />
        </div>
      )}
      {message.files.length > 0 && (
        <div className="w-full pb-2">
          <Files files={message.files} />
        </div>
      )}
      <p className={message.text ? "rounded-[16px_16px_4px_16px] bg-soft px-4 py-2.5 font-reading leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]" : "sr-only"}>
        <span className="sr-only">{t("talk.you")}: </span>
        {message.text}
      </p>
      <div className="-mr-2.5 flex items-center">
        {versions && <Versions message={message} all={versions} disabled={busy} />}
        <IconButton label={t("talk.edit")} className={small} disabled={busy} onClick={() => (setText(message.text), setFiles(givenBy(message.files)), setPictures(message.pictures))}>
          <Pencil {...icon} />
        </IconButton>
        {message.text && <CopyButton text={plainText(message)} />}
        <BookmarkButton message={message} />
        <MoreButton open={more} turn={() => setMore(!more)} />
      </div>
      {more && <More message={message} branch={branch} mine />}
    </div>
  );
});

function Thinking({ text, now }: { text: string; now?: boolean }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-h-9 items-center gap-2 text-sm text-ink2 hover:text-ink">
        <Sparkles size={16} className={`text-spot ${now ? "animate-pulse" : ""}`} />
        {now ? t("talk.thinkingNow") : t("talk.thinking")}
        <ChevronDown size={16} className={open ? "" : "-rotate-90"} />
      </button>
      {open && <p className="mb-2 border-l-[2.5px] border-line pl-3.5 text-[0.9rem] leading-normal whitespace-pre-wrap text-ink2 [overflow-wrap:anywhere]">{text}</p>}
    </div>
  );
}

function Article({ id, persona, thinking, thinksNow, text, steps, whole, children }: { id?: string; persona: Persona; thinking: string; thinksNow?: boolean; text: string; steps: readonly Step[]; /** Long code isn't folded, so that nothing shuts under somebody's eyes. */ whole: boolean; children?: ReactNode }) {
  const { t } = useTranslation();
  const pieces = piecesOf(text, steps);
  return (
    <article id={id && `m-${id}`} className="min-w-0">
      <header className="flex items-center gap-2.5 pb-1">
        <Face persona={persona} size={28} />
        <b className="font-display text-[0.9375rem] font-bold text-spot">{persona.name || t("gallery.unnamed")}</b>
      </header>
      {thinking && <Thinking text={thinking} now={thinksNow} />}
      {pieces.map((piece, n) => (
        // Pieces are only ever added at the end.
        <div key={n}>
          {piece.text && (
            <div className={`markdown ${fontClass[persona.font]} ${persona.font === "handwriting" ? "text-xl" : ""}`}>
              <Said text={piece.text} coming={!id && n === pieces.length - 1} whole={whole} />
            </div>
          )}
          {piece.steps.length > 0 && <Steps steps={piece.steps} />}
        </div>
      ))}
      {children}
    </article>
  );
}

/** What the persona answered. */
export const Theirs = memo(function Theirs({ message, versions, busy, persona, again, branch, fresh }: MessageProps & { persona: Persona; /** Only for the last one. */ again?: () => void; /** It came while the chat was open. */ fresh: boolean }) {
  const { t } = useTranslation();
  const [more, setMore] = useState(false);
  return (
    <Article id={message.id} persona={persona} thinking={message.thinking} text={message.text} steps={message.steps} whole={fresh}>
      {message.pictures.length > 0 && (
        <div className="py-2">
          <Pictures pictures={message.pictures} theirs />
        </div>
      )}
      {message.end !== "done" && <p className="pt-1.5 text-sm text-ink3">{t(`talk.ends.${message.end}`)}</p>}
      <div className="-ml-2.5 flex items-center">
        {message.text && <CopyButton text={plainText(message)} />}
        {message.text && <ReadButton message={message} persona={persona} />}
        <BookmarkButton message={message} />
        {again && (
          <IconButton label={t("talk.again")} className={small} disabled={busy} onClick={again}>
            <RotateCcw {...icon} />
          </IconButton>
        )}
        <MoreButton open={more} turn={() => setMore(!more)} />
        {versions && <Versions message={message} all={versions} disabled={busy} />}
        {again && !more && <small className="truncate pl-1.5 text-[0.8125rem] text-ink3">{message.model}</small>}
      </div>
      {more && <More message={message} branch={branch} />}
    </Article>
  );
});

/** An answer while it comes. */
export function ComingAnswer({ persona, thinking, text, steps, checks, expert, describes }: { persona: Persona; thinking: string; text: string; steps: readonly Step[]; checks: boolean; expert?: Coming["expert"]; /** The model that is just describing a picture. */ describes?: string }) {
  const { t } = useTranslation();
  return (
    <Article persona={persona} thinking={thinking} thinksNow={!text} text={text} steps={steps} whole>
      {(expert || (!thinking && !text) || steps.at(-1)?.at === text.length) && (
        <p role="status" className="flex items-center gap-1.5 py-2">
          <span className={expert || checks || describes ? "min-w-0 pr-1.5 text-sm text-ink2 [overflow-wrap:anywhere]" : "sr-only"}>{expert ? t(`expert.${expert.doing}`, { model: expert.name }) : checks ? t("models.checking") : describes ? t("talk.describing", { model: describes }) : t("talk.waiting", { name: persona.name })}</span>
          {[0, 1, 2].map((n) => (
            <span key={n} style={{ animationDelay: `${n * 0.2}s` }} className="size-2 flex-none animate-pulse rounded-full bg-spot" />
          ))}
        </p>
      )}
    </Article>
  );
}
