// SPDX-License-Identifier: AGPL-3.0-or-later
import { ChevronDown, X } from "lucide-react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { formatLocale } from "../i18n/i18n";
import { Trouble } from "../models/Trouble";
import type { Persona } from "../personas/persona";
import { chosen } from "../state/chats";
import { lookThroughAll, stopLearning, unlooked, useMemory, workInNow } from "../state/memory";
import { connectionOf, useModels } from "../state/models";
import { changeNote, deleteNote, useNotes } from "../state/notes";
import { forgetAll, replaceMemory, writeMemory } from "../state/remembered";
import { Confirmed } from "../ui/Confirmed";
import { Button, IconButton, Labelled, TextArea } from "../ui/controls";
import { type FactNote, memoryVaultId, type Remembered, rememberedIn } from "./memory";

/** What a persona remembers, as it changes. */
export function useMemoryOf(persona: string): Remembered {
  const notes = useNotes((d) => d.notes);
  return useMemo(() => {
    const vault = memoryVaultId(persona);
    return rememberedIn(persona, notes.filter((n) => n.vault === vault));
  }, [persona, notes]);
}

function FactRow({ fact: { note } }: { fact: FactNote }) {
  const { t } = useTranslation();
  return (
    <li className="flex items-start gap-1">
      <TextArea aria-label={t("memory.fact")} rows={1} className="min-w-0 flex-1" value={note.text} onChange={(e) => changeNote(note.id, { text: e.target.value })} onBlur={() => !note.text.trim() && void deleteNote(note.id)} />
      <IconButton label={t("memory.forgetOne", { what: note.text })} onClick={() => void deleteNote(note.id)}>
        <X size={18} />
      </IconButton>
    </li>
  );
}

/** Looks through all chats, after saying how much that is: it may cost something. */
function LookThrough({ persona, disabled }: { persona: Persona; disabled: boolean }) {
  const { t } = useTranslation();
  const [found, setFound] = useState<number | null>(null);
  const count = async () => setFound((await unlooked(persona.id)).reduce((n, c) => n + c.messages, 0));
  if (found === null)
    return (
      <Button disabled={disabled} onClick={() => void count()}>
        {t("memory.look")}
      </Button>
    );
  return (
    <div role="group" className="grid w-full gap-3 rounded-xl bg-side p-4">
      <p role="status">{found === 0 ? t("memory.lookNone") : t("memory.lookText", { n: new Intl.NumberFormat(formatLocale()).format(found) })}</p>
      <div className="flex flex-wrap gap-2">
        <Button autoFocus onClick={() => setFound(null)}>
          {found === 0 ? t("common.back") : t("common.cancel")}
        </Button>
        {found > 0 && (
          <Button
            look="main"
            disabled={disabled}
            onClick={() => {
              setFound(null);
              void lookThroughAll(persona);
            }}
          >
            {t("memory.lookStart")}
          </Button>
        )}
      </div>
    </div>
  );
}

function Earlier({ persona, earlier }: { persona: string } & Pick<Remembered, "earlier">) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const date = new Intl.DateTimeFormat(formatLocale(), { dateStyle: "medium", timeStyle: "short" });
  return (
    <div>
      <Button aria-expanded={open} onClick={() => setOpen(!open)}>
        {t("memory.earlier")}
        <ChevronDown size={16} className={open ? "rotate-180" : ""} />
      </Button>
      {open && (
        <ul className="pt-2">
          {earlier.map((e) => (
            <li key={e.id} className="grid gap-2 border-t border-line py-3 first:border-t-0">
              <b className="text-sm font-semibold text-ink3">{date.format(e.createdAt)}</b>
              <p className="max-h-60 overflow-y-auto font-reading leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">{e.text}</p>
              <Button className="justify-self-start" onClick={() => void replaceMemory(persona, e.text, [])}>
                {t("memory.bringBack")}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** What a persona remembers: to read, to change and to forget. */
export function MemoryPanel({ persona }: { persona: Persona }) {
  const { t } = useTranslation();
  const { text, facts, earlier } = useMemoryOf(persona.id);
  const working = useMemory((m) => m.busy.get(persona.id));
  const failure = useMemory((m) => m.failed.get(persona.id));
  // The model in use may change while the page is open.
  useModels();
  const connection = connectionOf(chosen({ model: null, effort: null }, persona).model);
  const [typed, setTyped] = useState<string | null>(null);
  const busy = working !== undefined;
  return (
    <>
      <Labelled label={t("memory.text")} hint={t("memory.textText")}>
        {(ids) => (
          <TextArea
            {...ids}
            rows={3}
            placeholder={t("memory.textNone")}
            value={typed ?? text}
            onChange={(e) => {
              setTyped(e.target.value);
              void writeMemory(persona.id, e.target.value);
            }}
            onBlur={() => setTyped(null)}
          />
        )}
      </Labelled>
      {facts.length > 0 && (
        <div>
          <h3 className="pb-1.5 text-sm font-semibold text-ink3">{t("memory.facts")}</h3>
          <ul className="grid gap-1.5">
            {facts.map((f) => (
              <FactRow key={f.note.id} fact={f} />
            ))}
          </ul>
          <p className="pt-1.5 text-sm text-ink3">{t("memory.factsText")}</p>
        </div>
      )}
      {busy ? (
        <div className="flex flex-wrap items-center gap-3">
          <p role="status" className="text-ink2">
            {working.left === null ? t("memory.busy") : t("memory.left", { n: new Intl.NumberFormat(formatLocale()).format(working.left) })}
          </p>
          <Button onClick={() => void stopLearning(persona.id)}>{t("memory.stop")}</Button>
        </div>
      ) : (
        <div className="grid gap-2">
          <div className="flex flex-wrap gap-2">
            {facts.length > 0 && (
              <Button disabled={!connection} onClick={() => void workInNow(persona)}>
                {t("memory.workIn")}
              </Button>
            )}
            <LookThrough persona={persona} disabled={!connection} />
          </div>
          {!connection && <p className="text-sm text-ink3">{t("memory.noModel")}</p>}
        </div>
      )}
      {failure && <Trouble failure={failure} address={connection?.address} way={connection?.way} />}
      {earlier.length > 0 && <Earlier persona={persona.id} earlier={earlier} />}
      {(text.trim() !== "" || facts.length > 0 || earlier.length > 0) && !busy && (
        <Confirmed action={t("memory.forget")} question={t("memory.forgetQuestion")} why={t("memory.forgetText")} confirm={t("memory.forget")} run={() => void forgetAll(persona.id)} />
      )}
    </>
  );
}
