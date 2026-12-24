// SPDX-License-Identifier: AGPL-3.0-or-later
import { type WebServiceId, webServiceIds, webServices } from "@chatsuki/tools";
import { type FormEvent, useState } from "react";
import { useTranslation } from "react-i18next";
import { AllowAt } from "../models/Trouble";
import { WayChoice } from "../models/WayChoice";
import { direct, useWays, type Way } from "../net/ways";
import { changePersona } from "../state/data";
import type { Failure } from "../state/models";
import { useShownPersonas } from "../state/privacy";
import { withTool } from "../tools/toolbox";
import { chooseSearcher, connectWeb, disconnectWeb, useSearchers, useSharedKey, useWeb } from "../tools/web/services";
import { Block } from "../ui/Block";
import { Confirmed } from "../ui/Confirmed";
import { Button, fieldLook, Labelled, Switch } from "../ui/controls";
import { Expert } from "./Expert";
import { McpServers } from "./McpServers";

/** Why something with a service didn't work. `closed`: what may be wrong where it gives no answer at all. */
export function ToolTrouble({ failure: { trouble, detail }, way, closed }: { failure: Failure; way: Way; closed: string }) {
  const { t } = useTranslation();
  const ways = useWays((w) => w.offered.length > 0);
  const lost = trouble === "unreachable";
  const known = trouble === "key" || trouble === "busy" || trouble === "away" || trouble === "forbidden";
  return (
    <div role="alert" className="grid min-w-0 gap-1.5 text-[0.9375rem] leading-snug text-ink2">
      <p>
        <b className="text-danger">{t(trouble === "unsaved" ? "voice.trouble.unsaved" : trouble === "stranger" ? "voice.trouble.stranger" : `trouble.${trouble}`)}</b>{" "}
        {trouble === "unsaved" ? t("voice.trouble.unsavedWhy") : lost && way.by === "direct" ? (ways ? t("trouble.otherWay") : closed) : known && t(`trouble.${trouble}Why`)}
      </p>
      {trouble === "forbidden" && <AllowAt way={way} />}
      {detail && <p className="rounded-lg bg-soft px-3 py-2 text-sm [overflow-wrap:anywhere]">{detail}</p>}
    </div>
  );
}

function WebForm({ service, done }: { service: WebServiceId; done: () => void }) {
  const { t } = useTranslation();
  const { name, address, keys } = webServices[service];
  const before = useWeb((w) => w.keys.get(service));
  const shared = useSharedKey(service);
  const offered = useWays((w) => w.offered);
  const [key, setKey] = useState("");
  const [chosen, setChosen] = useState(before?.way);
  // These services don't let web pages in: where there is somebody to pass it on, that is what works.
  const way = chosen ?? offered.find((o) => o.online)?.way ?? direct;
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Failure>();
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFailure(undefined);
    const why = await connectWeb(service, key.trim() || before?.key || "", way);
    setBusy(false);
    if (why) setFailure(why);
    else done();
  };
  return (
    <form onSubmit={(e) => void submit(e)} className="grid gap-4 pt-4 text-ink">
      <Labelled label={t("models.key")} hint={before?.key ? t("tools.keyKept") : shared ? t("tools.sharedKey", { name }) : undefined}>
        {(ids) => <input {...ids} type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} className={`${fieldLook} h-11`} />}
      </Labelled>
      <a href={keys} target="_blank" rel="noopener noreferrer" className="justify-self-start text-sm text-ink2 underline underline-offset-4 hover:text-ink">
        {t("voice.getKey", { name })}
      </a>
      <WayChoice way={way} change={setChosen} address={address} />
      {failure && <ToolTrouble failure={failure} way={way} closed={t("tools.noWay")} />}
      <div className="grid justify-items-start gap-1.5">
        <Button type="submit" look="main" disabled={busy || !(key.trim() || before?.key || shared)}>
          {busy ? t("models.connecting") : t(before ? "tools.save" : "models.connect")}
        </Button>
        <p className="text-sm text-ink3">{t("tools.tries")}</p>
      </div>
    </form>
  );
}

function WebService({ id }: { id: WebServiceId }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const connected = useWeb((w) => w.keys.has(id));
  const { name } = webServices[id];
  const action = connected ? t("voice.change") : t("models.connect");
  return (
    <section aria-label={name} className="rounded-2xl p-4 ring-[1.5px] ring-line">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1 leading-snug">
          <h3 className="font-semibold text-ink">{name}</h3>
          <p className="text-sm text-ink3">{t(`tools.services.${id}`)}</p>
          {connected && <p className="pt-0.5 text-sm">{t("voice.connected")}</p>}
        </div>
        <Button aria-expanded={open} aria-label={`${action}: ${name}`} onClick={() => setOpen(!open)}>
          {action}
        </Button>
      </div>
      {open && <WebForm service={id} done={() => setOpen(false)} />}
      {open && connected && (
        <div className="pt-4">
          <Confirmed action={t("models.remove")} question={t("models.removeQuestion", { name })} why={t("tools.removeText")} confirm={t("models.remove")} run={() => void disconnectWeb(id).then(() => setOpen(false))} />
        </div>
      )}
    </section>
  );
}

/** Which personas may always use something. */
export function Who({ tool }: { tool: string }) {
  const { t } = useTranslation();
  const personas = useShownPersonas();
  if (personas.length === 0) return <p className="text-ink3">{t("vaults.whoNone")}</p>;
  return (
    <div>
      {personas.map((p) => (
        <Switch key={p.id} label={p.name || t("gallery.unnamed")} hint={p.tagline || undefined} on={p.tools.includes(tool)} change={(on) => changePersona(p.id, { tools: withTool(p.tools, tool, on) })} />
      ))}
    </div>
  );
}

export function Tools() {
  const { t } = useTranslation();
  const { all, now } = useSearchers();
  return (
    <>
      <Block title={t("tools.web")}>
        <p>{t("tools.webText")}</p>
        {webServiceIds.map((id) => (
          <WebService key={id} id={id} />
        ))}
        {all.length > 1 && (
          <Labelled label={t("tools.searcher")}>
            {(ids) => (
              <select {...ids} value={now!.id} onChange={(e) => void chooseSearcher(e.target.value)} className={`${fieldLook} h-11.5`}>
                {all.map((s) => (
                  <option key={s.id} value={s.id}>
                    {!s.provider ? webServices[s.service].name : `${webServices[s.service].name}: ${s.name}`}
                  </option>
                ))}
              </select>
            )}
          </Labelled>
        )}
      </Block>
      {now && (
        <Block title={t("tools.who")}>
          <p>{t("tools.whoText")}</p>
          <Who tool="web" />
        </Block>
      )}
      <Expert />
      <McpServers />
    </>
  );
}
