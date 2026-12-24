// SPDX-License-Identifier: AGPL-3.0-or-later
import { Fingerprint } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { isConnected, sharedRecovery, useConnection } from "../state/connection";
import type { Passkeys } from "../storage/database";
import type { PasskeyAnswer, Vaulted } from "../storage/sealed";
import { Button } from "../ui/controls";
import { Logo } from "../ui/Logo";
import { NewVersion } from "../ui/NewVersion";
import { useTitle } from "../ui/hooks";
import { DeleteEverything } from "./DeleteEverything";
import { askPasskey } from "./passkey";
import { useTrouble } from "./Passkeys";
import { PassphraseForm } from "./PassphraseForm";
import { SetLock } from "./SetLock";

/** Opens with one of the passkeys. The browser shows its own window for it, and only after this press. */
function WithPasskey({ passkeys: { salt, all }, open }: { passkeys: Passkeys; open: (answer: PasskeyAnswer) => Promise<boolean> }) {
  const { t } = useTranslation();
  const said = useTrouble();
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState<string>();
  const run = async () => {
    setBusy(true);
    setWrong(undefined);
    try {
      if (!(await open(await askPasskey(salt, all.filter((p) => p.slot))))) setWrong(t("passkey.wrong"));
    } catch (e) {
      setWrong(said(e));
    }
    setBusy(false);
  };
  return (
    <div className="grid gap-2">
      <Button autoFocus look="main" disabled={busy} onClick={() => void run()}>
        <Fingerprint size={18} />
        {busy ? t("lock.busy") : t("passkey.open")}
      </Button>
      {wrong && (
        <p role="alert" className="text-sm text-danger">
          {wrong}
        </p>
      )}
    </div>
  );
}

/**
 * All there is while the app is locked. `open` gives null for a wrong passphrase or passkey; `wants` says whether an app
 * that a passkey opened needs the passphrase as well; `start` takes the opened storage, `enter` shows the app. Who came
 * in by the recovery key has no passphrase any more and chooses one first.
 */
export function LockScreen({
  passkeys,
  open,
  wants,
  start,
  enter,
}: {
  passkeys?: Passkeys;
  open: (given: string | PasskeyAnswer) => Promise<Vaulted | null>;
  wants: (storage: Vaulted) => Promise<boolean>;
  start: (storage: Vaulted, typed?: string) => Promise<void>;
  enter: () => void;
}) {
  const { t } = useTranslation();
  const [recovered, setRecovered] = useState<"alone" | "shared">();
  const connected = useConnection(isConnected);
  const [lost, setLost] = useState(false);
  // Opened by a passkey, but the passphrase is needed once more.
  const [opened, setOpened] = useState<Vaulted>();
  const usable = passkeys?.all.some((p) => p.slot) ? passkeys : undefined;
  // Nothing locks by itself yet at this point, so an app left like this closes again.
  useEffect(() => {
    if (!opened) return;
    const left = setTimeout(() => window.location.reload(), 5 * 60_000);
    return () => clearTimeout(left);
  }, [opened]);
  const go = async (storage: Vaulted, typed?: string) => {
    await start(storage, typed);
    enter();
  };
  useTitle("");
  return (
    <main className="mx-auto grid min-h-dvh w-full max-w-sm content-center gap-6 px-6 py-10">
      {!recovered && <NewVersion />}
      <div className="grid justify-items-center gap-3 text-center">
        <Logo size={48} />
        <h1 className="font-display text-2xl font-black">{recovered ? t("lock.recoveredTitle") : t("lock.lockedTitle")}</h1>
        {recovered && <p className="text-ink2">{recovered === "shared" && connected ? t("lock.recoveredShared") : t("lock.recoveredText")}</p>}
      </div>
      {recovered ? (
        <SetLock fresh done={enter} />
      ) : opened ? (
        <PassphraseForm
          known={t("lock.current")}
          action={t("lock.open")}
          submit={async ({ known }) => {
            if (!(await opened.opens(known))) return t("lock.wrongPassphrase");
            await go(opened, known);
          }}
          cancel={() => void go(opened)}
          cancelLabel={t("common.later")}
        >
          <p className="text-sm text-ink2">{t("passkey.once")}</p>
        </PassphraseForm>
      ) : (
        <>
          {usable && (
            <WithPasskey
              passkeys={usable}
              open={async (answer) => {
                const storage = await open(answer);
                answer.secret.fill(0);
                if (!storage) return false;
                if (await wants(storage)) setOpened(storage);
                else await go(storage);
                return true;
              }}
            />
          )}
          <PassphraseForm
            second={usable !== undefined}
            known={t("lock.either")}
            action={t("lock.open")}
            submit={async ({ known }) => {
              const storage = await open(known);
              if (!storage) return t("lock.wrong");
              await start(storage, known);
              if (storage.openedBy === "recovery") setRecovered((await sharedRecovery()) === undefined ? "alone" : "shared");
              else enter();
            }}
          >
            {passkeys?.all.length && !usable ? <p className="text-sm text-ink2">{t("passkey.changed")}</p> : null}
          </PassphraseForm>
        </>
      )}
      {!recovered &&
        !opened &&
        (lost ? (
          <div className="grid gap-3">
            <p className="text-sm text-ink2">{t("lock.lostText")}</p>
            <DeleteEverything />
          </div>
        ) : (
          <button type="button" onClick={() => setLost(true)} className="min-h-11 justify-self-start text-sm text-ink2 underline underline-offset-4 hover:text-ink">
            {t("lock.lost")}
          </button>
        ))}
    </main>
  );
}
