// SPDX-License-Identifier: AGPL-3.0-or-later
import { Library, MessagesSquare, PanelLeft, Plus, SquarePen, Search, SlidersHorizontal, UsersRound } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import { Face } from "../personas/Face";
import { Palette } from "../search/Palette";
import { isConnected, needsAttention, useConnection } from "../state/connection";
import { titleOfChat } from "../chats/ChatsPage";
import { useShownChats, useShownPersonas } from "../state/privacy";
import { IconButton } from "./controls";
import { Logo } from "./Logo";
import { NewVersion } from "./NewVersion";
import { Attention } from "./Page";
import { isMac, withMod } from "./shortcut";

const places = [
  { to: "/chats", name: "chats", Icon: MessagesSquare },
  { to: "/personas", name: "personas", Icon: UsersRound },
  { to: "/vaults", name: "vaults", Icon: Library },
  { to: "/search", name: "search", Icon: Search },
] as const;
/** Chats in the sidebar; all of them are on their page. */
const recent = 8;
const settings = { to: "/settings", name: "settings", Icon: SlidersHorizontal } as const;

const row = (open: boolean) => `flex flex-none items-center gap-3 rounded-[10px] text-[0.9375rem] ${open ? "min-h-10 px-2.5" : "min-h-11 justify-center"}`;
const link = (open: boolean) => ({ isActive }: { isActive: boolean }) => `${row(open)} hover:bg-line ${isActive ? "bg-line font-semibold" : "font-medium"}`;

function Sidebar({ search }: { search: () => void }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(() => window.innerWidth >= 1024);
  const personas = useShownPersonas();
  const connected = useConnection(isConnected);
  const attention = useConnection(needsAttention);
  const chats = useShownChats();
  const main = personas.length > 0 ? { to: "/chats/new", label: t("talk.new"), Icon: SquarePen } : { to: "/personas/new", label: t("nav.newPersona"), Icon: Plus };
  const head = (text: string) => open && <h2 className="px-2.5 pt-2 pb-1 text-[0.8125rem] font-semibold text-ink3">{text}</h2>;
  const place = ({ to, name, Icon }: (typeof places)[number] | typeof settings) => (
    <NavLink key={to} to={to} title={open ? undefined : t(`nav.${name}`)} className={(at) => `relative ${link(open)(at)}`}>
      <Icon size={20} strokeWidth={1.75} className="flex-none" />
      <span className={open ? "flex-1 truncate" : "sr-only"}>{t(`nav.${name}`)}</span>
      {name === "settings" && attention && <Attention className={open ? "" : "absolute top-1.5 right-1.5"} />}
      {open && name === "settings" && !connected && <small className="text-[0.8125rem] font-normal text-ink3">{t("nav.thisDevice")}</small>}
    </NavLink>
  );
  return (
    <nav aria-label={t("common.main")} className={`hidden flex-none flex-col gap-0.5 border-r border-line bg-side pb-2.5 md:flex ${open ? "w-68 px-2.5" : "w-15 px-2"}`}>
      <div className={`flex items-center gap-2.5 ${open ? "h-15 pl-2" : "flex-col py-3"}`}>
        <Logo />
        {open && <b className="flex-1 font-display text-[1.1875rem] font-black">Chatsuki</b>}
        <IconButton label={open ? t("nav.hideSidebar") : t("nav.showSidebar")} aria-expanded={open} onClick={() => setOpen(!open)}>
          <PanelLeft size={18} strokeWidth={1.75} />
        </IconButton>
      </div>
      <Link to={main.to} title={open ? undefined : main.label} className={`${row(open)} mb-1 bg-ink font-semibold text-bg`}>
        <main.Icon size={20} className="flex-none" />
        <span className={open ? "truncate" : "sr-only"}>{main.label}</span>
      </Link>
      <button type="button" onClick={search} title={open ? undefined : t("nav.search")} className={`${row(open)} text-left font-medium hover:bg-line`}>
        <Search size={20} strokeWidth={1.75} className="flex-none" />
        <span className={open ? "flex-1 truncate" : "sr-only"}>{t("nav.search")}</span>
        {open && <kbd className="font-sans text-[0.8125rem] text-ink3">{isMac() ? "⌘P" : `${t("nav.ctrl")} P`}</kbd>}
      </button>
      {places.slice(0, 3).map(place)}
      <div className="mt-3 flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto border-t border-line pt-3">
        {chats.length > 0 && head(t("nav.chats"))}
        {chats.slice(0, recent).map(({ chat, persona }) => {
          const title = titleOfChat(chat, persona, t("gallery.unnamed"));
          return (
            <NavLink key={chat.id} to={`/chats/${chat.id}`} title={open ? undefined : title} className={link(open)}>
              <Face persona={persona} size={26} />
              <span className={open ? "truncate" : "sr-only"}>{title}</span>
            </NavLink>
          );
        })}
        {chats.length > 0 && head(t("nav.personas"))}
        {personas.map((p) => {
          const name = p.name || t("gallery.unnamed");
          return (
            <NavLink key={p.id} to={`/personas/${p.id}`} title={open ? undefined : name} className={link(open)}>
              <Face persona={p} size={26} />
              <span className={open ? "truncate" : "sr-only"}>{name}</span>
            </NavLink>
          );
        })}
      </div>
      {place(settings)}
    </nav>
  );
}

const TabBar = () => {
  const { t } = useTranslation();
  return (
    <nav aria-label={t("common.main")} className="flex flex-none border-t border-line bg-bg pb-[env(safe-area-inset-bottom)] md:hidden">
      {places.map(({ to, name, Icon }) => (
        <NavLink key={to} to={to} className={({ isActive }) => `grid h-15 min-w-0 flex-1 content-center justify-items-center gap-0.5 text-[0.8125rem] ${isActive ? "font-bold text-ink" : "text-ink3"}`}>
          <Icon size={22} strokeWidth={1.75} />
          <span className="max-w-full truncate px-1">{t(`nav.${name}`)}</span>
        </NavLink>
      ))}
    </nav>
  );
};

/** The frame around every page: a sidebar where there is room for one, else a bar at the bottom of the main places. */
export function Shell() {
  const [searching, setSearching] = useState(false);
  const { pathname } = useLocation();
  useEffect(() => {
    // Before the browser's Print sees it.
    const pressed = (e: KeyboardEvent) => {
      if (!withMod(e, "p")) return;
      e.preventDefault();
      setSearching((s) => !s);
    };
    document.addEventListener("keydown", pressed, true);
    return () => document.removeEventListener("keydown", pressed, true);
  }, []);
  return (
    <div className="flex h-dvh flex-col md:flex-row">
      <Sidebar search={() => setSearching(true)} />
      <main className="relative flex min-h-0 min-w-0 flex-1 flex-col">
        <NewVersion />
        <Outlet />
      </main>
      {places.some((p) => p.to === pathname) && <TabBar />}
      {searching && <Palette close={() => setSearching(false)} />}
    </div>
  );
}
