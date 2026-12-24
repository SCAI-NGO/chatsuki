// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Home } from "hestia-client";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { loadServices, useWays } from "../net/ways";
import { homes, type HomeTrouble, homeTroubleOf, linkHome, unlinkHome, useConnection } from "../state/connection";
import { hostOf } from "../sync/server";
import { Confirmed } from "../ui/Confirmed";
import { Button, fieldLook, Labelled } from "../ui/controls";
import { SignIn } from "./SignIn";

/** The computers at home that make calls for Chatsuki, and the way to one more. */
export function Homes() {
  const { t } = useTranslation();
  const server = hostOf(useConnection((c) => c.server));
  const services = useWays((w) => w.services);
  const [all, setAll] = useState<readonly Home[]>([]);
  const [closed, setClosed] = useState<HomeTrouble>();
  const [code, setCode] = useState("");
  const [state, setState] = useState<"busy" | HomeTrouble>();
  const load = useCallback(
    () =>
      homes().then(
        (found) => {
          setAll(found);
          setClosed(undefined);
          return loadServices();
        },
        (e: unknown) => setClosed(homeTroubleOf(e)),
      ),
    [],
  );
  useEffect(() => {
    void load();
    // Somebody comes back from starting the program, or from their account.
    const back = () => document.visibilityState === "visible" && void load();
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [load]);

  const said: Record<HomeTrouble, string> = { wrong: t("devices.homeWrong"), offline: t("devices.homeOffline"), right: t("devices.homeRight"), off: t("devices.homeOff", { server }), unreachable: t("trouble.unreachable"), failed: t("devices.failed") };
  const run = async (work: () => Promise<unknown>) => {
    setState("busy");
    try {
      await work();
      setCode("");
      setState(undefined);
    } catch (e) {
      setState(homeTroubleOf(e));
    }
    await load();
  };
  const send = (e: FormEvent) => {
    e.preventDefault();
    if (code.trim() && state !== "busy") void run(() => linkHome(code.trim()));
  };

  if (closed === "off") return <p>{said.off}</p>;
  if (closed === "right")
    return (
      <>
        <p>{said.right}</p>
        <SignIn label={t("devices.signInAgain")} />
      </>
    );
  const wrong = state && state !== "busy" ? said[state] : closed && said[closed];
  return (
    <>
      <p>{t("devices.homeText", { server })}</p>
      <p>{t("devices.homeServicesText")}</p>
      {all.length > 0 && (
        <ul className="grid gap-3">
          {all.map((home) => {
            const here = services.filter((s) => s.way.home === home.id).map((s) => s.way.name);
            return (
              <li key={home.id} className="grid gap-2 rounded-xl p-4 ring-[1.5px] ring-inset ring-line">
                <span className="leading-snug">
                  <span className="font-semibold text-ink [overflow-wrap:anywhere]">{home.name}</span>
                  <small className="block text-sm">{!home.linked ? t("devices.homeUnlinked") : home.online ? t("devices.homeReady") : t("models.wayOffline")}</small>
                  {here.length > 0 && <small className="block text-sm [overflow-wrap:anywhere]">{t("devices.homeServices", { names: here.join(", ") })}</small>}
                </span>
                {home.linked && <Confirmed action={t("devices.homeRemove", { name: home.name })} question={t("devices.homeQuestion", { name: home.name })} why={t("devices.homeWhy")} confirm={t("devices.homeConfirm")} run={() => void run(() => unlinkHome(home.id))} />}
              </li>
            );
          })}
        </ul>
      )}
      <form onSubmit={send} className="grid gap-3">
        <Labelled label={t("devices.homeCode")} error={wrong}>
          {(ids) => <input {...ids} autoComplete="off" autoCapitalize="none" spellCheck={false} value={code} onChange={(e) => setCode(e.target.value)} className={`${fieldLook} h-11.5`} />}
        </Labelled>
        <Button type="submit" className="justify-self-start" disabled={!code.trim() || state === "busy"}>
          {state === "busy" ? t("lock.busy") : t("devices.homeLink")}
        </Button>
      </form>
    </>
  );
}
