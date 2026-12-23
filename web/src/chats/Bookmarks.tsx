// SPDX-License-Identifier: AGPL-3.0-or-later
import { BookmarkX, Pencil } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { nameBookmark, toggleBookmark } from "../state/bookmarks";
import { fieldLook, IconButton } from "../ui/controls";
import { type Bookmark, nameOf } from "./bookmark";
import type { Message } from "./chat";

/** A bookmark: a tap goes there, and it can be named or taken away. */
export function BookmarkRow({ bookmark, message, below, go }: { bookmark: Bookmark; message: Message; below: string; go: () => void }) {
  const { t } = useTranslation();
  const [typed, setTyped] = useState<string>();
  const name = nameOf(bookmark, message);
  const keep = () => {
    if (typed !== undefined && typed.trim() !== bookmark.name) void nameBookmark(bookmark.id, typed);
    setTyped(undefined);
  };
  if (typed !== undefined)
    return (
      <li className="py-1">
        <input
          type="text"
          autoFocus
          autoComplete="off"
          maxLength={200}
          aria-label={t("talk.bookmarkName")}
          placeholder={nameOf(undefined, message)}
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          onBlur={keep}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "Enter") keep();
            else if (e.key === "Escape") setTyped(undefined);
          }}
          className={`${fieldLook} h-11`}
        />
      </li>
    );
  return (
    <li className="flex items-center">
      <button type="button" onClick={go} className="-ml-2.5 min-h-12 min-w-0 flex-1 rounded-xl px-2.5 py-1.5 text-left leading-snug hover:bg-soft">
        <span className="block truncate font-medium">{name}</span>
        <small className="block truncate text-sm text-ink3">{below}</small>
      </button>
      <IconButton label={t("talk.rename", { name })} onClick={() => setTyped(bookmark.name)}>
        <Pencil size={17} strokeWidth={1.75} />
      </IconButton>
      <IconButton label={t("talk.unbookmarkOf", { name })} className="-mr-2.5" onClick={() => void toggleBookmark(message)}>
        <BookmarkX size={18} strokeWidth={1.75} />
      </IconButton>
    </li>
  );
}
