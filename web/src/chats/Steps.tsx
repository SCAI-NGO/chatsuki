// SPDX-License-Identifier: AGPL-3.0-or-later
import { Brain, Calculator, ChevronDown, FilePenLine, FileText, Globe, GraduationCap, Search, Wrench } from "lucide-react";
import { lazy, Suspense, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { titleOf } from "../notes/note";
import { beforeStep } from "../notes/tools";
import { changeNote, trashNote, useNotes } from "../state/notes";
import type { Step } from "./step";

const Prose = lazy(() => import("../ui/Prose"));

const kinds = { list_notes: "list", search_notes: "search", read_note: "read", create_note: "create", append_to_note: "append", change_note: "change", calculate_js: "calculate", search_web: "web", open_page: "page", ask_expert: "expert", write_memory_entry: "remember" } as const;

const passage = "max-h-72 overflow-auto font-mono text-[0.8125rem] leading-normal whitespace-pre-wrap [overflow-wrap:anywhere]";
const hostOf = (address?: string) => address?.replace(/^https?:\/\/(www\.)?/i, "").replace(/[/?#].*$/, "");
/** A step that left no note to look at: what was asked and what came back, unfolded below it. */
function OpenStep({ step, label, icon: Icon }: { step: Step; label: string; icon: typeof Search }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <li className="text-sm text-ink2">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-h-9 max-w-full items-center gap-2 hover:text-ink">
        <Icon size={16} className="flex-none text-spot" />
        <span className="min-w-0 truncate">{label}</span>
        {!step.ok && <span className="flex-none text-ink3">({t("talk.steps.failed")})</span>}
        <ChevronDown size={16} className={open ? "flex-none" : "flex-none -rotate-90"} />
      </button>
      {open && (
        <div className="mb-2 grid grid-cols-1 gap-2 border-l-[2.5px] border-line pl-3.5">
          {step.tool === "open_page" && step.ok ? (
            <a href={/^https?:/i.test(step.input.address!) ? step.input.address : `https://${step.input.address}`} target="_blank" rel="noopener noreferrer nofollow" className="underline underline-offset-4 [overflow-wrap:anywhere] hover:text-ink">
              {step.input.address}
            </a>
          ) : (
            <pre className={passage}>{Object.values(step.input).join("\n")}</pre>
          )}
          {step.looked?.map(({ tool, what, ok }, n) => (
            <p key={n} className="[overflow-wrap:anywhere]">
              {t(tool === "open_page" ? "talk.steps.page" : "talk.steps.web", { what: tool === "open_page" ? (hostOf(what) ?? "") : what })}
              {!ok && ` (${t("talk.steps.failed")})`}
            </p>
          ))}
          <b className="text-[0.8125rem] font-semibold">{t("talk.steps.result")}</b>
          {step.tool === "ask_expert" && step.ok ? (
            <div className="markdown max-h-[60dvh] overflow-auto">
              <Suspense fallback={<p className="whitespace-pre-wrap">{step.result}</p>}>
                <Prose text={step.result} />
              </Suspense>
            </div>
          ) : (
            <pre className={passage}>{step.result}</pre>
          )}
        </div>
      )}
    </li>
  );
}

function StepRow({ step }: { step: Step }) {
  const { t } = useTranslation();
  const kind = step.by !== undefined && step.tool !== "ask_expert" ? "used" : (kinds[step.tool as keyof typeof kinds] ?? "other");
  const note = useNotes((d) => (step.note === null ? undefined : d.notes.find((n) => n.id === step.note && d.vaults.some((v) => v.id === n.vault))));
  const what = kind === "used" || kind === "expert" ? step.by : note ? titleOf(note) : kind === "search" ? step.input.words : kind === "web" ? step.input.query : kind === "page" ? hostOf(step.input.address) : kind === "list" ? [step.input.vault, step.input.folder].filter(Boolean).join("/") : (step.input.path ?? step.tool);
  const label = t(`talk.steps.${kind}`, { what: what ?? "" });
  const writes = kind === "create" || kind === "append" || kind === "change";
  const before = note && writes ? beforeStep(step, note.text) : undefined;
  const Icon = writes ? FilePenLine : kind === "read" ? FileText : Search;
  if (kind === "calculate") return <OpenStep step={step} label={label} icon={Calculator} />;
  if (kind === "remember") return <OpenStep step={step} label={label} icon={Brain} />;
  if (kind === "expert") return <OpenStep step={step} label={label.trim()} icon={GraduationCap} />;
  if (kind === "used") return <OpenStep step={step} label={label} icon={Wrench} />;
  if (kind === "web" || kind === "page") return <OpenStep step={step} label={label} icon={Globe} />;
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
