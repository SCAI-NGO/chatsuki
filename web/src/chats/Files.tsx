// SPDX-License-Identifier: AGPL-3.0-or-later
import { FileText, X } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Attached } from "./attached";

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
              <FileText size={16} className="flex-none text-ink3" />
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
      {shown && <pre className="max-h-[40dvh] overflow-auto rounded-xl bg-side p-3.5 font-mono text-[0.8125rem] leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">{shown.text}</pre>}
    </div>
  );
}
