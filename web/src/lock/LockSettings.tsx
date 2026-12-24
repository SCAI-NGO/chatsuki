// SPDX-License-Identifier: AGPL-3.0-or-later
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { isConnected, useConnection } from "../state/connection";
import { lockChoices, type LockAfter, opensWith, removeLock, setLockAfter, useVault } from "../state/vault";
import { Button, Segmented } from "../ui/controls";
import { Passkeys } from "./Passkeys";
import { PassphraseForm } from "./PassphraseForm";
import { SetLock } from "./SetLock";

type Task = "set" | "change" | "recovery" | "remove";

/** The app lock: what it does, and each change to it, unfolding where its button was. */
export function LockSettings() {
  const { t } = useTranslation();
  const { locked, lockAfter, passkeys } = useVault();
  const connected = useConnection(isConnected);
  const [task, setTask] = useState<Task>();
  const close = () => setTask(undefined);
  const start = (what: Task, label: string, disabled?: boolean) => (
    <Button disabled={disabled} aria-describedby={disabled ? "lock-needed" : undefined} onClick={() => setTask(what)}>
      {label}
    </Button>
  );
  const minutes = (n: LockAfter) => (n === 0 ? t("lock.byHand") : t("lock.minutes", { n }));
  return (
    <>
      <p>{!locked ? t("lock.offText") : passkeys.some((p) => p.slot) ? t("passkey.onText") : t("lock.onText")}</p>
      {locked && (
        <Segmented
          label={t("lock.after")}
          value={String(lockAfter)}
          choices={lockChoices.map((n) => ({ value: String(n), label: minutes(n) }))}
          change={(n) => void setLockAfter(Number(n) as LockAfter)}
        />
      )}
      {task === undefined && (
        <div className="flex flex-wrap gap-2">
          {locked ? (
            <>
              {start("change", t("lock.change"))}
              {start("recovery", t("lock.newRecovery"))}
              {start("remove", t("lock.remove"), connected)}
            </>
          ) : (
            start("set", t("lock.set"))
          )}
        </div>
      )}
      {task === undefined && locked && connected && (
        <p id="lock-needed" className="text-sm">
          {t("lock.needed")}
        </p>
      )}
      {task !== undefined && (
        <div className="rounded-xl p-4 ring-[1.5px] ring-inset ring-line">
          {task === "set" && <SetLock fresh done={close} cancel={close} />}
          {task === "change" && <SetLock current fresh done={close} cancel={close} />}
          {task === "recovery" && <SetLock current done={close} cancel={close} />}
          {task === "remove" && (
            <PassphraseForm
              known={t("lock.current")}
              action={t("lock.remove")}
              danger
              cancel={close}
              submit={async ({ known }) => {
                if (!(await opensWith(known))) return t("lock.wrongPassphrase");
                await removeLock();
                close();
              }}
            >
              <p className="text-sm text-ink2">{t("lock.removeText")}</p>
            </PassphraseForm>
          )}
        </div>
      )}
      {task === undefined && <Passkeys />}
    </>
  );
}
