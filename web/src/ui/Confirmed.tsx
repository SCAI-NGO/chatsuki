// SPDX-License-Identifier: AGPL-3.0-or-later
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "./controls";

/** Asks before something that can't be undone. */
export function Question({ question, why, confirm, cancel, run }: { question: string; why: string; /** "Delete" where nothing else is said. */ confirm?: string; cancel: () => void; run: () => void }) {
  const { t } = useTranslation();
  const id = useId();
  return (
    <div role="alertdialog" aria-labelledby={`${id}-question`} aria-describedby={`${id}-why`} className="rounded-xl p-4 text-ink ring-[1.5px] ring-danger">
      <b id={`${id}-question`} className="block">
        {question}
      </b>
      <p id={`${id}-why`} className="pb-3 text-ink2">
        {why}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button autoFocus onClick={cancel}>
          {t("common.cancel")}
        </Button>
        <Button look="danger" onClick={run}>
          {confirm ?? t("common.delete")}
        </Button>
      </div>
    </div>
  );
}

/** A button for what takes something away: the question unfolds in its place. */
export function Confirmed({ action, ...question }: { action: string; question: string; why: string; confirm?: string; run: () => void }) {
  const [asked, setAsked] = useState(false);
  if (asked) return <Question {...question} cancel={() => setAsked(false)} />;
  return (
    <Button look="danger" className="justify-self-start" onClick={() => setAsked(true)}>
      {action}
    </Button>
  );
}
