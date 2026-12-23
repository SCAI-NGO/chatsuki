// SPDX-License-Identifier: AGPL-3.0-or-later
import { useTranslation } from "react-i18next";
import { DeleteEverything } from "../lock/DeleteEverything";
import { LockSettings } from "../lock/LockSettings";
import { setHidePrivate, useHidePrivate } from "../state/privacy";
import { useVault } from "../state/vault";
import { Block } from "../ui/Block";
import { Switch } from "../ui/controls";

export function Privacy() {
  const { t } = useTranslation();
  const hide = useHidePrivate();
  const locked = useVault((v) => v.locked);
  return (
    <>
      <Switch label={t("privacy.hide")} hint={t("privacy.hideText")} on={hide} change={setHidePrivate} />
      <Block title={t("lock.title")}>
        <LockSettings />
      </Block>
      <Block title={t("privacy.keptTitle")}>
        <p>{t("privacy.kept")}</p>
      </Block>
      <Block title={t("privacy.limitsTitle")}>
        <p>{locked ? t("privacy.limitsLocked") : t("privacy.limitsOpen")}</p>
      </Block>
      <Block title={t("wipe.title")}>
        <p>{t("wipe.text")}</p>
        <DeleteEverything />
      </Block>
    </>
  );
}
