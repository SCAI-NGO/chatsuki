// SPDX-License-Identifier: AGPL-3.0-or-later
import { newRecoveryKey, writeRecoveryKey } from "@chatsuki/crypto";
import { Copy } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { opensWith, setLock } from "../state/vault";
import { Button } from "../ui/controls";
import { PassphraseForm } from "./PassphraseForm";

/** Shows a new recovery key until somebody says it is saved. Only then does the lock change, so nobody is left without one. */
function RecoveryStep({ passphrase, done, cancel }: { passphrase: string; done: () => void; cancel?: () => void }) {
  const { t } = useTranslation();
  const [key] = useState(newRecoveryKey);
  const [state, setState] = useState<"shown" | "busy" | "failed">("shown");
  const [copied, setCopied] = useState(false);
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
      <p translate="no" data-testid="recovery-key" className="rounded-xl bg-soft p-4 font-mono text-[1.0625rem] leading-relaxed tracking-wide break-words select-all">
        {written.split("-").map((group, i) => (
          <span key={i}>
            {i > 0 && (
              <>
                -<wbr />
              </>
            )}
            {group}
          </span>
        ))}
      </p>
      {state === "failed" && (
        <p role="alert" className="text-sm text-danger">
          {t("lock.failed")}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button look="main" disabled={state === "busy"} onClick={() => void save()}>
          {state === "busy" ? t("lock.busy") : t("lock.recoverySaved")}
        </Button>
        <Button onClick={() => void navigator.clipboard.writeText(written).then(() => setCopied(true), () => {})}>
          <Copy size={18} />
          <span role="status">{copied ? t("lock.copied") : t("lock.copy")}</span>
        </Button>
        {cancel && state !== "busy" && <Button onClick={cancel}>{t("common.cancel")}</Button>}
      </div>
    </div>
  );
}

/** Sets a lock, changes its passphrase (`current` and `fresh`), or makes a new recovery key for it (`current` alone). */
export function SetLock({ current, fresh, done, cancel }: { current?: boolean; fresh?: boolean; done: () => void; cancel?: () => void }) {
  const { t } = useTranslation();
  const [passphrase, setPassphrase] = useState<string>();
  if (passphrase !== undefined) return <RecoveryStep passphrase={passphrase} done={done} cancel={cancel} />;
  return (
    <PassphraseForm
      known={current ? t("lock.current") : undefined}
      fresh={fresh}
      action={t("lock.next")}
      cancel={cancel}
      submit={async (typed) => {
        if (current && !(await opensWith(typed.known))) return t("lock.wrongPassphrase");
        setPassphrase(fresh ? typed.fresh : typed.known);
      }}
    />
  );
}
