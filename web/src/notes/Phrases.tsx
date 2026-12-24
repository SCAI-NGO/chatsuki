// SPDX-License-Identifier: AGPL-3.0-or-later
import { X } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { changeNote } from "../state/notes";
import { fieldLook, Labelled, Switch } from "../ui/controls";
import type { Note } from "./note";
import { tidyPhrases } from "./triggers";

/** The phrases that bring a note into a chat. */
export function Phrases({ note }: { note: Note }) {
  const { t } = useTranslation();
  const [typed, setTyped] = useState("");
  const set = (phrases: readonly string[]) => changeNote(note.id, { triggers: tidyPhrases(phrases), ...(phrases.length === 0 && { triggeredByPersona: false }) });
  const add = (words: string) => {
    setTyped("");
    if (words.trim()) set([...note.triggers, ...words.split(/[,\n、，]/)]);
  };
  const none = note.triggers.length === 0;
  return (
    <div className="grid gap-1">
      <Labelled label={t("notes.phrases")} hint={t("notes.phrasesText")}>
        {(ids) => (
          <div className="grid gap-2">
            {!none && (
              <ul className="flex flex-wrap gap-2">
                {note.triggers.map((p) => (
                  <li key={p} className="flex max-w-full items-center rounded-[11px] bg-raise pl-3 text-sm ring-[1.5px] ring-inset ring-line">
                    <span className="truncate">{p}</span>
                    <button type="button" aria-label={t("notes.phrasesRemove", { phrase: p })} title={t("notes.phrasesRemove", { phrase: p })} onClick={() => set(note.triggers.filter((o) => o !== p))} className="grid size-10 flex-none place-items-center rounded-[11px] text-ink3 hover:bg-soft hover:text-ink">
                      <X size={16} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <input
              {...ids}
              type="text"
              autoComplete="off"
              enterKeyHint="done"
              maxLength={200}
              placeholder={t("notes.phrasesAdd")}
              value={typed}
              onChange={(e) => (/[,、，]$/.test(e.target.value) ? add(e.target.value) : setTyped(e.target.value))}
              onKeyDown={(e) => {
                if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
                e.preventDefault();
                add(typed);
              }}
              // Whoever goes on elsewhere meant it.
              onBlur={() => add(typed)}
              className={`${fieldLook} h-11`}
            />
          </div>
        )}
      </Labelled>
      <Switch label={t("notes.phrasesPersona")} hint={none ? t("notes.phrasesFirst") : t("notes.phrasesPersonaText")} disabled={none} on={note.triggeredByPersona} change={(triggeredByPersona) => changeNote(note.id, { triggeredByPersona })} />
    </div>
  );
}
