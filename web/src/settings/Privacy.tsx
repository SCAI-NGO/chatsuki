// SPDX-License-Identifier: AGPL-3.0-or-later
import { type ReactNode, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { setHidePrivate, useHidePrivate } from "../state/privacy";
import { Button, Switch } from "../ui/controls";

const Block = ({ title, children }: { title: string; children: ReactNode }) => (
  <div>
    <h2 className="pb-1 font-semibold">{title}</h2>
    <div className="grid gap-2 text-ink2">{children}</div>
  </div>
);

export function Privacy() {
  const { t } = useTranslation();
  const hide = useHidePrivate();
  // Unknown until the browser has answered; some can't.
  const [persistent, setPersistent] = useState<boolean>();
  useEffect(() => {
    navigator.storage?.persisted?.().then(setPersistent, () => {});
  }, []);
  return (
    <>
      <Switch label={t("privacy.hide")} hint={t("privacy.hideText")} on={hide} change={setHidePrivate} />
      <Block title={t("privacy.keptTitle")}>
        <p>{t("privacy.kept")}</p>
      </Block>
      <Block title={t("privacy.lockTitle")}>
        <p>{t("privacy.lock")}</p>
      </Block>
      <Block title={t("privacy.lossTitle")}>
        <p>{t("privacy.loss")}</p>
        {persistent !== undefined && <p>{persistent ? t("privacy.persistent") : t("privacy.notPersistent")}</p>}
        {persistent === false && (
          <Button className="justify-self-start" onClick={() => void navigator.storage.persist().then(setPersistent, () => {})}>
            {t("privacy.askPersistent")}
          </Button>
        )}
      </Block>
    </>
  );
}
