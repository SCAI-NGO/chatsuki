// SPDX-License-Identifier: AGPL-3.0-or-later
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "./controls";

/** A button for what can't be undone: the question unfolds in its place. */
export function Confirmed({ action, question, why, confirm, run }: { action: string; question: string; why: string; /** "Delete" where nothing else is said. */ confirm?: string; run: () => void }) {
  const { t } = useTranslation();
  const [asked, setAsked] = useState(false);
  const id = useId();
  if (!asked)
    return (
      <Button look="danger" className="justify-self-start" onClick={() => setAsked(true)}>
        {action}
      </Button>
    );
  return (
    <div role="alertdialog" aria-labelledby={`${id}-question`} aria-describedby={`${id}-why`} className="rounded-xl p-4 text-ink ring-[1.5px] ring-danger">
      <b id={`${id}-question`} className="block">
        {question}
      </b>
      <p id={`${id}-why`} className="pb-3 text-ink2">
        {why}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button autoFocus onClick={() => setAsked(false)}>
          {t("common.cancel")}
        </Button>
        <Button look="danger" onClick={run}>
          {confirm ?? t("common.delete")}
        </Button>
      </div>
    </div>
  );
}
