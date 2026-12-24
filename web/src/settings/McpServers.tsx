// SPDX-License-Identifier: AGPL-3.0-or-later
import { mcpAddress } from "@chatsuki/tools";
import { ChevronDown, Plus } from "lucide-react";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { placeOf, Places, useHomeServices } from "../models/Places";
import { nameOf } from "../models/records";
import { WayChoice } from "../models/WayChoice";
import { direct, type HomeService, type Way } from "../net/ways";
import { deleteMcp } from "../state/data";
import { askings, hostOf, type McpServer } from "../tools/mcp/records";
import { changeMcp, connectMcp, type Given, type McpFailure, mcpFailureOf, useMcp } from "../tools/mcp/services";
import { answerIn, awaitAnswer, prepareSignIn } from "../tools/mcp/signingIn";
import { Block } from "../ui/Block";
import { Confirmed } from "../ui/Confirmed";
import { Button, buttonLook, fieldLook, Labelled, Segmented, Switch } from "../ui/controls";
import { ToolTrouble, Who } from "./Tools";

function McpTrouble({ failure, way }: { failure: McpFailure; way: Way }) {
  const { t } = useTranslation();
  if (failure.trouble !== "moved" && failure.trouble !== "problem" && failure.trouble !== "signIn") return <ToolTrouble failure={failure} way={way} closed={t("mcp.noWay")} />;
  return (
    <div role="alert" className="grid gap-1.5 text-[0.9375rem] leading-snug">
      <p className="text-danger">{failure.trouble === "problem" ? t(`mcp.problem.${failure.problem}`) : t(failure.trouble === "moved" ? "mcp.moved" : "mcp.ended")}</p>
      {failure.detail && <p className="rounded-lg bg-soft px-3 py-2 text-sm text-ink2 [overflow-wrap:anywhere]">{failure.detail}</p>}
    </div>
  );
}

