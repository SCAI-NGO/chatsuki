// SPDX-License-Identifier: AGPL-3.0-or-later
import { useTranslation } from "react-i18next";
import { SaveState } from "../personas/PersonaPage";
import { changeGeneral, useData } from "../state/data";
import { Labelled, TextArea } from "../ui/controls";

export function You() {
  const { t } = useTranslation();
  const general = useData((d) => d.general);
  return (
    <>
      <Labelled label={t("you.aboutMe")} hint={t("you.aboutMeText")}>
        {(ids) => <TextArea {...ids} rows={5} placeholder={t("you.aboutMeHint")} value={general.aboutMe} onChange={(e) => changeGeneral({ aboutMe: e.target.value })} />}
      </Labelled>
      <Labelled label={t("you.instructions")} hint={t("you.instructionsText")}>
        {(ids) => <TextArea {...ids} rows={3} placeholder={t("you.instructionsHint")} value={general.instructions} onChange={(e) => changeGeneral({ instructions: e.target.value })} />}
      </Labelled>
      <div>
        <SaveState />
      </div>
    </>
  );
}
