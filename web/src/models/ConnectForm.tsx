// SPDX-License-Identifier: AGPL-3.0-or-later
import { addressSpace, serviceAt, type ServiceId, serviceIds, services, tidyAddress } from "@chatsuki/models";
import { type FormEvent, useState } from "react";
import { useTranslation } from "react-i18next";
import { direct, type HomeService, type Way } from "../net/ways";
import { connect, type Failure } from "../state/models";
import { Button, fieldLook, Labelled, Switch } from "../ui/controls";
import { placeOf, Places, useHomeServices } from "./Places";
import { type Connection, nameOf } from "./records";
import { Trouble } from "./Trouble";
import { WayChoice } from "./WayChoice";

const exampleAddress = "localhost:11434";

const abouts = { openrouter: "models.aboutOpenrouter", "nano-gpt": "models.aboutNanogpt", tensorx: "models.aboutTensorx", ollamacloud: "models.aboutOllamacloud" } as const;

/** Connects a model server by its address alone; what runs there is found out. A service needs only its key, and one at home nothing. `known` may get another key. */
export function ConnectForm({ known, done }: { known?: Connection; done?: () => void }) {
  const { t } = useTranslation();
  const [typed, setTyped] = useState(known?.address ?? "");
  const [key, setKey] = useState("");
  const [chosen, setWay] = useState<Way>(known?.way ?? direct);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Failure>();
  const [place, setPlace] = useState<ServiceId | null>(null);
  const [home, setHome] = useState<HomeService>();
  const atHome = useHomeServices("llm");
  const [keepsNothing, setKeepsNothing] = useState(true);
  const way = home?.way ?? chosen;
  const address = home?.address ?? (place ? services[place].address : tidyAddress(typed));
  // Also one that somebody typed the address of.
  const service = place ?? serviceAt(address ?? "");
  const open = address?.startsWith("http:") && !addressSpace(address);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFailure(undefined);
    const made = await connect(address ?? typed, key, way, known ? {} : { keepsNothing });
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
        <Places
          label={t("models.where")}
          places={[...atHome.map((s) => ({ id: placeOf(s), name: nameOf(s) })), ...serviceIds.map((id) => ({ id, name: services[id].name })), { id: "", name: t("models.otherServer") }]}
          value={home ? placeOf(home) : (place ?? "")}
          change={(to) => {
            setHome(atHome.find((s) => placeOf(s) === to));
            setPlace(serviceIds.find((id) => id === to) ?? null);
            setFailure(undefined);
          }}
        />
      )}
      {!known && !place && !home && (
        <Labelled label={t("models.address")} hint={open ? t("models.addressOpen") : t("models.addressText")}>
          {(ids) => <input {...ids} type="text" inputMode="url" autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder={exampleAddress} value={typed} onChange={(e) => setTyped(e.target.value)} className={`${fieldLook} h-11`} />}
        </Labelled>
      )}
      {!known && service && <p className="text-[0.9375rem] leading-snug text-ink2">{t(abouts[service])}</p>}
      <Labelled label={t("models.key")} hint={service ? undefined : t("models.keyText")}>
        {(ids) => <input {...ids} type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} className={`${fieldLook} h-11`} />}
      </Labelled>
      {service && (
        <a href={services[service].keys} target="_blank" rel="noopener noreferrer" className="justify-self-start text-sm text-ink2 underline underline-offset-4 hover:text-ink">
          {t("voice.getKey", { name: services[service].name })}
        </a>
      )}
      {!known && service === "openrouter" && <Switch label={t("models.keepsNothing")} hint={t("models.keepsNothingText")} on={keepsNothing} change={setKeepsNothing} />}
      {service && services[service].closed && way.by === "direct" && !failure && <p className="text-sm leading-snug text-ink2">{t("models.closed", { name: services[service].name })}</p>}
      {!known && <WayChoice way={way} change={setWay} address={address} />}
      {failure && <Trouble failure={failure} address={address} way={way} />}
      <Button type="submit" look="main" className="justify-self-start" disabled={busy || !(place || home || typed.trim()) || Boolean(service && !key.trim())}>
        {busy ? t("models.connecting") : t("models.connect")}
      </Button>
    </form>
  );
}
