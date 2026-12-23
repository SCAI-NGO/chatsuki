// SPDX-License-Identifier: AGPL-3.0-or-later
import { BookOpen, Ellipsis, PenLine } from "lucide-react";
import { lazy, Suspense, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate } from "react-router-dom";
import { formatLocale } from "../i18n/i18n";
import { SaveState } from "../personas/PersonaPage";
import { changeNote, deleteNote } from "../state/notes";
import { Confirmed } from "../ui/Confirmed";
import { fieldLook, IconButton, Labelled } from "../ui/controls";
import { BackLink } from "../ui/Page";
import { withMod } from "../ui/shortcut";
import { Phrases } from "./Phrases";
import { folderOf, forbiddenSigns, type Note, pathOf, placeProblem, tidyFolder, titleOf } from "./note";

// The editor and the Markdown reader are the largest parts of the app; only who opens a note waits for them.
const NoteEditor = lazy(() => import("./NoteEditor"));
const NoteText = lazy(() => import("./NoteText"));

/** One note, to read or to write. `others`: the notes beside it in the vault. */
export function NoteView({ note, others }: { note: Note; others: readonly Note[] }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const fresh = (useLocation().state as { fresh?: boolean } | null)?.fresh === true;
  const [writing, setWriting] = useState(note.text === "");
  const [more, setMore] = useState(false);
  // What is typed stays, also where a note can't be called or lie so.
  const [title, setTitle] = useState(() => titleOf(note));
  const [folder, setFolder] = useState(() => folderOf(note));
  const problem = placeProblem(tidyFolder(folder), title, others);
  const move = (folder: string, title: string) => {
    setFolder(folder);
    setTitle(title);
    if (!placeProblem(tidyFolder(folder), title, others)) changeNote(note.id, { path: pathOf(tidyFolder(folder), title) });
  };
  const folders = [...new Set(others.map(folderOf).filter(Boolean))].sort();

  useEffect(() => {
    const pressed = (e: KeyboardEvent) => {
      if (!withMod(e, "e")) return;
      e.preventDefault();
      setWriting((w) => !w);
    };
    document.addEventListener("keydown", pressed, true);
    return () => document.removeEventListener("keydown", pressed, true);
  }, []);

  const said = (p: NonNullable<typeof problem>) => t(`notes.problems.${p}`, { signs: forbiddenSigns });
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <header className="flex min-h-15 flex-none items-center gap-1 border-b border-line py-2 pr-2 pl-1 lg:pl-5">
        <BackLink to={`/vaults/${note.vault}`} className="md:grid! lg:hidden!" />
        {writing ? (
          <>
            <h1 className="sr-only">{titleOf(note)}</h1>
            <input
              type="text"
              aria-label={t("notes.title")}
              aria-invalid={problem !== undefined && problem !== "folder"}
              autoComplete="off"
              autoFocus={fresh}
              onFocus={(e) => fresh && titleOf(note) === title && e.target.select()}
              maxLength={150}
              value={title}
              onChange={(e) => move(folder, e.target.value)}
              className="min-w-0 flex-1 rounded-lg bg-transparent px-1 font-display text-xl font-bold hover:bg-soft"
            />
          </>
        ) : (
          <h1 className="min-w-0 flex-1 truncate px-1 font-display text-xl font-bold">{titleOf(note)}</h1>
        )}
        <SaveState />
        <IconButton label={writing ? t("notes.read") : t("notes.write")} onClick={() => setWriting(!writing)}>
          {writing ? <BookOpen size={19} strokeWidth={1.75} /> : <PenLine size={19} strokeWidth={1.75} />}
        </IconButton>
        <IconButton label={t("notes.more")} aria-expanded={more} onClick={() => setMore(!more)}>
          <Ellipsis size={20} strokeWidth={1.75} />
        </IconButton>
      </header>
      {problem && !(more && problem === "folder") && (
        <p role="alert" className="flex-none border-b border-line px-4 py-2 text-sm text-danger lg:px-6">
          {said(problem)}
        </p>
      )}
      {more && (
        <div className="grid max-h-[65%] flex-none gap-4 overflow-y-auto overscroll-contain border-b border-line bg-side px-4 py-4 lg:px-6">
          <Labelled label={t("notes.folder")} hint={t("notes.folderText")} error={problem === "folder" ? said(problem) : undefined}>
            {(ids) => (
              <>
                <input {...ids} type="text" list={`${ids.id}-all`} autoComplete="off" value={folder} onChange={(e) => move(e.target.value, title)} className={`${fieldLook} h-11`} />
                <datalist id={`${ids.id}-all`}>
                  {folders.map((f) => (
                    <option key={f} value={f} />
                  ))}
                </datalist>
              </>
            )}
          </Labelled>
          <Phrases note={note} />
          <p className="text-sm text-ink3">{t("notes.changed", { date: new Intl.DateTimeFormat(formatLocale(), { dateStyle: "medium", timeStyle: "short" }).format(note.writtenAt) })}</p>
          <Confirmed
            action={t("notes.remove")}
            question={t("remove.question", { name: titleOf(note) })}
            why={t("remove.questionText")}
            run={() => void deleteNote(note.id).then(() => navigate(`/vaults/${note.vault}`, { replace: true }))}
          />
        </div>
      )}
      <Suspense fallback={null}>
        {writing ? (
          <NoteEditor text={note.text} change={(text) => changeNote(note.id, { text })} focus={!fresh} />
        ) : (
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
            <div className="mx-auto max-w-[45rem] px-4 pt-5 pb-16 md:px-6">
              <NoteText text={note.text} />
            </div>
          </div>
        )}
      </Suspense>
    </div>
  );
}
