// SPDX-License-Identifier: AGPL-3.0-or-later
import { ArrowLeft, SlidersHorizontal } from "lucide-react";
import type { MouseEvent, ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router-dom";
import { needsAttention, useConnection } from "../state/connection";
import { useTitle } from "./hooks";

/** Back to where one came from, or up to `to` where that isn't in Chatsuki. On a phone, where there is no sidebar. */
export function BackLink({ to, className = "" }: { to: string; className?: string }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const go = (e: MouseEvent) => {
    // The router counts its steps there; at the first one, the browser's own back would leave Chatsuki.
    if (!((window.history.state as { idx?: number } | null)?.idx ?? 0)) return;
    if (e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    navigate(-1);
  };
  return (
    <Link to={to} replace onClick={go} aria-label={t("common.back")} className={`grid size-11 flex-none place-items-center rounded-[11px] hover:bg-soft md:hidden ${className}`}>
      <ArrowLeft size={20} />
    </Link>
  );
}

/** A mark that something in the settings needs the person. */
export function Attention({ className = "" }: { className?: string }) {
  const { t } = useTranslation();
  return (
    <span className={`size-2.5 flex-none rounded-full bg-spot ${className}`}>
      <span className="sr-only">{t("nav.attention")}</span>
    </span>
  );
}

/** The way to the settings, on a phone; the sidebar has its own. */
function SettingsLink() {
  const { t } = useTranslation();
  const attention = useConnection(needsAttention);
  return (
    <Link to="/settings" aria-label={attention ? `${t("nav.settings")}: ${t("nav.attention")}` : t("nav.settings")} title={t("nav.settings")} className="relative grid size-11 flex-none place-items-center rounded-[11px] text-ink2 hover:bg-soft md:hidden">
      <SlidersHorizontal size={20} strokeWidth={1.75} />
      {attention && <Attention className="absolute top-2 right-2" />}
    </Link>
  );
}

/** A page under a bar with its title, and what can be done with all of it. */
export function Page({ title, back, action, children }: { title: string; back?: string; action?: ReactNode; children: ReactNode }) {
  useTitle(title);
  return (
    <>
      <header className={`flex min-h-15 flex-none items-center gap-2 border-b border-line py-2 pr-3.5 ${back ? "pl-1 md:pl-5" : "pl-4 md:pl-5"}`}>
        {back && <BackLink to={back} />}
        <h1 className="min-w-0 flex-1 truncate font-display text-2xl font-black">{title}</h1>
        {action}
        {!back && <SettingsLink />}
      </header>
      <div data-scroller className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {children}
      </div>
    </>
  );
}

/** An empty place: what will be here, and what to do until then. */
export function Empty({ title, text, children }: { title: string; text: string; children?: ReactNode }) {
  return (
    <div className="mx-auto grid max-w-md justify-items-center gap-1 px-6 py-16 text-center">
      <div aria-hidden="true" className="halftone mb-3 h-20 w-40 opacity-50 [mask:radial-gradient(closest-side,#000,transparent)]" />
      <h2 className="font-display text-xl font-bold">{title}</h2>
      <p className="pb-5 text-ink2">{text}</p>
      {children}
    </div>
  );
}
