// SPDX-License-Identifier: AGPL-3.0-or-later
import { Check, ChevronDown, ChevronLeft, ChevronRight, Copy, Pencil, RotateCcw, Sparkles } from "lucide-react";
import { lazy, memo, type ReactNode, Suspense, useState } from "react";
import { useTranslation } from "react-i18next";
import { Face } from "../personas/Face";
import { fontClass } from "../personas/looks";
import type { Persona } from "../personas/persona";
import { showVersion } from "../state/chats";
import { Button, IconButton, TextArea } from "../ui/controls";
import type { Message } from "./chat";
import { piecesOf, type Step } from "./step";
import { Steps } from "./Steps";

const Prose = lazy(() => import("../ui/Prose"));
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

export interface MessageProps {
  message: Message;
  versions?: readonly string[];
  /** An answer is coming: nothing can be changed. */
  busy: boolean;
  rewrite: (id: string, text: string) => void;
}

/** What the user wrote. */
export const Mine = memo(function Mine({ message, versions, busy, rewrite }: MessageProps) {
  const { t } = useTranslation();
  const [text, setText] = useState<string>();
  if (text !== undefined)
    return (
      <div className="grid w-full gap-2 self-end">
        <TextArea autoFocus aria-label={t("talk.edit")} rows={2} value={text} onChange={(e) => setText(e.target.value)} />
        <div className="flex justify-end gap-2">
          <Button onClick={() => setText(undefined)}>{t("common.cancel")}</Button>
          <Button
            look="main"
            disabled={busy || !text.trim()}
            onClick={() => {
              setText(undefined);
              rewrite(message.id, text);
            }}
          >
            {t("talk.send")}
          </Button>
        </div>
      </div>
    );
  return (
    <div id={`m-${message.id}`} className="grid max-w-[84%] justify-items-end self-end">
      <p className="rounded-[16px_16px_4px_16px] bg-soft px-4 py-2.5 font-reading leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">
        <span className="sr-only">{t("talk.you")}: </span>
        {message.text}
      </p>
      <div className="-mr-2.5 flex items-center">
        {versions && <Versions message={message} all={versions} disabled={busy} />}
        <IconButton label={t("talk.edit")} className={small} disabled={busy} onClick={() => setText(message.text)}>
          <Pencil {...icon} />
        </IconButton>
      </div>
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

function Article({ id, persona, thinking, thinksNow, text, steps, children }: { id?: string; persona: Persona; thinking: string; thinksNow?: boolean; text: string; steps: readonly Step[]; children?: ReactNode }) {
  const { t } = useTranslation();
  return (
    <article id={id && `m-${id}`} className="min-w-0">
      <header className="flex items-center gap-2.5 pb-1">
        <Face persona={persona} size={28} />
        <b className="font-display text-[0.9375rem] font-bold text-spot">{persona.name || t("gallery.unnamed")}</b>
      </header>
      {thinking && <Thinking text={thinking} now={thinksNow} />}
      {piecesOf(text, steps).map((piece, n) => (
        // Pieces are only ever added at the end.
        <div key={n}>
          {piece.text && (
            <div className={`markdown ${fontClass[persona.font]} ${persona.font === "handwriting" ? "text-xl" : ""}`}>
              <Suspense fallback={<p className="whitespace-pre-wrap">{piece.text}</p>}>
                <Prose text={piece.text} />
              </Suspense>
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
export const Theirs = memo(function Theirs({ message, versions, busy, persona, again }: MessageProps & { persona: Persona; /** Only for the last one. */ again?: () => void }) {
  const { t } = useTranslation();
  return (
    <Article id={message.id} persona={persona} thinking={message.thinking} text={message.text} steps={message.steps}>
      {message.end !== "done" && <p className="pt-1.5 text-sm text-ink3">{t(`talk.ends.${message.end}`)}</p>}
      <div className="-ml-2.5 flex items-center">
        <CopyButton text={message.text} />
        {again && (
          <IconButton label={t("talk.again")} className={small} disabled={busy} onClick={again}>
            <RotateCcw {...icon} />
          </IconButton>
        )}
        {versions && <Versions message={message} all={versions} disabled={busy} />}
        {again && <small className="truncate pl-1.5 text-[0.8125rem] text-ink3">{message.model}</small>}
      </div>
    </Article>
  );
});

/** An answer while it comes. */
export function ComingAnswer({ persona, thinking, text, steps, checks }: { persona: Persona; thinking: string; text: string; steps: readonly Step[]; checks: boolean }) {
  const { t } = useTranslation();
  return (
    <Article persona={persona} thinking={thinking} thinksNow={!text} text={text} steps={steps}>
      {((!thinking && !text) || steps.at(-1)?.at === text.length) && (
        <p role="status" className="flex items-center gap-1.5 py-2">
          <span className={checks ? "pr-1.5 text-sm text-ink2" : "sr-only"}>{checks ? t("models.checking") : t("talk.waiting", { name: persona.name })}</span>
          {[0, 1, 2].map((n) => (
            <span key={n} style={{ animationDelay: `${n * 0.2}s` }} className="size-2 animate-pulse rounded-full bg-spot" />
          ))}
        </p>
      )}
    </Article>
  );
}
