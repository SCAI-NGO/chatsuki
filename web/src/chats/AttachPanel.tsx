// SPDX-License-Identifier: AGPL-3.0-or-later
import { FileText, FileUp, ImagePlus } from "lucide-react";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { titleOf } from "../notes/note";
import { matches } from "../search/find";
import { useNotes } from "../state/notes";
import { useShownVaults } from "../state/privacy";
import { Button, fieldLook } from "../ui/controls";

const most = 6;

/** Where something to give along comes from: this device, or one's own notes. */
export function AttachPanel({ add }: { add: (files: File[]) => void }) {
  const { t } = useTranslation();
  const [typed, setTyped] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const picture = useRef<HTMLInputElement>(null);
  const vaults = new Map(useShownVaults().map((v) => [v.id, v.name]));
  const notes = useNotes((d) => d.notes).filter((n) => vaults.has(n.vault) && n.text.trim());
  const found = notes
    .filter((n) => matches(`${n.path} ${vaults.get(n.vault)}`, typed))
    .sort((a, b) => b.writtenAt - a.writtenAt)
    .slice(0, most);
  return (
    <div className="grid grid-cols-1 gap-4 rounded-2xl bg-side p-4">
      <div className="grid justify-items-start gap-1.5">
        {/* A phone offers its camera here. */}
        <input
          ref={picture}
          type="file"
          accept="image/*"
          multiple
          hidden
          data-testid="attach-picture"
          onChange={(e) => {
            add([...(e.target.files ?? [])]);
            e.target.value = "";
          }}
        />
        <Button onClick={() => picture.current!.click()}>
          <ImagePlus size={18} />
          {t("talk.attachPicture")}
        </Button>
        <p className="text-sm text-ink3">{t("talk.attachPictureText")}</p>
      </div>
      <div className="grid justify-items-start gap-1.5">
        <input
          ref={input}
          type="file"
          multiple
          hidden
          data-testid="attach"
          onChange={(e) => {
            add([...(e.target.files ?? [])]);
            e.target.value = "";
          }}
        />
        <Button onClick={() => input.current!.click()}>
          <FileUp size={18} />
          {t("talk.attachFile")}
        </Button>
        <p className="text-sm text-ink3">{t("talk.attachText")}</p>
      </div>
      {notes.length > 0 && (
        <div className="grid grid-cols-1 gap-1">
          <h3 className="text-sm font-semibold text-ink3">{t("talk.attachNote")}</h3>
          {notes.length > most && <input type="text" autoComplete="off" aria-label={t("talk.attachFind")} placeholder={t("talk.attachFind")} value={typed} onChange={(e) => setTyped(e.target.value)} className={`${fieldLook} my-1 h-11`} />}
          {found.map((n) => (
            <button key={n.id} type="button" onClick={() => add([new File([n.text], n.path.slice(n.path.lastIndexOf("/") + 1))])} className="-mx-2 flex min-h-11 items-center gap-2.5 rounded-xl px-2 text-left hover:bg-soft">
              <FileText size={18} strokeWidth={1.75} className="flex-none text-ink3" />
              <span className="min-w-0 flex-1 truncate">{titleOf(n)}</span>
              <small className="max-w-[40%] flex-none truncate text-sm text-ink3">{vaults.get(n.vault)}</small>
            </button>
          ))}
          {found.length === 0 && <p className="text-sm text-ink3">{t("talk.attachNone")}</p>}
        </div>
      )}
    </div>
  );
}
