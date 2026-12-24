// SPDX-License-Identifier: AGPL-3.0-or-later
import { FileText, Library } from "lucide-react";
import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";
import { titleOfChat } from "../chats/ChatsPage";
import { formatLocale } from "../i18n/i18n";
import { titleOf } from "../notes/note";
import { Face } from "../personas/Face";
import { deleteChat, restoreChat } from "../state/chats";
import { deletePersona, deleteVault, restorePersona } from "../state/data";
import { deleteNote, restoreNote, restoreVault } from "../state/notes";
import { useHidePrivate, useShownPersonas, useShownVaults } from "../state/privacy";
import { goesAt, useTrash } from "../state/trash";
import { Question } from "../ui/Confirmed";
import { Button } from "../ui/controls";

interface Item {
  id: string;
  deletedAt: number;
  picture: ReactNode;
  name: string;
  what?: string;
  restore: () => void;
  remove: () => void;
}

/** What can be brought back, the last deleted first. A chat or note of something that is in the trash itself comes and goes with that. */
function useItems(): Item[] {
  const { t } = useTranslation();
  const trash = useTrash();
  const hide = useHidePrivate();
  const personas = new Map(useShownPersonas().map((p) => [p.id, p]));
  const vaults = new Map(useShownVaults().map((v) => [v.id, v]));
  const glyph = (Icon: typeof Library) => (
    <span className="grid size-10 flex-none place-items-center rounded-[11px] bg-soft text-ink2">
      <Icon size={20} strokeWidth={1.75} />
    </span>
  );
  const unnamed = t("gallery.unnamed");
  const shown = <T extends { adult: boolean }>(all: readonly T[]) => all.filter((x) => !(hide && x.adult));
  return [
    ...shown(trash.personas).map((p) => ({ id: p.id, at: p.deletedAt, picture: <Face persona={p} size={40} />, name: p.name || unnamed, what: t("trash.withChats"), restore: () => void restorePersona(p.id), remove: () => void deletePersona(p) })),
    ...shown(trash.vaults).map((v) => ({ id: v.id, at: v.deletedAt, picture: glyph(Library), name: v.name, what: t("trash.withNotes"), restore: () => void restoreVault(v.id), remove: () => void deleteVault(v.id) })),
    ...trash.chats.flatMap((c) => {
      const persona = personas.get(c.persona);
      return persona ? [{ id: c.id, at: c.deletedAt, picture: <Face persona={persona} size={40} />, name: titleOfChat(c, persona, unnamed), what: t("trash.chat", { name: persona.name || unnamed }), restore: () => void restoreChat(c.id), remove: () => void deleteChat(c.id) }] : [];
    }),
    ...trash.notes.flatMap((n) => {
      const vault = vaults.get(n.vault);
      return vault ? [{ id: n.id, at: n.deletedAt, picture: glyph(FileText), name: titleOf(n), what: t("trash.note", { vault: vault.name }), restore: () => void restoreNote(n.id), remove: () => void deleteNote(n.id) }] : [];
    }),
  ]
    .map(({ at, ...item }) => ({ ...item, deletedAt: at ?? 0 }))
    .sort((a, b) => b.deletedAt - a.deletedAt);
}

function Row({ item }: { item: Item }) {
  const { t } = useTranslation();
  const [asked, setAsked] = useState(false);
  const until = new Intl.DateTimeFormat(formatLocale(), { dateStyle: "long" }).format(goesAt(item.deletedAt));
  return (
    <li className="grid gap-3 border-t border-line py-3.5 first:border-t-0">
      <div className="flex items-center gap-3">
        {item.picture}
        <span className="min-w-0 flex-1 leading-snug">
          <b className="block truncate font-semibold">{item.name}</b>
          <small className="block text-sm text-ink3">
            {item.what} · {t("trash.until", { date: until })}
          </small>
        </span>
      </div>
      {asked ? (
        <Question question={t("remove.question", { name: item.name })} why={t("remove.questionText")} confirm={t("trash.forGood")} cancel={() => setAsked(false)} run={item.remove} />
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button aria-label={t("trash.restoreOf", { name: item.name })} onClick={item.restore}>
            {t("trash.restore")}
          </Button>
          <Button look="danger" aria-label={t("trash.forGoodOf", { name: item.name })} onClick={() => setAsked(true)}>
            {t("trash.forGood")}
          </Button>
        </div>
      )}
    </li>
  );
}

export function Trash() {
  const { t } = useTranslation();
  const items = useItems();
  return (
    <>
      <p className="text-ink2">{t("trash.text")}</p>
      {items.length === 0 ? (
        <p role="status" className="py-6 text-center text-ink3">
          {t("trash.empty")}
        </p>
      ) : (
        <ul>
          {items.map((item) => (
            <Row key={item.id} item={item} />
          ))}
        </ul>
      )}
    </>
  );
}
