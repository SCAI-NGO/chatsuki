// SPDX-License-Identifier: AGPL-3.0-or-later
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { isConnected, signOut, useConnection } from "../state/connection";
import { deleteEverything } from "../state/vault";
import { Button } from "../ui/controls";

/** Destroys the key and all data, after a second word. */
export function DeleteEverything() {
  const { t } = useTranslation();
  const connected = useConnection(isConnected);
  const [asked, setAsked] = useState(false);
  if (!asked)
    return (
      <Button look="danger" className="justify-self-start" onClick={() => setAsked(true)}>
        {t("wipe.title")}
      </Button>
    );
  return (
    <div role="alertdialog" aria-labelledby="wipe-question" aria-describedby="wipe-why" className="rounded-xl p-4 text-left ring-[1.5px] ring-danger">
      <b id="wipe-question" className="block text-ink">
        {t("wipe.question")}
      </b>
      <p id="wipe-why" className="pb-3 text-ink2">
        {connected ? t("wipe.connected") : t("wipe.questionText")}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button autoFocus onClick={() => setAsked(false)}>
          {t("common.cancel")}
        </Button>
        <Button look="danger" onClick={() => void signOut().then(() => deleteEverything())}>
          {t("common.delete")}
        </Button>
      </div>
    </div>
  );
}
