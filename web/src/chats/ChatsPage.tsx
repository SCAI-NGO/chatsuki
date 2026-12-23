// SPDX-License-Identifier: AGPL-3.0-or-later
import { Bookmark, ChevronRight, SquarePen } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link, Navigate } from "react-router-dom";
import { Face } from "../personas/Face";
import type { Persona } from "../personas/persona";
import { useShownChats, useShownPersonas } from "../state/privacy";
import { buttonLook } from "../ui/controls";
import { Empty, Page } from "../ui/Page";
import type { Chat } from "./chat";
import { shortTime } from "./time";

/** What a chat is called: with one that goes on there is only the persona to name. */
export const titleOfChat = (chat: Chat, persona: Persona, unnamed: string): string => (chat.named !== "user" && persona.chatMode === "ongoing" ? persona.name || unnamed : chat.title || persona.name || unnamed);

/** Where a chat with a persona goes on, or begins. */
export function chatWith(persona: Persona, chats: readonly { chat: Chat }[]): { to: string; ongoing: boolean } {
  const last = persona.chatMode === "ongoing" && chats.find(({ chat }) => chat.persona === persona.id);
  return last ? { to: `/chats/${last.chat.id}`, ongoing: true } : { to: `/chats/new/${persona.id}`, ongoing: false };
}

const row = "-mx-2.5 flex min-h-15 items-center gap-3.5 rounded-xl px-2.5 py-2 hover:bg-soft";

/** Every chat, the last used first. */
export function ChatsPage() {
  const { t } = useTranslation();
  const chats = useShownChats();
  const add = (
    <Link to="/chats/new" className={buttonLook("quiet")}>
      <SquarePen size={18} />
      {t("talk.new")}
    </Link>
  );
  const bookmarks = (
    <Link to="/chats/bookmarks" aria-label={t("talk.bookmarks")} title={t("talk.bookmarks")} className="grid size-11 flex-none place-items-center rounded-[11px] text-ink2 hover:bg-soft hover:text-ink">
      <Bookmark size={20} strokeWidth={1.75} />
    </Link>
  );
  if (chats.length === 0)
    return (
      <Page title={t("nav.chats")}>
        <Empty title={t("talk.emptyTitle")} text={t("talk.emptyText")}>
          {add}
        </Empty>
      </Page>
    );
  return (
    <Page title={t("nav.chats")} action={<>{bookmarks}{add}</>}>
      <ul className="mx-auto max-w-[720px] px-4 py-3 md:px-6">
        {chats.map(({ chat, persona }) => {
          const title = titleOfChat(chat, persona, t("gallery.unnamed"));
          return (
            <li key={chat.id}>
              <Link to={`/chats/${chat.id}`} className={row}>
                <Face persona={persona} size={44} />
                <span className="min-w-0 flex-1 leading-snug">
                  <b className="block truncate font-semibold">{title}</b>
                  <small className="block truncate text-sm text-ink3">{title === persona.name ? persona.tagline : persona.name}</small>
                </span>
                <time dateTime={new Date(chat.usedAt).toISOString()} className="flex-none text-[0.8125rem] text-ink3">
                  {shortTime(chat.usedAt)}
                </time>
              </Link>
            </li>
          );
        })}
      </ul>
    </Page>
  );
}

/** With whom? */
export function NewChatPage() {
  const { t } = useTranslation();
  const personas = useShownPersonas();
  const chats = useShownChats();
  if (personas.length === 1) return <Navigate to={chatWith(personas[0]!, chats).to} replace />;
  return (
    <Page title={t("talk.new")} back="/chats">
      {personas.length === 0 ? (
        <Empty title={t("gallery.emptyTitle")} text={t("gallery.emptyText")}>
          <Link to="/personas/new" className={buttonLook("quiet")}>
            {t("nav.newPersona")}
          </Link>
        </Empty>
      ) : (
        <ul className="mx-auto max-w-[720px] px-4 py-3 md:px-6">
          {personas.map((p) => {
            const { to, ongoing } = chatWith(p, chats);
            return (
              <li key={p.id}>
                <Link to={to} className={row}>
                  <Face persona={p} size={44} />
                  <span className="min-w-0 flex-1 leading-snug">
                    <b className="block truncate font-semibold">{p.name || t("gallery.unnamed")}</b>
                    <small className="block truncate text-sm text-ink3">{p.tagline}</small>
                  </span>
                  {ongoing && <small className="flex-none text-sm text-ink3">{t("talk.goOn")}</small>}
                  <ChevronRight size={18} className="flex-none text-ink3" />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </Page>
  );
}
