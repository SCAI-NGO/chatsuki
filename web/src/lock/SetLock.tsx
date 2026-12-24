// SPDX-License-Identifier: AGPL-3.0-or-later
import { newRecoveryKey, readRecoveryKey, writeRecoveryKey } from "@chatsuki/crypto";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { changeRecovery, isConnected, sharedRecovery, shortestConnected, useConnection } from "../state/connection";
import { opensWith, setLock, useVault } from "../state/vault";
import { Button } from "../ui/controls";
import { ConfirmPasskeys } from "./Passkeys";
import { PassphraseForm } from "./PassphraseForm";
import { CopyButton, RecoveryKey } from "./RecoveryKey";

/** Shows a new recovery key until somebody says it is saved. Only then does the lock change, so nobody is left without one. */
function RecoveryStep({ passphrase, done, cancel }: { passphrase: string; done: () => void; cancel?: () => void }) {
  const { t } = useTranslation();
  const [key] = useState(newRecoveryKey);
  const [state, setState] = useState<"shown" | "busy" | "failed">("shown");
  const written = writeRecoveryKey(key);
  const save = async () => {
    setState("busy");
    try {
      await setLock(passphrase, key);
      done();
    } catch (e) {
      console.warn(e);
      setState("failed");
    }
  };
  return (
    <div className="grid gap-3">
      <h3 className="font-semibold">{t("lock.recoveryTitle")}</h3>
      <p className="text-ink2">{t("lock.recoveryText")}</p>
      <RecoveryKey written={written} />
      {state === "failed" && (
        <p role="alert" className="text-sm text-danger">
          {t("lock.failed")}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button look="main" disabled={state === "busy"} onClick={() => void save()}>
          {state === "busy" ? t("lock.busy") : t("lock.recoverySaved")}
        </Button>
        <CopyButton text={written} />
        {cancel && state !== "busy" && <Button onClick={cancel}>{t("common.cancel")}</Button>}
      </div>
    </div>
  );
}

interface Props {
  current?: boolean;
  fresh?: boolean;
  done: () => void;
  cancel?: () => void;
}

/**
 * Sets a lock, changes its passphrase (`current` and `fresh`), or makes a new recovery key for it (`current` alone). A
 * connected device shares its recovery key with the others: another passphrase leaves the key as it is. Passkeys open nothing after either, so they are confirmed right here.
 */
export function SetLock({ done, ...props }: Props) {
  const [passphrase, setPassphrase] = useState<string>();
  if (passphrase !== undefined) return <ConfirmPasskeys passphrase={passphrase} done={done} />;
  return <Steps {...props} done={(typed) => (useVault.getState().passkeys.some((p) => !p.slot) ? setPassphrase(typed) : done())} />;
}

function Steps({ current, fresh, done, cancel }: Omit<Props, "done"> & { done: (passphrase: string) => void }) {
  const { t } = useTranslation();
  const connected = useConnection(isConnected);
  const [passphrase, setPassphrase] = useState<string>();
  const [changed, setChanged] = useState<{ key: string; passphrase: string }>();
  if (changed !== undefined)
    return (
      <div className="grid gap-3">
        <h3 className="font-semibold">{t("lock.recoveryTitle")}</h3>
        <p className="text-ink2">{t("devices.recoveryText")}</p>
        <RecoveryKey written={changed.key} />
        <div className="flex flex-wrap gap-2">
          <Button look="main" onClick={() => done(changed.passphrase)}>
            {t("lock.recoverySaved")}
          </Button>
          <CopyButton text={changed.key} />
        </div>
      </div>
    );
  if (passphrase !== undefined) return <RecoveryStep passphrase={passphrase} done={() => done(passphrase)} cancel={cancel} />;
  return (
    <PassphraseForm
      known={current ? t("lock.current") : undefined}
      fresh={fresh}
      least={connected ? shortestConnected : undefined}
      action={t("lock.next")}
      cancel={cancel}
      submit={async (typed) => {
        if (current && !(await opensWith(typed.known))) return t("lock.wrongPassphrase");
        const shared = await sharedRecovery();
        if (shared === undefined) setPassphrase(fresh ? typed.fresh : typed.known);
        else if (fresh) {
          await setLock(typed.fresh, readRecoveryKey(shared));
          done(typed.fresh);
        } else setChanged({ key: await changeRecovery(typed.known), passphrase: typed.known });
        return undefined;
      }}
    />
  );
}
