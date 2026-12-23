// SPDX-License-Identifier: AGPL-3.0-or-later
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { Face } from "../personas/Face";
import { useBookmarks } from "../state/bookmarks";
import { loadAllMessages, useChats } from "../state/chats";
import { useShownChats } from "../state/privacy";
import { Empty, Page } from "../ui/Page";
import { BookmarkRow } from "./Bookmarks";
import { titleOfChat } from "./ChatsPage";
import { shortTime } from "./time";

/** The bookmarks of every chat, the chat last used first. */
export function BookmarksPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const all = useBookmarks();
  const messages = useChats((d) => d.messages);
  const chats = useShownChats();
  useEffect(() => void loadAllMessages().catch(() => {}), []);
  const groups = chats.flatMap(({ chat, persona }) => {
    const marked = [...all.values()]
      .filter((b) => b.chat === chat.id)
      .flatMap((bookmark) => {
        const message = messages.get(bookmark.id);
        return message ? [{ bookmark, message }] : [];
      })
      .sort((a, b) => a.message.createdAt - b.message.createdAt);
    return marked.length > 0 ? [{ chat, persona, marked }] : [];
  });
  return (
    <Page title={t("talk.bookmarks")} back="/chats">
      {groups.length === 0 ? (
        <Empty title={t("talk.bookmarksEmpty")} text={t("talk.bookmarksEmptyText")} />
      ) : (
        <div className="mx-auto grid max-w-[720px] grid-cols-1 gap-6 px-4 py-5 md:px-6">
          {groups.map(({ chat, persona, marked }) => (
            <section key={chat.id}>
              <h2 className="flex items-center gap-2.5 pb-1 font-display font-bold">
                <Face persona={persona} size={28} />
                <span className="truncate">{titleOfChat(chat, persona, t("gallery.unnamed"))}</span>
              </h2>
              <ul>
                {marked.map(({ bookmark, message }) => (
                  <BookmarkRow key={bookmark.id} bookmark={bookmark} message={message} below={`${message.by === "user" ? t("talk.you") : persona.name || t("gallery.unnamed")} · ${shortTime(message.createdAt)}`} go={() => navigate(`/chats/${chat.id}`, { state: { message: message.id } })} />
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </Page>
  );
}
