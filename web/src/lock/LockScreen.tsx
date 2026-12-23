// SPDX-License-Identifier: AGPL-3.0-or-later
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Vaulted } from "../storage/sealed";
import { Logo } from "../ui/Logo";
import { useTitle } from "../ui/hooks";
import { DeleteEverything } from "./DeleteEverything";
import { PassphraseForm } from "./PassphraseForm";
import { SetLock } from "./SetLock";

/**
 * All there is while the app is locked. `open` gives null for a wrong passphrase; `start` takes the opened storage,
 * `enter` shows the app. Who came in by the recovery key has no passphrase any more and chooses one first.
 */
export function LockScreen({ open, start, enter }: { open: (typed: string) => Promise<Vaulted | null>; start: (storage: Vaulted, typed: string) => Promise<void>; enter: () => void }) {
  const { t } = useTranslation();
  const [recovered, setRecovered] = useState(false);
  const [lost, setLost] = useState(false);
  useTitle("");
  return (
    <main className="mx-auto grid min-h-dvh w-full max-w-sm content-center gap-6 px-6 py-10">
      <div className="grid justify-items-center gap-3 text-center">
        <Logo size={48} />
        <h1 className="font-display text-2xl font-black">{recovered ? t("lock.recoveredTitle") : t("lock.lockedTitle")}</h1>
        {recovered && <p className="text-ink2">{t("lock.recoveredText")}</p>}
      </div>
      {recovered ? (
        <SetLock fresh done={enter} />
      ) : (
        <PassphraseForm
          known={t("lock.either")}
          action={t("lock.open")}
          submit={async ({ known }) => {
            const storage = await open(known);
            if (!storage) return t("lock.wrong");
            await start(storage, known);
            if (storage.openedBy === "recovery") setRecovered(true);
            else enter();
          }}
        />
      )}
      {!recovered &&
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
