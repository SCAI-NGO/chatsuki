// SPDX-License-Identifier: AGPL-3.0-or-later
import { Component, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link, Navigate, Route, Routes } from "react-router-dom";
import { Gallery } from "./personas/Gallery";
import { NewPersonaPage } from "./personas/NewPersonaPage";
import { PersonaPage } from "./personas/PersonaPage";
import { SettingsPage } from "./settings/SettingsPage";
import { Button, buttonLook } from "./ui/controls";
import { Logo } from "./ui/Logo";
import { Empty, Page } from "./ui/Page";
import { Shell } from "./ui/Shell";

/** A whole window with one message: Chatsuki can't start, or something broke. */
export function Notice({ kind }: { kind: "insecure" | "failed" | "broken" }) {
  const { t } = useTranslation();
  return (
    <main className="grid min-h-dvh place-content-center justify-items-center gap-2 px-6 text-center">
      <Logo size={48} />
      <h1 className="pt-3 font-display text-2xl font-black">{t(`start.${kind}`)}</h1>
      <p className="max-w-md text-ink2">{t(`start.${kind}Why`)}</p>
      {kind !== "insecure" && (
        <Button look="main" className="mt-4" onClick={() => window.location.reload()}>
          {t("start.again")}
        </Button>
      )}
    </main>
  );
}

export class Safety extends Component<{ children: ReactNode }, { broken: boolean }> {
  override state = { broken: false };
  static getDerivedStateFromError = () => ({ broken: true });
  override render = () => (this.state.broken ? <Notice kind="broken" /> : this.props.children);
}

/** A place whose content comes with a later part of Chatsuki. */
function Soon({ place }: { place: "chats" | "vaults" }) {
  const { t } = useTranslation();
  return (
    <Page title={t(`nav.${place}`)}>
      <Empty title={t(`soon.${place}Title`)} text={t(`soon.${place}Text`)}>
        <Link to="/personas" className={buttonLook("quiet")}>
          {t("soon.toPersonas")}
        </Link>
      </Empty>
    </Page>
  );
}

export const App = () => (
  <Routes>
    <Route element={<Shell />}>
      <Route path="/chats" element={<Soon place="chats" />} />
      <Route path="/vaults" element={<Soon place="vaults" />} />
      <Route path="/personas" element={<Gallery />} />
      <Route path="/personas/new" element={<NewPersonaPage />} />
      <Route path="/personas/:id" element={<PersonaPage />} />
      <Route path="/settings/:section?" element={<SettingsPage />} />
      <Route path="*" element={<Navigate to="/personas" replace />} />
    </Route>
  </Routes>
);
