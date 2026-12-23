// SPDX-License-Identifier: AGPL-3.0-or-later
import { FileDown, FileUp } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { formatLocale } from "../i18n/i18n";
import { PassphraseForm } from "../lock/PassphraseForm";
import { isConnected, useConnection } from "../state/connection";
import { useData } from "../state/data";
import { useNotes } from "../state/notes";
import { makeBackup, restoreBackup, useVault } from "../state/vault";
import { openBackup, type OpenedBackup } from "../storage/sealed";
import { SealError } from "@chatsuki/crypto";
import { Block } from "../ui/Block";
import { Button } from "../ui/controls";

const dateAndTime = (at: number) => new Intl.DateTimeFormat(formatLocale(), { dateStyle: "long", timeStyle: "short" }).format(at);

function download(file: Blob): void {
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  const now = new Date();
  const two = (n: number) => String(n).padStart(2, "0");
  link.download = `chatsuki-${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}.chatsuki`;
  link.click();
  // The browser has to have read it before the address goes.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function Save() {
  const { t } = useTranslation();
  const { locked, madeAt } = useVault();
  const [asking, setAsking] = useState(false);
  const [state, setState] = useState<"busy" | "failed">();
  const save = async (passphrase?: string) => {
    download(await makeBackup(passphrase));
    setAsking(false);
  };
  const saveLocked = async () => {
    setState("busy");
    try {
      await save();
      setState(undefined);
    } catch (e) {
      console.warn(e);
      setState("failed");
    }
  };
  return (
    <>
      <p>{locked ? t("backup.saveLocked") : t("backup.saveOpen")}</p>
      <p role="status">{madeAt > 0 ? t("backup.last", { date: dateAndTime(madeAt) }) : t("backup.never")}</p>
      {state === "failed" && (
        <p role="alert" className="text-danger">
          {t("lock.failed")}
        </p>
      )}
      {asking && !locked ? (
        <div className="rounded-xl p-4 ring-[1.5px] ring-inset ring-line">
          <PassphraseForm
            fresh
            action={t("backup.save")}
            cancel={() => setAsking(false)}
            submit={async ({ fresh }) => {
              await save(fresh);
              return undefined;
            }}
          >
            <p className="text-sm text-ink2">{t("backup.passphraseText")}</p>
          </PassphraseForm>
        </div>
      ) : (
        <Button className="justify-self-start" disabled={state === "busy"} onClick={() => (locked ? void saveLocked() : setAsking(true))}>
          <FileDown size={18} />
          {t("backup.save")}
        </Button>
      )}
    </>
  );
}

function Restore() {
  const { t } = useTranslation();
  const input = useRef<HTMLInputElement>(null);
  const nobody = useData((d) => d.personas.length === 0);
  const connected = useConnection(isConnected);
  const empty = useNotes((d) => d.vaults.length === 0) && nobody;
  const [file, setFile] = useState<File>();
  const [opened, setOpened] = useState<OpenedBackup>();
  const [state, setState] = useState<"unreadable" | "busy" | "failed">();
  const close = () => {
    setFile(undefined);
    setOpened(undefined);
    setState(undefined);
  };
  const restore = async (from: OpenedBackup) => {
    setState("busy");
    try {
      await restoreBackup(from);
    } catch (e) {
      console.warn(e);
      setState("failed");
    }
  };
  return (
    <>
      <p>{t("backup.restoreText")}</p>
      {connected && <p id="restore-not">{t("backup.connected")}</p>}
      {(state === "unreadable" || state === "failed") && (
        <p role="alert" className="text-danger">
          {state === "failed" ? t("lock.failed") : t("backup.unreadable")}
        </p>
      )}
      {!file && (
        <Button className="justify-self-start" disabled={connected} aria-describedby={connected ? "restore-not" : undefined} onClick={() => input.current!.click()}>
          <FileUp size={18} />
          {t("backup.choose")}
        </Button>
      )}
      <input
        ref={input}
        type="file"
        hidden
        data-testid="backup"
        onChange={(e) => {
          close();
          setFile(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      {file && !opened && (
        <div className="grid gap-3 rounded-xl p-4 ring-[1.5px] ring-inset ring-line">
          <b className="font-semibold break-words text-ink">{file.name}</b>
          <PassphraseForm
            known={t("lock.either")}
            action={t("lock.open")}
            cancel={close}
            submit={async ({ known }) => {
              try {
                const backup = await openBackup(file, known);
                if (!backup) return t("lock.wrong");
                setOpened(backup);
              } catch (e) {
                if (!(e instanceof SealError)) throw e;
                close();
                setState("unreadable");
              }
              return undefined;
            }}
          >
            <p className="text-sm text-ink2">{t("backup.thenText")}</p>
          </PassphraseForm>
        </div>
      )}
      {opened && (
        <div role="alertdialog" aria-labelledby="restore-question" aria-describedby="restore-why" className={`rounded-xl p-4 ring-[1.5px] ring-inset ${empty ? "ring-line" : "ring-danger"}`}>
          <b id="restore-question" className="block text-ink">
            {t("backup.question", { date: dateAndTime(opened.madeAt) })}
          </b>
          <p id="restore-why" className="pb-3">
            {empty ? t("backup.questionEmpty") : t("backup.questionText")}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button autoFocus disabled={state === "busy"} onClick={close}>
              {t("common.cancel")}
            </Button>
            <Button look={empty ? "main" : "danger"} disabled={state === "busy"} onClick={() => void restore(opened)}>
              {empty ? t("backup.restore") : t("backup.replace")}
            </Button>
          </div>
        </div>
      )}
    </>
  );
}

export function Backup() {
  const { t } = useTranslation();
  const connected = useConnection(isConnected);
  // Unknown until the browser has answered; some can't.
  const [persistent, setPersistent] = useState<boolean>();
  useEffect(() => {
    navigator.storage?.persisted?.().then(setPersistent, () => {});
  }, []);
  return (
    <>
      <Block title={t("backup.saveTitle")}>
        <Save />
      </Block>
      <Block title={t("backup.restoreTitle")}>
        <Restore />
      </Block>
      <Block title={t("privacy.lossTitle")}>
        <p>{connected ? t("privacy.lossConnected") : t("privacy.loss")}</p>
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
