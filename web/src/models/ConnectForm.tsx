// SPDX-License-Identifier: AGPL-3.0-or-later
import { addressSpace, tidyAddress } from "@chatsuki/models";
import { type FormEvent, useState } from "react";
import { useTranslation } from "react-i18next";
import { direct, type Way } from "../net/ways";
import { connect, type Failure } from "../state/models";
import { Button, fieldLook, Labelled } from "../ui/controls";
import type { Connection } from "./records";
import { Trouble } from "./Trouble";
import { WayChoice } from "./WayChoice";

const exampleAddress = "localhost:11434";

/** Connects a model server by its address alone; what runs there is found out. `known` may get another key. */
export function ConnectForm({ known, done }: { known?: Connection; done?: () => void }) {
  const { t } = useTranslation();
  const [typed, setTyped] = useState(known?.address ?? "");
  const [key, setKey] = useState("");
  const [way, setWay] = useState<Way>(known?.way ?? direct);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Failure>();
  const address = tidyAddress(typed);
  const open = address?.startsWith("http:") && !addressSpace(address);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFailure(undefined);
    const made = await connect(typed, key, known?.way ?? way);
    setBusy(false);
    if ("trouble" in made) {
      setFailure(made);
      return;
    }
    setTyped("");
    setKey("");
    done?.();
  };
  return (
    <form onSubmit={(e) => void submit(e)} className="grid gap-4 text-left text-ink">
      {!known && (
        <Labelled label={t("models.address")} hint={open ? t("models.addressOpen") : t("models.addressText")}>
          {(ids) => <input {...ids} type="text" inputMode="url" autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder={exampleAddress} value={typed} onChange={(e) => setTyped(e.target.value)} className={`${fieldLook} h-11`} />}
        </Labelled>
      )}
      <Labelled label={t("models.key")} hint={t("models.keyText")}>
        {(ids) => <input {...ids} type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} className={`${fieldLook} h-11`} />}
      </Labelled>
      {!known && <WayChoice way={way} change={setWay} address={address} />}
      {failure && <Trouble failure={failure} address={address} way={known?.way ?? way} />}
      <Button type="submit" look="main" className="justify-self-start" disabled={busy || !typed.trim()}>
        {busy ? t("models.connecting") : t("models.connect")}
      </Button>
    </form>
  );
}
