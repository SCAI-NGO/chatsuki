// SPDX-License-Identifier: AGPL-3.0-or-later
import { QrCode as QrIcon, RefreshCw } from "lucide-react";
import { type FormEvent, type ReactNode, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { formatLocale } from "../i18n/i18n";
import { PassphraseForm } from "../lock/PassphraseForm";
import { CopyButton, RecoveryKey } from "../lock/RecoveryKey";
import { changeRecovery, connect, deviceLink, disconnect, proceed, type Question, removeOthers, sharedRecovery, shortestConnected, syncAgain, useConnection } from "../state/connection";
import { opensWith } from "../state/vault";
import type { SyncState } from "../sync/runner";
import { hostOf } from "../sync/server";
import { Block } from "../ui/Block";
import { Confirmed } from "../ui/Confirmed";
import { Button, buttonLook, fieldLook, Labelled } from "../ui/controls";
import { QrCode } from "../ui/QrCode";

const Frame = ({ children }: { children: ReactNode }) => <div className="grid gap-3 rounded-xl p-4 ring-[1.5px] ring-inset ring-line">{children}</div>;
const Wrong = ({ children }: { children: ReactNode }) => (
  <p role="alert" className="text-danger">
    {children}
  </p>
);

function SignIn({ label }: { label: string }) {
  const { t } = useTranslation();
  const [state, setState] = useState<"busy" | "failed">();
  const go = async () => {
    setState("busy");
    try {
      await connect();
    } catch (e) {
      console.warn(e);
      setState("failed");
    }
  };
  return (
    <>
      {state === "failed" && <Wrong>{t("devices.unreachable")}</Wrong>}
      <Button look="main" className="justify-self-start" disabled={state === "busy"} onClick={() => void go()}>
        {state === "busy" ? t("lock.busy") : label}
      </Button>
    </>
  );
}

function CodeForm({ wrong }: { wrong: boolean }) {
  const { t } = useTranslation();
  const [code, setCode] = useState("");
  const send = (e: FormEvent) => {
    e.preventDefault();
    if (code.trim()) void proceed({ code });
  };
  return (
    <form onSubmit={send} className="grid gap-4">
      <p>{t("devices.codeText")}</p>
      <Labelled label={t("devices.code")} error={wrong ? t("devices.codeWrong") : undefined}>
        {(ids) => <input {...ids} autoFocus autoComplete="off" autoCapitalize="none" spellCheck={false} value={code} onChange={(e) => setCode(e.target.value)} className={`${fieldLook} h-11.5`} />}
      </Labelled>
      <Button type="submit" look="main" className="justify-self-start" disabled={!code.trim()}>
        {t("lock.next")}
      </Button>
    </form>
  );
}

/** What is still to be done before this device belongs to the others. */
function Asked({ question }: { question: Question }) {
  const { t } = useTranslation();
  switch (question.ask) {
    case "wait":
      return <p role="status">{t("lock.busy")}</p>;
    case "passphrase":
      return (
        <PassphraseForm
          fresh
          least={shortestConnected}
          action={t("lock.next")}
          submit={async ({ fresh }) => {
            void proceed({ passphrase: fresh });
            return undefined;
          }}
        >
          <p className="text-sm">{t("devices.passphraseText")}</p>
        </PassphraseForm>
      );
    case "code":
      return <CodeForm wrong={question.wrong} />;
    case "own":
      return (
        <>
          <p>{t("devices.ownText")}</p>
          <div className="flex flex-wrap gap-2">
            <Button look="main" onClick={() => void proceed({ own: "add" })}>
              {t("devices.ownAdd")}
            </Button>
            <Link to="/settings/backup" className={buttonLook("quiet")}>
              {t("devices.ownBackup")}
            </Link>
            <Confirmed action={t("devices.ownDrop")} question={t("devices.ownQuestion")} why={t("devices.ownWhy")} run={() => void proceed({ own: "drop" })} />
          </div>
        </>
      );
    case "saved":
      return (
        <>
          <h3 className="font-semibold text-ink">{t("lock.recoveryTitle")}</h3>
          <p>{t("devices.recoveryText")}</p>
          <RecoveryKey written={question.key} />
          <div className="flex flex-wrap gap-2">
            <Button look="main" onClick={() => void proceed({ saved: true })}>
              {t("lock.recoverySaved")}
            </Button>
            <CopyButton text={question.key} />
          </div>
        </>
      );
    case "again":
      return question.problem === "signedOut" ? (
        <>
          <Wrong>{t("devices.signedOut")}</Wrong>
          <SignIn label={t("devices.signInAgain")} />
        </>
      ) : (
        <>
          <Wrong>{question.problem === "unreachable" ? t("devices.unreachable") : t("devices.failed")}</Wrong>
          <Button look="main" className="justify-self-start" onClick={() => void proceed()}>
            {t("start.again")}
          </Button>
        </>
      );
  }
}

function Status({ sync }: { sync: SyncState }) {
  const { t } = useTranslation();
  if (sync.kind === "stopped" && sync.problem === "signedOut")
    return (
      <>
        <Wrong>{t("devices.signedOut")}</Wrong>
        <SignIn label={t("devices.signInAgain")} />
      </>
    );
  const said = {
    elsewhere: () => t("devices.elsewhere"),
    working: () => t("devices.working"),
    synced: () => t("devices.synced"),
    stopped: () => (sync.kind !== "stopped" ? "" : sync.problem === "unreachable" ? t("devices.unreachable") : sync.problem === "full" ? t("devices.full") : sync.problem === "refused" ? t("devices.refused") : t("devices.failed")),
  }[sync.kind]();
  return (
    <>
      <p role={sync.kind === "stopped" ? "alert" : "status"} className={sync.kind === "stopped" ? "text-danger" : ""}>
        {said}
      </p>
      {sync.kind === "synced" && sync.tooLarge.length > 0 && <Wrong>{t("devices.tooLarge")}</Wrong>}
      {sync.kind === "stopped" && (
        <Button className="justify-self-start" onClick={syncAgain}>
          <RefreshCw size={18} />
          {t("start.again")}
        </Button>
      )}
    </>
  );
}

type Shown = Awaited<ReturnType<typeof deviceLink>>;

/** A code for one more device, until it is used, has run out, or the page is left. */
function AddDevice() {
  const { t } = useTranslation();
  const [shown, setShown] = useState<Shown>();
  const [state, setState] = useState<"busy" | "failed" | "used" | "over">();
  useEffect(() => {
    if (!shown) return;
    const look = setInterval(() => {
      const end = (how: "used" | "over") => {
        setShown(undefined);
        setState(how);
      };
      if (Date.now() >= shown.expiresAt * 1000) end("over");
      else if (document.visibilityState === "visible") void shown.used().then((used) => used && end("used"), () => {});
    }, 3_000);
    return () => {
      clearInterval(look);
      // Nobody is to come in with a code that isn't looked at any more. If it was used, there is nothing to take back.
      void shown.cancel().catch(() => {});
    };
  }, [shown]);
  const show = async () => {
    setState("busy");
    try {
      setShown(await deviceLink());
      setState(undefined);
    } catch (e) {
      console.warn(e);
      setState("failed");
    }
  };
  return (
    <>
      <p>{t("devices.addText")}</p>
      {state === "failed" && <Wrong>{t("devices.unreachable")}</Wrong>}
      {(state === "used" || state === "over") && <p role="status">{state === "used" ? t("devices.used") : t("devices.over")}</p>}
      {shown ? (
        <Frame>
          <QrCode text={shown.link} label={t("devices.qr")} />
          <p>{t("devices.linkText", { time: new Intl.DateTimeFormat(formatLocale(), { timeStyle: "short" }).format(shown.expiresAt * 1000) })}</p>
          <div className="flex flex-wrap gap-2">
            <CopyButton text={shown.link} label={t("devices.copyLink")} />
            <Button onClick={() => setShown(undefined)}>{t("common.cancel")}</Button>
          </div>
        </Frame>
      ) : (
        <Button className="justify-self-start" disabled={state === "busy"} onClick={() => void show()}>
          <QrIcon size={18} />
          {state === "busy" ? t("lock.busy") : t("devices.show")}
        </Button>
      )}
    </>
  );
}

/** Something that takes the passphrase first and then shows the recovery key. */
function KeyAfter({ action, danger, text, why, get }: { action: string; danger?: boolean; text: string; why?: string; get: (passphrase: string) => Promise<string | undefined> }) {
  const { t } = useTranslation();
  const [asking, setAsking] = useState(false);
  const [key, setKey] = useState<string>();
  const close = () => {
    setAsking(false);
    setKey(undefined);
  };
  return (
    <>
      <p>{text}</p>
      {!asking ? (
        <Button look={danger ? "danger" : "quiet"} className="justify-self-start" onClick={() => setAsking(true)}>
          {action}
        </Button>
      ) : key === undefined ? (
        <Frame>
          <PassphraseForm
            known={t("lock.current")}
            action={action}
            danger={danger}
            cancel={close}
            submit={async ({ known }) => {
              if (!(await opensWith(known))) return t("lock.wrongPassphrase");
              setKey(await get(known));
              return undefined;
            }}
          >
            {why && <p className="text-sm">{why}</p>}
          </PassphraseForm>
        </Frame>
      ) : (
        <Frame>
          <p>{t("devices.recoveryText")}</p>
          <RecoveryKey written={key} />
          <div className="flex flex-wrap gap-2">
            <Button look="main" onClick={close}>
              {t("lock.recoverySaved")}
            </Button>
            <CopyButton text={key} />
          </div>
        </Frame>
      )}
    </>
  );
}

const Disconnect = ({ action }: { action: string }) => {
  const { t } = useTranslation();
  return <Confirmed action={action} question={t("devices.offQuestion")} why={t("devices.offText")} confirm={action} run={() => void disconnect()} />;
};

/** The same data on several devices: connecting this one, letting others in, and shutting lost ones out. */
export function Devices() {
  const { t } = useTranslation();
  const { state, server, news, invited } = useConnection();
  const host = hostOf(server);
  if (state.kind === "none") return <p className="text-ink2">{t("devices.none")}</p>;
  const said = news && { declined: t("devices.declined"), failed: t("devices.signInFailed"), stranger: t("devices.stranger"), moved: t("devices.moved") }[news];
  if (news === "moved")
    return (
      <Block title={t("settings.devices")}>
        <Wrong>{said}</Wrong>
        <Disconnect action={t("devices.off")} />
      </Block>
    );
  return (
    <>
      {said && (
        <div className="text-ink2">
          <Wrong>{said}</Wrong>
        </div>
      )}
      {state.kind === "off" && (
        <Block title={t("devices.connect")}>
          <p>{invited ? t("devices.invited", { server: host }) : t("devices.text", { server: host })}</p>
          <SignIn label={t("devices.signIn")} />
        </Block>
      )}
      {state.kind === "arriving" && (
        <>
          <Block title={t("devices.connect")}>
            <Frame>
              <Asked key={state.question.ask} question={state.question} />
            </Frame>
          </Block>
          {state.question.ask !== "wait" && (
            <div>
              <Disconnect action={t("devices.stop")} />
            </div>
          )}
        </>
      )}
      {state.kind === "on" && (
        <>
          <Block title={t("devices.connected")}>
            <p>
              {t("devices.account")}{" "}
              <a href={server} target="_blank" rel="noreferrer" className="text-ink underline underline-offset-4">
                {host}
              </a>
            </p>
            <Status sync={state.sync} />
          </Block>
          <Block title={t("devices.add")}>
            <AddDevice />
          </Block>
          <Block title={t("lock.recoveryTitle")}>
            <KeyAfter action={t("devices.showKey")} text={t("devices.keyText")} get={async (passphrase) => (await sharedRecovery()) ?? changeRecovery(passphrase)} />
          </Block>
          <Block title={t("devices.lost")}>
            <KeyAfter action={t("devices.lostAction")} danger text={t("devices.lostText")} why={t("devices.lostWhy")} get={removeOthers} />
          </Block>
          <Block title={t("devices.offTitle")}>
            <p>{t("devices.offText")}</p>
            <Disconnect action={t("devices.off")} />
          </Block>
        </>
      )}
    </>
  );
}
