// SPDX-License-Identifier: AGPL-3.0-or-later
import { Archive, AudioLines, ChevronRight, Cpu, Import as ImportIcon, Info, Lock, LockKeyhole, MonitorSmartphone, Palette, Search as SearchIcon, Trash2, UserRound, Wrench } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Navigate, NavLink, useParams } from "react-router-dom";
import { needsAttention, useConnection } from "../state/connection";
import { lockNow, useVault } from "../state/vault";
import { useWide } from "../ui/hooks";
import { Attention, Page } from "../ui/Page";
import { About } from "./About";
import { Appearance } from "./Appearance";
import { Backup } from "./Backup";
import { Devices } from "./Devices";
import { Import } from "./Import";
import { Models } from "./Models";
import { Privacy } from "./Privacy";
import { Search } from "./Search";
import { Tools } from "./Tools";
import { Trash } from "./Trash";
import { Voice } from "./Voice";
import { You } from "./You";

export const settingsSections = [
  { id: "you", Icon: UserRound, Section: You },
  { id: "models", Icon: Cpu, Section: Models },
  { id: "voice", Icon: AudioLines, Section: Voice },
  { id: "search", Icon: SearchIcon, Section: Search },
  { id: "tools", Icon: Wrench, Section: Tools },
  { id: "appearance", Icon: Palette, Section: Appearance },
  { id: "privacy", Icon: Lock, Section: Privacy },
  { id: "devices", Icon: MonitorSmartphone, Section: Devices },
  { id: "backup", Icon: Archive, Section: Backup },
  { id: "import", Icon: ImportIcon, Section: Import },
  { id: "trash", Icon: Trash2, Section: Trash },
  { id: "about", Icon: Info, Section: About },
] as const;

/** The list of settings and, beside it or (on a phone) in its place, the one that is open. */
export function SettingsPage() {
  const { t } = useTranslation();
  const wide = useWide();
  const { section } = useParams();
  const locked = useVault((v) => v.locked);
  const attention = useConnection(needsAttention);
  const open = settingsSections.find((s) => s.id === section);
  if (section && !open) return <Navigate to="/settings" replace />;
  if (wide && !open) return <Navigate to="/settings/you" replace />;
  const list = (
    <nav aria-label={t("settings.title")} className="grid content-start gap-0.5 p-2.5 md:w-68 md:flex-none">
      {settingsSections.map(({ id, Icon }) => (
        <NavLink key={id} to={`/settings/${id}`} replace={wide} className={({ isActive }) => `group flex min-h-15 items-center gap-3.5 rounded-xl px-2.5 hover:bg-soft ${isActive ? "bg-soft" : ""}`}>
          <span className="grid size-10 flex-none place-items-center rounded-[11px] bg-soft text-ink2 group-hover:bg-bg group-aria-[current]:bg-bg">
            <Icon size={20} strokeWidth={1.75} />
          </span>
          <span className="min-w-0 flex-1 leading-snug">
            <b className="block font-semibold">{t(`settings.${id}`)}</b>
            <small className="block text-sm text-ink3">{t(`settings.${id}Text`)}</small>
          </span>
          {id === "devices" && attention && <Attention />}
          <ChevronRight size={18} className="flex-none text-ink3 md:hidden" />
        </NavLink>
      ))}
      {locked && (
        <button type="button" onClick={() => void lockNow()} className="group flex min-h-15 items-center gap-3.5 rounded-xl px-2.5 text-left font-semibold hover:bg-soft">
          <span className="grid size-10 flex-none place-items-center rounded-[11px] bg-soft text-ink2 group-hover:bg-bg">
            <LockKeyhole size={20} strokeWidth={1.75} />
          </span>
          {t("lock.now")}
        </button>
      )}
    </nav>
  );
  if (!wide && !open) return <Page title={t("settings.title")} back="/personas">{list}</Page>;
  const { id, Section } = open!;
  return (
    <Page title={wide ? t("settings.title") : t(`settings.${id}`)} back={wide ? undefined : "/settings"}>
      <div className="mx-auto flex max-w-[1000px]">
        {wide && list}
        <section aria-label={t(`settings.${id}`)} className="grid min-w-0 max-w-[720px] flex-1 content-start gap-6 px-4 pt-5 pb-16 md:px-6">
          <Section />
        </section>
      </div>
    </Page>
  );
}
