// SPDX-License-Identifier: AGPL-3.0-or-later
import { isService } from "@chatsuki/models";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ConnectForm } from "../models/ConnectForm";
import { CheckState, Offers } from "../models/ModelList";
import { type Connection, nameOf, shortModel } from "../models/records";
import { Trouble } from "../models/Trouble";
import { WayChoice } from "../models/WayChoice";
import { EyesChoice, useEyes } from "../pictures/EyesChoice";
import type { Way } from "../net/ways";
import { changeConnection, chooseUsual, chooseWay, disconnect, type Failure, useModels } from "../state/models";
import { Block } from "../ui/Block";
import { Confirmed } from "../ui/Confirmed";
import { Button, Switch } from "../ui/controls";

const kinds = { ollama: "Ollama", llamacpp: "llama.cpp", vllm: "vLLM", openai: "OpenAI API" };
const hostOf = (address: string) => new URL(address).host;

function Connected({ connection }: { connection: Connection }) {
  const { t } = useTranslation();
  const usual = useModels((m) => m.usual);
  const [open, setOpen] = useState(false);
  const [closed, setClosed] = useState<{ way: Way; failure: Failure }>();
  const take = async (way: Way) => {
    const failure = await chooseWay(connection.id, way);
    setClosed(failure && { way, failure });
  };
  const name = nameOf(connection);
  return (
    <section aria-label={name} className="rounded-2xl p-4 ring-[1.5px] ring-line">
      <h3 className="font-semibold [overflow-wrap:anywhere]">{name}</h3>
      <p className="pb-2 text-sm text-ink3">{isService(connection.kind) ? hostOf(connection.address) : kinds[connection.kind]}</p>
      <div className="text-ink">
        <Offers connection={connection} chosen={usual} choose={(m) => void chooseUsual(m)} />
      </div>
      {usual?.connection === connection.id && (
        <div className="pt-2">
          <CheckState model={usual} />
        </div>
      )}
      <Button className="mt-3" aria-expanded={open} onClick={() => setOpen(!open)}>
        {t("models.more")}
      </Button>
      {open && (
        <div className="grid gap-4 pt-3">
          {!isService(connection.kind) && <Switch label={t("models.own")} hint={t("models.ownText")} on={connection.own} change={(own) => void changeConnection(connection.id, { own })} />}
          {connection.kind === "openrouter" && <Switch label={t("models.keepsNothing")} hint={t("models.keepsNothingText")} on={connection.keepsNothing} change={(keepsNothing) => void changeConnection(connection.id, { keepsNothing })} />}
          <WayChoice way={connection.way} change={(way) => void take(way)} address={connection.address} />
          {closed && <Trouble failure={closed.failure} address={connection.address} way={closed.way} />}
          <ConnectForm known={connection} done={() => setOpen(false)} />
          <Confirmed action={t("models.remove")} question={t("models.removeQuestion", { name })} why={t("models.removeText")} run={() => void disconnect(connection.id)} />
        </div>
      )}
    </section>
  );
}

export function Models() {
  const { t } = useTranslation();
  const connections = useModels((m) => m.connections);
  const eyes = useEyes();
  const [adding, setAdding] = useState(false);
  return (
    <>
      <p className="text-ink2">{t("models.text")}</p>
      {connections.length > 0 && (
        <Block title={t("models.usual")}>
          <p>{t("models.usualText")}</p>
          {connections.map((c) => (
            <Connected key={c.id} connection={c} />
          ))}
        </Block>
      )}
      {connections.length > 0 && (
        <Block title={t("models.eyes")}>
          <p>{t("models.eyesText")}</p>
          <p className="text-ink">{eyes ? shortModel(eyes.model) : t("models.eyesNone")}</p>
          <EyesChoice />
        </Block>
      )}
      {connections.length === 0 || adding ? (
        <Block title={t("models.new")}>
          <ConnectForm done={() => setAdding(false)} />
        </Block>
      ) : (
        <Button className="justify-self-start" onClick={() => setAdding(true)}>
          {t("models.new")}
        </Button>
      )}
    </>
  );
}
