// SPDX-License-Identifier: AGPL-3.0-or-later
import { ChevronDown } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { CheckState, ModelList } from "../models/ModelList";
import { knownId, shortModel } from "../models/records";
import { useModels } from "../state/models";
import { chooseExpert, useExpert } from "../tools/expert/services";
import { canSearch } from "../tools/expert/toolbox";
import { useSearchers } from "../tools/web/services";
import { Block } from "../ui/Block";
import { Button, buttonLook, Switch } from "../ui/controls";
import { Who } from "./Tools";

/** Whom personas may ask when they don't know enough themselves. */
export function Expert() {
  const { t } = useTranslation();
  const connected = useModels((m) => m.connections.length > 0);
  const expert = useExpert();
  const profile = useModels((m) => (expert ? m.known.get(knownId(expert.model))?.profile : undefined));
  const searches = Boolean(useSearchers().now);
  const [choosing, setChoosing] = useState(false);
  const able = canSearch(profile);
  return (
    <>
      <Block title={t("expert.title")}>
        <p>{t("expert.text")}</p>
        {connected ? (
          <>
            <Button aria-expanded={choosing} onClick={() => setChoosing(!choosing)} className="max-w-full justify-self-start text-ink">
              <span className="truncate">{expert ? shortModel(expert.model.model) : t("expert.choose")}</span>
              <ChevronDown size={16} className={`flex-none ${choosing ? "rotate-180" : ""}`} />
            </Button>
            {choosing && (
              <div className="grid gap-4 border-l-[2.5px] border-spot pl-4 text-ink">
                {expert && (
                  <Button className="justify-self-start" onClick={() => void chooseExpert({ model: null })}>
                    {t("expert.none")}
                  </Button>
                )}
                <ModelList chosen={expert?.model ?? null} choose={(model) => void chooseExpert({ model })} />
              </div>
            )}
          </>
        ) : (
          <Link to="/settings/models" className={`${buttonLook("quiet")} justify-self-start`}>
            {t("models.new")}
          </Link>
        )}
        {expert && (
          <>
            <CheckState model={expert.model} />
            <div className="text-ink">
              <Switch label={t("expert.web")} hint={t(!searches ? "tools.notConnected" : able ? "expert.webText" : "expert.webNot")} disabled={!expert.web && !(searches && able)} on={expert.web} change={(web) => void chooseExpert({ web })} />
            </div>
          </>
        )}
      </Block>
      {expert && (
        <Block title={t("expert.who")}>
          <p>{t("tools.whoText")}</p>
          <Who tool="expert" />
        </Block>
      )}
    </>
  );
}
