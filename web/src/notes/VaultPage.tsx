// SPDX-License-Identifier: AGPL-3.0-or-later
import { ChevronDown, ChevronRight, FileText, Plus, Settings2 } from "lucide-react";
import { memo, useCallback, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, Navigate, NavLink, useLocation, useNavigate, useParams } from "react-router-dom";
import { addNote, useNotes } from "../state/notes";
import { useShownVaults } from "../state/privacy";
import { Button, IconButton } from "../ui/controls";
import { useTitle } from "../ui/hooks";
import { BackLink } from "../ui/Page";
import { type Folder, foldersOf } from "./eidolon";
import { freeTitle, type Note, type NoteVault, pathOf, titleOf } from "./note";
import { NoteView } from "./NoteView";
import { VaultSettings } from "./VaultSettings";

/** The notes, the same array until one comes, goes or moves: with thousands of them, a letter typed must not draw the list anew. */
function usePlaces(notes: Note[]): Note[] {
  const kept = useRef(notes);
  const before = kept.current;
  if (before.length !== notes.length || notes.some((n, i) => n.id !== before[i]!.id || n.path !== before[i]!.path)) kept.current = notes;
  return kept.current;
}

const Tree = memo(function Tree({ folder, closed, toggle, add }: { folder: Folder; closed: ReadonlySet<string>; toggle: (path: string) => void; add: (folder: string) => void }) {
  const { t } = useTranslation();
  return (
    <ul>
      {folder.folders.map((f) => (
        <li key={f.path}>
          <div className="flex items-center rounded-[10px] hover:bg-soft">
            <button type="button" aria-expanded={!closed.has(f.path)} onClick={() => toggle(f.path)} className="flex min-h-10 min-w-0 flex-1 items-center gap-2 px-2 text-left text-[0.9375rem] font-semibold text-ink2">
              {closed.has(f.path) ? <ChevronRight size={16} className="flex-none" /> : <ChevronDown size={16} className="flex-none" />}
              <span className="truncate">{f.name}</span>
            </button>
            <button type="button" aria-label={t("notes.newIn", { folder: f.name })} title={t("notes.newIn", { folder: f.name })} onClick={() => add(f.path)} className="grid size-10 flex-none place-items-center text-ink3 hover:text-ink">
              <Plus size={16} />
            </button>
          </div>
          {!closed.has(f.path) && (
            <div className="ml-3.5 border-l border-line pl-1.5">
              <Tree folder={f} closed={closed} toggle={toggle} add={add} />
            </div>
          )}
        </li>
      ))}
      {folder.notes.map((n) => (
        <li key={n.id}>
          <NavLink to={`/vaults/${n.vault}/${n.id}`} className={({ isActive }) => `flex min-h-10 items-center gap-2 rounded-[10px] px-2 text-[0.9375rem] hover:bg-soft ${isActive ? "bg-soft font-semibold" : ""}`}>
            <FileText size={16} strokeWidth={1.75} className="flex-none text-ink3" />
            <span className="truncate">{titleOf(n)}</span>
          </NavLink>
        </li>
      ))}
    </ul>
  );
});

function Shown({ vault, note, notes }: { vault: NoteVault; note: Note | undefined; notes: Note[] }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  // Never a name: browsers write titles into their history, readable for everybody who has the disk.
  useTitle(t("nav.vaults"));
  const [settings, setSettings] = useState((useLocation().state as { settings?: boolean } | null)?.settings === true);
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const places = usePlaces(notes);
  const root = useMemo(() => foldersOf(places), [places]);
  const others = useMemo(() => places.filter((n) => n.id !== note?.id), [places, note?.id]);
  const add = useCallback(
    (folder: string) => void addNote(vault.id, pathOf(folder, freeTitle(folder, t("notes.untitled"), places))).then((n) => navigate(`/vaults/${vault.id}/${n.id}`, { state: { fresh: true } })),
    [vault.id, places, t, navigate],
  );
  const toggle = useCallback(
    (path: string) =>
      setClosed((before) => {
        const next = new Set(before);
        if (!next.delete(path)) next.add(path);
        return next;
      }),
    [],
  );
  // Side by side where there is room; else the note alone, or the list with the vault's settings unfolding above it.
  return (
    <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
      <aside aria-label={vault.name} className={`min-h-0 flex-col lg:flex lg:w-68 lg:flex-none lg:border-r lg:border-line ${note ? "hidden" : `flex ${settings ? "flex-none" : "flex-1"}`}`}>
        <header className="flex min-h-15 flex-none items-center gap-1 border-b border-line py-2 pr-2 pl-1 md:pl-4">
          <BackLink to="/vaults" />
          {note ? (
            <Link to={`/vaults/${vault.id}`} className="min-w-0 flex-1 truncate font-display text-lg font-bold hover:text-spot">
              {vault.name}
            </Link>
          ) : (
            <h1 className="min-w-0 flex-1 truncate font-display text-lg font-bold">{vault.name}</h1>
          )}
          {!note && (
            <IconButton label={t("vaults.settings")} aria-expanded={settings} onClick={() => setSettings(!settings)} className="lg:hidden">
              <Settings2 size={19} strokeWidth={1.75} />
            </IconButton>
          )}
          <IconButton label={t("notes.new")} onClick={() => add("")}>
            <Plus size={20} />
          </IconButton>
        </header>
        <nav aria-label={t("notes.all")} className={`min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 py-2 ${settings && !note ? "hidden lg:block" : ""}`}>
          {notes.length === 0 ? (
            <div className="grid justify-items-center gap-3 px-3 py-10 text-center text-ink2">
              <p>{t("notes.none")}</p>
              <Button onClick={() => add("")}>
                <Plus size={18} />
                {t("notes.new")}
              </Button>
            </div>
          ) : (
            <Tree folder={root} closed={closed} toggle={toggle} add={add} />
          )}
        </nav>
      </aside>
      {note ? (
        <NoteView key={note.id} note={note} others={others} />
      ) : (
        <div className={`min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain lg:block ${settings ? "" : "hidden"}`}>
          <VaultSettings vault={vault} />
        </div>
      )}
    </div>
  );
}

/** A vault: its notes, and the one that is open, or its settings. */
export function VaultPage() {
  const { vault: id, note: noteId } = useParams();
  const vault = useShownVaults().find((v) => v.id === id);
  const all = useNotes((d) => d.notes);
  const notes = useMemo(() => all.filter((n) => n.vault === id), [all, id]);
  // Deleted, hidden or never there.
  if (!vault) return <Navigate to="/vaults" replace />;
  const note = notes.find((n) => n.id === noteId);
  if (noteId && !note) return <Navigate to={`/vaults/${vault.id}`} replace />;
  return <Shown key={vault.id} vault={vault} note={note} notes={notes} />;
}
