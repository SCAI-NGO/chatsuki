// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Bytes } from "@chatsuki/crypto";
import { Fingerprint } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { dayAndTime } from "../chats/time";
import { addPasskey, dropPasskey, opensWith, passkeysHere, useVault } from "../state/vault";
import { Question } from "../ui/Confirmed";
import { Button } from "../ui/controls";
import { askPasskey, canUsePasskeys, forgetPasskey, makePasskey, PasskeyError } from "./passkey";
import { PassphraseForm } from "./PassphraseForm";

/** What to say when a passkey gave nothing. */
export function useTrouble(): (e: unknown) => string {
  const { t } = useTranslation();
  return (e) => {
    if (e instanceof PasskeyError) return e.trouble === "noKey" ? t("passkey.noKey") : e.trouble === "known" ? t("passkey.known") : t("passkey.none");
    console.warn(e);
    return t("lock.failed");
  };
}

type Made = Awaited<ReturnType<typeof makePasskey>> & { salt: Bytes };

/**
 * Makes a passkey, or confirms those there are after the lock changed. The browser asks only right after a press, and
 * checking the passphrase takes too long for that: so this is a step of its own.
 */
function PasskeyStep({ passphrase, confirm, done, cancel }: { passphrase: string; confirm?: boolean; done: () => void; cancel: () => void }) {
  const { t } = useTranslation();
  const said = useTrouble();
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState<string>();
  // Made, but its secret didn't come yet: pressing again asks for it instead of making another one.
  const [made, setMade] = useState<Made>();
  const run = async () => {
    setBusy(true);
    setWrong(undefined);
    try {
      const { salt, all } = await passkeysHere();
      let answer;
      if (confirm) answer = await askPasskey(salt, all.filter((p) => !p.slot));
      else {
        const fresh = made ?? { ...(await makePasskey(t("passkey.name", { when: dayAndTime(Date.now()) }), salt, all)), salt };
        setMade(fresh);
        // Another tab may have made the first passkey meanwhile, and with it the salt.
        const secret = fresh.salt.join() === salt.join() ? fresh.secret : undefined;
        answer = { id: fresh.id, transports: fresh.transports, secret: secret ?? (await askPasskey(salt, [fresh])).secret };
      }
      await addPasskey(passphrase, salt, answer);
      setMade(undefined);
      if (!confirm || !(await passkeysHere()).all.some((p) => !p.slot)) return done();
    } catch (e) {
      setWrong(said(e));
    }
    setBusy(false);
  };
  return (
    <div className="grid gap-3">
      <p className="text-ink2">{confirm ? t("passkey.confirmText") : t("passkey.makeText")}</p>
      {wrong && (
        <p role="alert" className="text-sm text-danger">
          {wrong}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button autoFocus look="main" disabled={busy} onClick={() => void run()}>
          <Fingerprint size={18} />
          {busy ? t("lock.busy") : confirm ? t("passkey.confirm") : t("passkey.make")}
        </Button>
        <Button
          disabled={busy}
          onClick={() => {
            if (made) forgetPasskey(made.id);
            cancel();
          }}
        >
          {confirm ? t("common.later") : t("common.cancel")}
        </Button>
      </div>
    </div>
  );
}

/** After the lock changed, while its passphrase is still at hand. */
export const ConfirmPasskeys = ({ passphrase, done }: { passphrase: string; done: () => void }) => <PasskeyStep confirm passphrase={passphrase} done={done} cancel={done} />;

/** The passkeys that open this app here: one more, or one less. */
export function Passkeys() {
  const { t } = useTranslation();
  const { locked, passkeys } = useVault();
  const [able, setAble] = useState(true);
  const [task, setTask] = useState<{ confirm: boolean; passphrase?: string }>();
  const [removing, setRemoving] = useState<number>();
  useEffect(() => void canUsePasskeys().then(setAble), []);
  const close = () => setTask(undefined);
  const why = !able ? t("passkey.unable") : !locked ? t("passkey.needsLock") : undefined;
  const waiting = locked && passkeys.some((p) => !p.slot);
  return (
    <div className="grid gap-3 pt-3">
      <h3 className="font-semibold text-ink">{t("passkey.title")}</h3>
      <p>{t("passkey.text")}</p>
      {passkeys.length > 0 && (
        <ul className="grid gap-3">
          {passkeys.map((p, i) => {
            const label = t("passkey.of", { when: dayAndTime(p.addedAt) });
            return (
              <li key={p.id.join()}>
                {removing === i ? (
                  <Question
                    question={t("passkey.question")}
                    why={t("passkey.why")}
                    confirm={t("passkey.remove")}
                    cancel={() => setRemoving(undefined)}
                    run={() => {
                      setRemoving(undefined);
                      void dropPasskey(p.id);
                    }}
                  />
                ) : (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="min-w-0 flex-1">
                      <span className="block text-ink">{label}</span>
                      {!p.slot && <span className="block text-sm">{t("passkey.waits")}</span>}
                    </span>
                    <Button aria-label={`${t("passkey.remove")}: ${label}`} onClick={() => setRemoving(i)}>
                      {t("passkey.remove")}
                    </Button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {task === undefined ? (
        <>
          <div className="flex flex-wrap gap-2">
            {waiting && <Button onClick={() => setTask({ confirm: true })}>{t("passkey.confirm")}</Button>}
            <Button disabled={why !== undefined} aria-describedby={why ? "passkey-why" : undefined} onClick={() => setTask({ confirm: false })}>
              {t("passkey.add")}
            </Button>
          </div>
          {why && (
            <p id="passkey-why" className="text-sm">
              {why}
            </p>
          )}
        </>
      ) : (
        <div className="rounded-xl p-4 ring-[1.5px] ring-inset ring-line">
          {task.passphrase === undefined ? (
            <PassphraseForm
              known={t("lock.current")}
              action={t("lock.next")}
              cancel={close}
              submit={async ({ known }) => {
                if (!(await opensWith(known))) return t("lock.wrongPassphrase");
                setTask({ ...task, passphrase: known });
                return undefined;
              }}
            />
          ) : (
            <PasskeyStep confirm={task.confirm} passphrase={task.passphrase} done={close} cancel={close} />
          )}
        </div>
      )}
    </div>
  );
}
