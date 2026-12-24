// SPDX-License-Identifier: AGPL-3.0-or-later
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { lookForModel, setMeaning, useMeaning } from "../state/meaning";
import { Button, Switch } from "../ui/controls";

/** Finding notes by what they mean: whether this device does it, and how far it is. */
export function Search() {
  const { t } = useTranslation();
  const { on, offered, loading, left, failed } = useMeaning();
  useEffect(() => void lookForModel(), []);
  return (
    <>
      <div className="text-ink">
        <Switch label={t("meaning.title")} hint={offered === false ? t("meaning.missing") : t("meaning.text")} disabled={offered !== true && !on} on={on} change={(next) => void setMeaning(next)} />
      </div>
      {!on && offered && <p className="text-sm text-ink3">{t("meaning.size")}</p>}
      {on && !failed && (
        <div role="status" className="grid gap-2 text-ink2">
          {loading !== undefined ? (
            <>
              <p>{t("meaning.loading", { percent: Math.floor(loading * 100) })}</p>
              <progress value={loading} max={1} aria-label={t("meaning.title")} className="h-2 w-full overflow-hidden rounded-full accent-spot" />
            </>
          ) : (
            <p>{left > 0 ? t("meaning.reading", { n: left }) : t("meaning.ready")}</p>
          )}
        </div>
      )}
      {failed && (
        <div role="alert" className="grid justify-items-start gap-3 text-ink2">
          <p>{failed.why === "crashed" ? t("meaning.crashed") : t("meaning.broken", { detail: failed.detail })}</p>
          {on && <Button onClick={() => void setMeaning(true)}>{t("meaning.again")}</Button>}
        </div>
      )}
    </>
  );
}
