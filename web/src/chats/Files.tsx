// SPDX-License-Identifier: AGPL-3.0-or-later
import { FileText, NotebookText, X } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { useNotes } from "../state/notes";
import type { Attached } from "./attached";

/** Why a note is here that nobody gave along, and the way to it. */
function Why({ trigger }: { trigger: NonNullable<Attached["trigger"]> }) {
  const { t } = useTranslation();
  const note = useNotes((d) => d.notes.find((n) => n.id === trigger.note));
  return (
    <p className="text-sm text-ink2">
      {t("talk.brought", { phrase: trigger.phrase })}
      {trigger.cut && ` ${t("talk.broughtCut")}`}
      {note && (
        <>
          {" "}
          <Link to={`/vaults/${note.vault}/${note.id}`} className="underline underline-offset-4 hover:text-ink">
            {t("talk.openNote")}
          </Link>
        </>
      )}
    </p>
  );
}

/** What was given along, by name; a tap unfolds it below. */
export function Files({ files, remove }: { files: readonly Attached[]; remove?: (at: number) => void }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState<number>();
  if (files.length === 0) return null;
  const shown = open === undefined ? undefined : files[open];
  return (
    <div className="grid w-full min-w-0 grid-cols-1 gap-2">
      <ul className={`flex flex-wrap gap-2 ${remove ? "" : "justify-end"}`}>
        {files.map((f, n) => (
          <li key={n} className="flex max-w-full items-center rounded-[11px] bg-raise ring-[1.5px] ring-inset ring-line">
            <button type="button" aria-expanded={open === n} onClick={() => setOpen(open === n ? undefined : n)} className={`flex min-h-10 min-w-0 items-center gap-2 rounded-[11px] pl-3 text-sm hover:bg-soft ${remove ? "pr-1.5" : "pr-3"}`}>
              {f.trigger ? <NotebookText size={16} className="flex-none text-spot" /> : <FileText size={16} className="flex-none text-ink3" />}
              <span className="truncate">{f.name}</span>
            </button>
            {remove && (
              <button
                type="button"
                aria-label={t("talk.detach", { name: f.name })}
                title={t("talk.detach", { name: f.name })}
                onClick={() => {
                  setOpen(undefined);
                  remove(n);
                }}
                className="grid size-10 flex-none place-items-center rounded-[11px] text-ink3 hover:bg-soft hover:text-ink"
              >
                <X size={16} />
              </button>
            )}
          </li>
        ))}
      </ul>
      {shown?.trigger && <Why trigger={shown.trigger} />}
      {shown && <pre className="max-h-[40dvh] overflow-auto rounded-xl bg-side p-3.5 font-mono text-[0.8125rem] leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">{shown.text}</pre>}
    </div>
  );
}
