// SPDX-License-Identifier: AGPL-3.0-or-later
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Navigate, useNavigate, useParams } from "react-router-dom";
import { changePersona, deletePersona, saveNow, useData } from "../state/data";
import { useShownPersonas } from "../state/privacy";
import { Button } from "../ui/controls";
import { useTitle } from "../ui/hooks";
import { Editor } from "./Editor";
import { Hero } from "./Hero";
import { useSpot } from "./looks";
import type { Persona } from "./persona";

/** Whether the last change is kept: said for a moment after each one, and for as long as it isn't. */
export function SaveState() {
  const { t } = useTranslation();
  const saving = useData((d) => d.saving);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (saving !== "saved") {
      setShown(true);
      return;
    }
    const gone = setTimeout(() => setShown(false), 1500);
    return () => clearTimeout(gone);
  }, [saving]);
  if (saving === "failed")
    return (
      <div role="alert" className="flex items-center gap-3 rounded-xl bg-raise py-1.5 pr-1.5 pl-4 text-sm text-danger shadow-lg ring-[1.5px] ring-danger">
        {t("persona.notSaved")}
        <Button className="flex-none" onClick={() => void saveNow()}>
          {t("start.again")}
        </Button>
      </div>
    );
  return (
    <span role="status" className={shown ? "rounded-full bg-raise px-3 py-1 text-sm text-ink2 ring-1 ring-line" : "sr-only"}>
      {shown && (saving === "saving" ? t("persona.saving") : t("persona.saved"))}
    </span>
  );
}

function Remove({ persona }: { persona: Persona }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [asked, setAsked] = useState(false);
  const name = persona.name || t("gallery.unnamed");
  return (
    <section aria-labelledby="remove-title" className="mt-10 border-t border-line pt-7">
      <h2 id="remove-title" className="pb-1 font-display text-xl font-bold">
        {t("remove.title")}
      </h2>
      <p className="pb-3 text-ink2">{t("remove.text", { name })}</p>
      {asked ? (
        <div role="alertdialog" aria-labelledby="remove-question" aria-describedby="remove-why" className="rounded-xl p-4 ring-[1.5px] ring-danger">
          <b id="remove-question" className="block">
            {t("remove.question", { name })}
          </b>
          <p id="remove-why" className="pb-3 text-ink2">
            {t("remove.questionText")}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button autoFocus onClick={() => setAsked(false)}>
              {t("common.cancel")}
            </Button>
            <Button look="danger" onClick={() => void deletePersona(persona).then(() => navigate("/personas", { replace: true }))}>
              {t("common.delete")}
            </Button>
          </div>
        </div>
      ) : (
        <Button look="danger" onClick={() => setAsked(true)}>
          {t("remove.title")}
        </Button>
      )}
    </section>
  );
}

function Shown({ persona }: { persona: Persona }) {
  const { t } = useTranslation();
  // Never the name: browsers write titles into their history, readable for everybody who has the disk.
  useTitle(t("nav.personas"));
  return (
    <div data-scroller style={useSpot(persona)} className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain">
      <Hero persona={persona} back="/personas" />
      <Editor persona={persona} change={(change) => changePersona(persona.id, change)}>
        <Remove persona={persona} />
      </Editor>
      <div className="pointer-events-none sticky bottom-3 z-10 -mt-12 flex justify-end px-4 *:pointer-events-auto">
        <SaveState />
      </div>
    </div>
  );
}

export function PersonaPage() {
  const { id } = useParams();
  const persona = useShownPersonas().find((p) => p.id === id);
  // Deleted, hidden or never there: the gallery shows who is.
  return persona ? <Shown key={persona.id} persona={persona} /> : <Navigate to="/personas" replace />;
}
