// SPDX-License-Identifier: AGPL-3.0-or-later
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { freeTitle, type Note, type NoteVault, pathOf, titleFor, titleOf } from "../notes/note";
import { addNote, useNotes } from "../state/notes";
import { useShownVaults } from "../state/privacy";
import { Button } from "../ui/controls";
import { firstWords } from "./bookmark";
import { type Message, plainText } from "./chat";

/** Puts what a message says into a vault, as a note of its own. */
export function ToNote({ message }: { message: Message }) {
  const { t } = useTranslation();
  const vaults = useShownVaults();
  const [made, setMade] = useState<{ note: Note; vault: NoteVault }>();
  const [failed, setFailed] = useState(false);
  const save = async (vault: NoteVault) => {
    const others = useNotes.getState().notes.filter((n) => n.vault === vault.id);
    const title = freeTitle("", titleFor(firstWords(message)) || t("notes.untitled"), others);
    try {
      setMade({ note: await addNote(vault.id, pathOf("", title), plainText(message)), vault });
    } catch {
      setFailed(true);
    }
  };
  if (made)
    return (
      <p role="status" className="text-sm text-ink2">
        <Link to={`/vaults/${made.vault.id}/${made.note.id}`} className="underline underline-offset-4 hover:text-ink">
          {t("talk.toNoteDone", { vault: made.vault.name, title: titleOf(made.note) })}
        </Link>
      </p>
    );
  if (vaults.length === 0)
    return (
      <p className="text-sm text-ink2">
        {t("vaults.emptyTitle")}.{" "}
        <Link to="/vaults" className="underline underline-offset-4 hover:text-ink">
          {t("vaults.toVaults")}
        </Link>
      </p>
    );
  return (
    <div role="group" aria-label={t("talk.toNoteWhere")} className="grid gap-2">
      <p className="text-sm text-ink2">{failed ? t("talk.toNoteFailed") : t("talk.toNoteWhere")}</p>
      <div className="flex flex-wrap gap-2">
        {vaults.map((v) => (
          <Button key={v.id} onClick={() => void save(v)}>
            {v.name}
          </Button>
        ))}
      </div>
    </div>
  );
}
