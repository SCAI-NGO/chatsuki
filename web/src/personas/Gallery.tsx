// SPDX-License-Identifier: AGPL-3.0-or-later
import { Plus } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { useShownPersonas } from "../state/privacy";
import { useData } from "../state/data";
import { useNotes } from "../state/notes";
import { isUntouched, useDraft } from "../state/draft";
import { isConnected, useConnection } from "../state/connection";
import { backupDue, remindLater, useVault } from "../state/vault";
import { Button, buttonLook } from "../ui/controls";
import { useWide } from "../ui/hooks";
import { Empty, Page } from "../ui/Page";
import { Picture } from "./Face";
import { useSpot } from "./looks";
import type { Persona } from "./persona";
import { Starters } from "./Starters";
import { type Panel, strips } from "./strips";

function PersonaPanel({ persona, panel }: { persona: Persona; panel: Panel }) {
  const { t } = useTranslation();
  const spot = useSpot(persona);
  const { left, width, clip, caption } = panel;
  return (
    <li className="absolute inset-y-0" style={{ ...spot, left: `${left}%`, width: `${width}%` }}>
      <Link to={`/personas/${persona.id}`} className="group block size-full focus-visible:outline-none">
        <span className="block size-full overflow-hidden" style={{ clipPath: clip }}>
          <span className="block size-full transition-transform duration-300 group-hover:scale-[1.03]">
            <Picture persona={persona} alt="" />
          </span>
        </span>
        <span
          style={caption}
          className="absolute bottom-2.5 border-[1.5px] border-ink bg-bg px-3 py-2 leading-tight group-focus-visible:outline-2 group-focus-visible:outline-offset-2 group-focus-visible:outline-spot"
        >
          <b className="block truncate font-display font-bold">{persona.name || t("gallery.unnamed")}</b>
          {persona.tagline && <small className="block truncate text-[0.8125rem] text-ink2">{persona.tagline}</small>}
        </span>
      </Link>
    </li>
  );
}

/** Fills a strip that has room left. */
function NewPanel({ panel: { left, width, clip } }: { panel: Panel }) {
  const { t } = useTranslation();
  return (
    <li className="absolute inset-y-0" style={{ left: `${left}%`, width: `${width}%` }}>
      <Link to="/personas/new" style={{ clipPath: clip }} className="relative grid size-full place-content-center justify-items-center gap-1.5 bg-side px-8 text-center font-semibold text-ink2 -outline-offset-8 hover:bg-soft hover:text-ink">
        <span className="halftone absolute inset-0 opacity-10 [mask:linear-gradient(20deg,#000,transparent_70%)]" />
        <Plus size={26} />
        {t("nav.newPersona")}
      </Link>
    </li>
  );
}

/** One line, once a month at most: without a connection, this browser has the only copy. */
function BackupReminder() {
  const { t } = useTranslation();
  const vault = useVault();
  const connected = useConnection(isConnected);
  const people = useData((d) => d.personas[0]?.createdAt);
  const notes = useNotes((d) => (d.vaults.length > 0 ? Math.min(...d.vaults.map((v) => v.createdAt)) : undefined));
  const oldest = people === undefined || notes === undefined ? (people ?? notes) : Math.min(people, notes);
  if (connected || !backupDue(oldest, vault)) return null;
  return (
    <div className="mx-auto flex max-w-[1088px] flex-wrap items-center gap-2 px-4 pt-3 md:px-6">
      <p className="min-w-48 flex-1 text-sm text-ink2">{t("backup.due")}</p>
      <Link to="/settings/backup" className={buttonLook("quiet")}>
        {t("backup.toBackup")}
      </Link>
      <Button onClick={() => void remindLater()}>{t("common.later")}</Button>
    </div>
  );
}

/** Everybody there is, in the panels of a manga page. */
export function Gallery() {
  const { t } = useTranslation();
  const personas = useShownPersonas();
  const draft = useDraft();
  const per = useWide() ? 3 : 2;
  const add = (
    <Link to="/personas/new" className={buttonLook("quiet")}>
      <Plus size={18} />
      {t("nav.newPersona")}
    </Link>
  );
  if (personas.length === 0)
    return (
      <Page title={t("nav.personas")}>
        <Empty title={t("gallery.emptyTitle")} text={t("gallery.emptyText")}>
          {add}
          {isUntouched(draft) && (
            <div className="w-full pt-9">
              <Starters />
            </div>
          )}
          <Link to="/settings/backup" className="mt-3 inline-flex min-h-11 items-center text-sm text-ink2 underline underline-offset-4 hover:text-ink">
            {t("backup.restoreTitle")}
          </Link>
        </Empty>
      </Page>
    );
  const room = personas.length % per > 0;
  return (
    <Page title={t("nav.personas")} action={add}>
      <BackupReminder />
      <div className="@container mx-auto grid max-w-[1088px] gap-[7px] p-2.5 md:gap-2.5 md:p-6">
        {strips(personas.length + (room ? 1 : 0), per).map((strip, n) => (
          <ul key={n} className="relative h-54 md:h-[clamp(230px,34cqw,350px)]">
            {strip.map((panel, k) => {
              const persona = personas[n * per + k];
              return persona ? <PersonaPanel key={persona.id} persona={persona} panel={panel} /> : <NewPanel key="new" panel={panel} />;
            })}
          </ul>
        ))}
      </div>
    </Page>
  );
}
