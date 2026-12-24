// SPDX-License-Identifier: AGPL-3.0-or-later
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { CheckState, ModelList } from "../models/ModelList";
import { knownId, type ModelRef, shortModel } from "../models/records";
import { canSee, chooseEyes, isFree, loadOffers, useModels } from "../state/models";
import { Button } from "../ui/controls";

/** The model that describes pictures, as far as its server is still connected. */
export const useEyes = (): ModelRef | null => useModels((m) => (m.eyes && m.connections.some((c) => c.id === m.eyes!.connection) ? m.eyes : null));

/** Chooses the model that describes pictures for those that can't see; unfolds in place. */
export function EyesChoice() {
  const { t } = useTranslation();
  const eyes = useEyes();
  const [open, setOpen] = useState(false);
  return (
    <div className="grid grid-cols-1 gap-3">
      <Button className="justify-self-start" aria-expanded={open} onClick={() => setOpen(!open)}>
        {eyes ? t("talk.eyesChange") : t("talk.eyesChoose")}
      </Button>
      {open && (
        <div className="grid gap-3 text-ink">
          <ModelList
            chosen={eyes}
            sees
            choose={(m) => {
              void chooseEyes(m);
              setOpen(false);
            }}
          />
          {eyes && (
            <Button
              className="justify-self-start"
              onClick={() => {
                void chooseEyes(null);
                setOpen(false);
              }}
            >
              {t("models.eyesOff")}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

/** Says what becomes of pictures that are about to go to a model that can't see them. */
export function Unseen({ model }: { model: ModelRef }) {
  const { t } = useTranslation();
  useEffect(() => void loadOffers(model.connection), [model.connection]);
  const eyes = useEyes();
  const sees = useModels((m) => canSee(model, m));
  const check = useModels((m) => m.checks.get(knownId(model)));
  const known = useModels((m) => m.known.get(knownId(model))?.profile);
  const list = useModels((m) => m.offered.get(model.connection));
  if (sees) return null;
  const said = Array.isArray(list) ? list.find((o) => o.id === model.model)?.pictures : undefined;
  const unknown = !known && said === undefined;
  // On one's own hardware it is looked at with the message, unless that failed before.
  if (unknown && (!list || list === "asking" || (isFree(model) && !(check && "trouble" in check)))) return null;
  const name = shortModel(model.model);
  return (
    <div className="grid grid-cols-1 gap-3 rounded-2xl bg-side p-4 text-sm text-ink2">
      {unknown && (
        <>
          <p>{t("talk.sightUnknown", { model: name })}</p>
          <CheckState model={model} />
        </>
      )}
      {(eyes || !unknown) && <p>{eyes ? t("talk.blind", { model: name, eyes: shortModel(eyes.model) }) : t("talk.blindAlone", { model: name })}</p>}
      <EyesChoice />
    </div>
  );
}
