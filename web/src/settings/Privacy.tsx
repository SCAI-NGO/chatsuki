// SPDX-License-Identifier: AGPL-3.0-or-later
import { services } from "@chatsuki/voice";
import { useTranslation } from "react-i18next";
import { DeleteEverything } from "../lock/DeleteEverything";
import { LockSettings } from "../lock/LockSettings";
import { isConnected, useConnection } from "../state/connection";
import { setHidePrivate, useHidePrivate } from "../state/privacy";
import { useVault } from "../state/vault";
import { hostOf } from "../sync/server";
import { Block } from "../ui/Block";
import { Switch } from "../ui/controls";
import { nameOf } from "../models/records";
import { useModels } from "../state/models";
import { useSpeech } from "../voice/services";

export function Privacy() {
  const { t } = useTranslation();
  const hide = useHidePrivate();
  const connected = useConnection(isConnected);
  const server = useConnection((c) => c.server);
  const servers = useModels((m) => m.connections);
  const keys = useSpeech((s) => s.keys);
  const through = [...servers.filter((c) => c.way.by === "hestia").map(nameOf), ...[...keys].filter(([, k]) => k.way.by === "hestia").map(([id]) => services[id].name)];
  const locked = useVault((v) => v.locked);
  return (
    <>
      <Switch label={t("privacy.hide")} hint={t("privacy.hideText")} on={hide} change={setHidePrivate} />
      <Block title={t("lock.title")}>
        <LockSettings />
      </Block>
      <Block title={t("privacy.keptTitle")}>
        <p>{connected ? t("privacy.keptConnected", { server: hostOf(server) }) : t("privacy.kept")}</p>
        {through.length > 0 && <p>{t("privacy.keptThrough", { server: hostOf(server), names: through.join(", ") })}</p>}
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
