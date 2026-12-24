// SPDX-License-Identifier: AGPL-3.0-or-later
import { FilePenLine, FileText, Search } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { titleOf } from "../notes/note";
import { beforeStep } from "../notes/tools";
import { changeNote, trashNote, useNotes } from "../state/notes";
import type { Step } from "./step";

const kinds = { list_notes: "list", search_notes: "search", read_note: "read", create_note: "create", append_to_note: "append", change_note: "change" } as const;

function StepRow({ step }: { step: Step }) {
  const { t } = useTranslation();
  const kind = kinds[step.tool as keyof typeof kinds] ?? "other";
  const note = useNotes((d) => (step.note === null ? undefined : d.notes.find((n) => n.id === step.note && d.vaults.some((v) => v.id === n.vault))));
  const what = note ? titleOf(note) : kind === "search" ? step.input.words : kind === "list" ? [step.input.vault, step.input.folder].filter(Boolean).join("/") : (step.input.path ?? step.tool);
  const label = t(`talk.steps.${kind}`, { what: what ?? "" });
  const writes = kind === "create" || kind === "append" || kind === "change";
  const before = note && writes ? beforeStep(step, note.text) : undefined;
  const Icon = writes ? FilePenLine : kind === "read" ? FileText : Search;
  const undo = () => {
    if (!note || before === undefined) return;
    if (before === null) void trashNote(note.id);
    else changeNote(note.id, { text: before });
  };
  return (
    <li className="flex min-h-9 items-center gap-2 text-sm text-ink2">
      <Icon size={16} className="flex-none text-spot" />
      {note ? (
        <Link to={`/vaults/${note.vault}/${note.id}`} className="min-w-0 truncate underline underline-offset-4 hover:text-ink">
          {label}
        </Link>
      ) : (
        <span className="min-w-0 truncate">{label}</span>
      )}
      {!step.ok && <span className="flex-none text-ink3">({t("talk.steps.failed")})</span>}
      {before !== undefined && (
        <button type="button" aria-label={t("talk.steps.undoOf", { what: label })} onClick={undo} className="min-h-9 flex-none rounded-lg px-2 font-semibold text-ink hover:bg-soft">
          {t("talk.steps.undo")}
        </button>
      )}
    </li>
  );
}

/** What a persona looked up or wrote on the way to its answer. */
export function Steps({ steps }: { steps: readonly Step[] }) {
  return (
    <ul className="py-1">
      {steps.map((s) => (
        <StepRow key={s.id} step={s} />
      ))}
    </ul>
  );
}