type Step = Awaited<ReturnType<typeof prepareSignIn>>;
/** The way to the server's own sign-in, in another tab, and back. */
function SignInStep({ step, arrived }: { step: Step; arrived: (answer: string) => void }) {
  const { t } = useTranslation();
  const [gone, setGone] = useState(false);
  const [pasted, setPasted] = useState("");
  const take = useRef(arrived);
  take.current = arrived;
  useEffect(() => awaitAnswer(step.state, (answer) => take.current(answer)), [step]);
  return (
    <div className="grid justify-items-start gap-3">
      <p className="text-ink2">{t("mcp.signIn.text")}</p>
      <a href={step.address} target="_blank" rel="noopener noreferrer" onClick={() => setGone(true)} className={buttonLook("main")}>
        {t("mcp.signIn.go", { host: step.host })}
      </a>
      {gone && (
        <div className="grid w-full gap-2">
          <Labelled label={t("mcp.signIn.paste")}>{(ids) => <input {...ids} type="text" autoComplete="off" spellCheck={false} value={pasted} onChange={(e) => setPasted(e.target.value)} className={`${fieldLook} h-11`} />}</Labelled>
          {pasted.trim() && (
            <Button className="justify-self-start" onClick={() => arrived(answerIn(pasted))}>
              {t("mcp.signIn.next")}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

/** Connects a server, or changes how it is reached. */
function ServerForm({ server, done }: { server?: McpServer; done: () => void }) {
  const { t } = useTranslation();
  const [typed, setTyped] = useState(server?.address ?? "");
  const [name, setName] = useState(server?.name ?? "");
  const [key, setKey] = useState("");
  const [chosen, setWay] = useState(server?.way ?? direct);
  const [home, setHome] = useState<HomeService>();
  const atHome = useHomeServices("mcp");
  const way = home?.way ?? chosen;
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<McpFailure>();
  const [wrong, setWrong] = useState(false);
  const [step, setStep] = useState<Step & { given: Given }>();
  const address = mcpAddress(home?.address ?? typed);
  // A key belongs to the address it was given for, and doesn't go along to another one.
  const stays = server !== undefined && address !== undefined && new URL(address).origin === new URL(server.address).origin;
  const keeps = stays && server.key !== "";
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setFailure(undefined);
    setStep(undefined);
    setWrong(!address);
    if (!address) return;
    const given: Given = { name: name.trim() || (home?.way.name ?? ""), address, key: key.trim() || (keeps ? server!.key : ""), way, signIn: stays && !key.trim() && address === server.address ? server.signIn : null };
    setBusy(true);
    let why = await connectMcp(server, given);
    if (why?.trouble === "signIn") {
      const { challenge } = why;
      why = undefined;
      try {
        setStep({ ...(await prepareSignIn(address, way, challenge)), given });
      } catch (e) {
        why = mcpFailureOf(e);
      }
    } else if (!why) done();
    setFailure(why);
    setBusy(false);
  };
  const arrived = async (answer: string) => {
    if (!step) return;
    setFailure(undefined);
    setBusy(true);
    try {
      const why = await connectMcp(server, { ...step.given, signIn: await step.finish(answer) });
      if (!why) done();
      setFailure(why);
    } catch (e) {
      setFailure(mcpFailureOf(e));
    }
    // An answer is good for once.
    setStep(undefined);
    setBusy(false);
  };
  return (
    <form onSubmit={(e) => void submit(e)} className="grid gap-4 text-ink">
      {!server && atHome.length > 0 && (
        <Places
          label={t("mcp.where")}
          places={[...atHome.map((s) => ({ id: placeOf(s), name: nameOf(s) })), { id: "", name: t("models.otherServer") }]}
          value={home ? placeOf(home) : ""}
          change={(to) => {
            setHome(atHome.find((s) => placeOf(s) === to));
            setFailure(undefined);
            setStep(undefined);
          }}
        />
      )}
      {way.by !== "service" && (
        <Labelled label={t("models.address")} hint={address?.startsWith("http:") ? t("models.addressOpen") : undefined} error={wrong && !address ? t("mcp.noAddress") : undefined}>
          {/* i18n-ignore */}
          {(ids) => <input {...ids} type="text" inputMode="url" autoCapitalize="none" autoComplete="off" spellCheck={false} placeholder="https://…/mcp" value={typed} onChange={(e) => setTyped(e.target.value)} className={`${fieldLook} h-11`} />}
        </Labelled>
      )}
      <Labelled label={t("mcp.name")} hint={t("mcp.nameText")}>
        {(ids) => <input {...ids} type="text" autoComplete="off" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} className={`${fieldLook} h-11`} />}
      </Labelled>
      <Labelled label={t("models.key")} hint={t(keeps ? "tools.keyKept" : "mcp.keyText")}>
        {(ids) => <input {...ids} type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} className={`${fieldLook} h-11`} />}
      </Labelled>
      <WayChoice way={way} change={setWay} address={address} />
      {failure && <McpTrouble failure={failure} way={way} />}
      {step && !busy && <SignInStep step={step} arrived={(answer) => void arrived(answer)} />}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" look={step ? "quiet" : "main"} disabled={busy || !(home || typed.trim())}>
          {busy ? t("models.connecting") : t(server ? "tools.save" : "models.connect")}
        </Button>
        <Button onClick={done}>{t("common.cancel")}</Button>
      </div>
    </form>
  );
}

function Server({ server }: { server: McpServer }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [changing, setChanging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<McpFailure>();
  const { id, name, tools, off, asking, signIn } = server;
  const ended = signIn !== null && !signIn.access;
  const again = async () => {
    setBusy(true);
    setFailure(await connectMcp(server, server));
    setBusy(false);
  };
  return (
    <section aria-label={name} className="rounded-2xl p-4 ring-[1.5px] ring-line">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-h-11 w-full items-center gap-3 text-left leading-snug">
        <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
          <b className="block font-semibold text-ink">{name}</b>
          <small className="block text-sm text-ink3">
            {hostOf(server)} · {t("mcp.tools", { n: tools.length - tools.filter((tool) => off.includes(tool.name)).length })}
          </small>
          {ended && <small className="block text-sm text-danger">{t("mcp.ended")}</small>}
        </span>
        <ChevronDown size={18} className={`flex-none text-ink3 ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div className="grid gap-5 pt-4">
          <div className="grid gap-1.5">
            <Segmented label={t("mcp.asking")} value={asking} choices={askings.map((a) => ({ value: a, label: t(`mcp.askings.${a}`) }))} change={(asking) => void changeMcp(id, { asking })} />
            <p className="text-sm text-ink3">{t(`mcp.askingText.${asking}`)}</p>
          </div>
          <div>
            <h3 className="font-semibold text-ink">{t("mcp.who")}</h3>
            <p>{t("tools.whoText")}</p>
            <Who tool={id} />
          </div>
          <div className="grid gap-1">
            <h3 className="font-semibold text-ink">{t("mcp.which")}</h3>
            {tools.length === 0 && <p>{t("mcp.none")}</p>}
            {tools.map((tool) => (
              <Switch key={tool.name} label={tool.title} hint={tool.description.length > 160 ? `${tool.description.slice(0, 160)}…` : tool.description || undefined} on={!off.includes(tool.name)} change={(on) => void changeMcp(id, { off: [...off.filter((o) => o !== tool.name), ...(on ? [] : [tool.name])] })} />
            ))}
            <div className="grid justify-items-start gap-1.5 pt-2">
              <Button disabled={busy} onClick={() => void again()}>
                {t(busy ? "models.connecting" : "mcp.again")}
              </Button>
              <p className="text-sm text-ink3">{t("mcp.againText")}</p>
            </div>
            {failure && <McpTrouble failure={failure} way={server.way} />}
          </div>
          {changing ? (
            <ServerForm server={server} done={() => setChanging(false)} />
          ) : (
            <Button className="justify-self-start" onClick={() => setChanging(true)}>
              {t("mcp.change")}
            </Button>
          )}
          <Confirmed action={t("models.remove")} question={t("models.removeQuestion", { name })} why={t("mcp.removeText")} confirm={t("models.remove")} run={() => void deleteMcp(id)} />
        </div>
      )}
    </section>
  );
}

export function McpServers() {
  const { t } = useTranslation();
  const servers = useMcp((m) => m.servers);
  const [adding, setAdding] = useState(false);
  return (
    <Block title={t("mcp.title")}>
      <p>{t("mcp.text")}</p>
      {servers.map((s) => (
        <Server key={s.id} server={s} />
      ))}
      {adding ? (
        <ServerForm done={() => setAdding(false)} />
      ) : (
        <Button className="justify-self-start" onClick={() => setAdding(true)}>
          <Plus size={18} />
          {t("mcp.new")}
        </Button>
      )}
    </Block>
  );
}
