// SPDX-License-Identifier: AGPL-3.0-or-later
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { create } from "zustand";
import { addPersona, changePersona, useData } from "../state/data";
import { Button } from "../ui/controls";
import { Page } from "../ui/Page";
import { Editor } from "./Editor";
import { Hero } from "./Hero";
import { useSpot } from "./looks";
import { newPersona, type Persona } from "./persona";

/** The persona being made. It outlives the page, so that a look at another one doesn't cost what was typed. */
export const useDraft = create<Persona | null>(() => null);
export const setDraft = (draft: Persona | null) => useDraft.setState(draft, true);

export function NewPersonaPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [first] = useState(() => newPersona(useData.getState().personas));
  const draft = useDraft() ?? first;
  const spot = useSpot(draft);
  const [failed, setFailed] = useState(false);
  const name = draft.name.trim();

  // From being kept until its own page shows, the persona and not the draft takes what is typed.
  const created = useRef(false);
  useEffect(() => () => void (created.current && setDraft(null)), []);
  const change = (part: Partial<Persona>) => {
    setDraft({ ...(useDraft.getState() ?? first), ...part });
    if (created.current) changePersona(draft.id, part);
  };

  const make = async () => {
    const wrong = document.querySelector<HTMLElement>('[aria-invalid="true"]');
    if (wrong) {
      wrong.focus();
      return;
    }
    try {
      await addPersona({ ...draft, name, createdAt: Date.now() });
    } catch {
      setFailed(true);
      return;
    }
    // Keeping it takes a moment, in which more may have been typed.
    const { id: _, createdAt: __, ...typed } = useDraft.getState() ?? draft;
    if (useDraft.getState() !== draft) changePersona(draft.id, typed);
    created.current = true;
    navigate(`/personas/${draft.id}`, { replace: true });
  };

  return (
    <Page
      title={t("nav.newPersona")}
      back="/personas"
      action={
        <Button look="main" disabled={!name} onClick={() => void make()} className="max-w-[55%] min-w-0">
          <span className="truncate">{name ? t("persona.createNamed", { name }) : t("persona.create")}</span>
        </Button>
      }
    >
      <div style={spot}>
        {failed && (
          <p role="alert" className="bg-bg px-4 py-3 text-danger">
            {t("persona.notSaved")}
          </p>
        )}
        <Hero persona={draft} />
        <Editor persona={draft} isNew change={change} />
      </div>
    </Page>
  );
}
