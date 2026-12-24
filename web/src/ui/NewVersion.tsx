// SPDX-License-Identifier: AGPL-3.0-or-later
import { useTranslation } from "react-i18next";
import { loadAnew, useVersion } from "../state/version";
import { Button } from "./controls";

/** One line while a newer version waits, until it is loaded or put off for this visit. */
export function NewVersion() {
  const { t } = useTranslation();
  const { fresh, later } = useVersion();
  if (!fresh || later) return null;
  return (
    <div role="status" className="flex flex-none flex-wrap items-center gap-2 border-b border-line bg-side px-4 py-2 md:px-5">
      <p className="min-w-48 flex-1 text-sm text-ink2">{t("version.fresh")}</p>
      <Button look="main" onClick={loadAnew}>
        {t("version.load")}
      </Button>
      <Button onClick={() => useVersion.setState({ later: true })}>{t("common.later")}</Button>
    </div>
  );
}
