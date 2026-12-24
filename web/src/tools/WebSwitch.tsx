// SPDX-License-Identifier: AGPL-3.0-or-later
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { Switch } from "../ui/controls";
import { useSearchers } from "./web/services";

/** Lets a persona, or one chat, use the web. `always`: the persona may anyway. */
export function WebSwitch({ on, change, always }: { on: boolean; change: (on: boolean) => void; /** Its name. */ always?: string }) {
  const { t } = useTranslation();
  const { now } = useSearchers();
  const hint = !now ? t("tools.notConnected") : always ? t("tools.always", { name: always }) : t("tools.allowText");
  return (
    <div className="grid justify-items-start">
      <Switch label={t("tools.allow")} hint={hint} disabled={!now || Boolean(always)} on={Boolean(now) && (on || Boolean(always))} change={change} />
      {!now && (
        <Link to="/settings/tools" className="inline-flex min-h-11 items-center text-sm text-ink2 underline underline-offset-4 hover:text-ink">
          {t("tools.toSettings")}
        </Link>
      )}
    </div>
  );
}
