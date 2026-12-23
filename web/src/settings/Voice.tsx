// SPDX-License-Identifier: AGPL-3.0-or-later
import { listeners, type ServiceId, serviceIds, services, speakers } from "@chatsuki/voice";
import { type FormEvent, useState } from "react";
import { useTranslation } from "react-i18next";
import { formatLocale } from "../i18n/i18n";
import { WayChoice } from "../models/WayChoice";
import { direct, useWays, type Way } from "../net/ways";
import { Block } from "../ui/Block";
import { Confirmed } from "../ui/Confirmed";
import { Button, fieldLook, Labelled, Segmented, Switch } from "../ui/controls";
import { pause, sensitivities } from "../voice/cutter";
import type { VoiceFailure } from "../voice/failure";
import { readings } from "../voice/records";
import { changeVoice, chooseSpeechWay, connectSpeech, disconnectSpeech, listenerNow, useServices, useSpeech } from "../voice/services";
import { VoiceTrouble } from "../voice/Trouble";
import { VoicePicker } from "../voice/VoicePicker";

/** `known`: the way it is asked already, chosen elsewhere. */
function KeyForm({ service, known, done }: { service: ServiceId; known: Way | undefined; done: () => void }) {
  const { t } = useTranslation();
  const [key, setKey] = useState("");
  const [chosen, setChosen] = useState<Way>(direct);
  const way = known ?? chosen;
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<VoiceFailure>();
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFailure(undefined);
    const why = await connectSpeech(service, key, way);
    setBusy(false);
    if (why) setFailure(why);
    else done();
  };
  return (
    <form onSubmit={(e) => void submit(e)} className="grid gap-4 text-ink">
      <Labelled label={t("models.key")}>{(ids) => <input {...ids} type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} className={`${fieldLook} h-11`} />}</Labelled>
      <a href={services[service].keys} target="_blank" rel="noopener noreferrer" className="justify-self-start text-sm text-ink2 underline underline-offset-4 hover:text-ink">
        {t("voice.getKey", { name: services[service].name })}
      </a>
      {!known && <WayChoice way={way} change={setChosen} address={services[service].address} />}
      {failure && <VoiceTrouble failure={failure} way={way} />}
      <Button type="submit" look="main" className="justify-self-start" disabled={busy || !key.trim()}>
        {busy ? t("models.connecting") : t("models.connect")}
      </Button>
    </form>
  );
}

function Service({ id, by }: { id: ServiceId; by: "own" | "shared" | undefined }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const way = useSpeech((s) => s.keys.get(id)?.way);
  const ways = useWays((w) => w.offered.length > 0);
  const [closed, setClosed] = useState<{ way: Way; failure: VoiceFailure }>();
  const take = async (next: Way) => {
    const failure = await chooseSpeechWay(id, next);
    setClosed(failure && { way: next, failure });
  };
  const { name, place } = services[id];
  const does = [speakers.some((s) => s.service === id) && t("voice.speaks"), listeners.some((l) => l.service === id) && t("voice.listens"), t(`voice.places.${place}`)];
  return (
    <section aria-label={name} className="rounded-2xl p-4 ring-[1.5px] ring-line">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1 leading-snug">
          <h3 className="font-semibold text-ink">{name}</h3>
          <p className="text-sm text-ink3">{does.filter(Boolean).join(" · ")}</p>
          {by && <p className="pt-0.5 text-sm">{t(by === "own" ? "voice.connected" : "voice.sharedKey")}</p>}
        </div>
        <Button aria-expanded={open} aria-label={`${by ? t("voice.change") : t("models.connect")}: ${name}`} onClick={() => setOpen(!open)}>
          {by ? t("voice.change") : t("models.connect")}
        </Button>
      </div>
      {open && (
        <div className="grid gap-4 pt-4">
          {way && <WayChoice way={way} change={(next) => void take(next)} address={services[id].address} />}
          {closed && <VoiceTrouble failure={closed.failure} way={closed.way} />}
          {ways && listeners.some((l) => l.service === id && l.stream) && <p className="text-sm">{t("voice.alongDirect")}</p>}
          <KeyForm service={id} known={way} done={() => setOpen(false)} />
          {by === "own" && <Confirmed action={t("models.remove")} question={t("models.removeQuestion", { name })} why={t("voice.removeText")} confirm={t("models.remove")} run={() => void disconnectSpeech(id).then(() => setOpen(false))} />}
        </div>
      )}
    </section>
  );
}

export function Voice() {
  const { t } = useTranslation();
  const connected = useServices();
  const { usual, aloud, reading, listener, sensitivity, pauseMs, barge } = useSpeech((s) => s.settings);
  const canSpeak = speakers.some((s) => connected.has(s.service));
  const ears = listeners.filter((l) => connected.has(l.service));
  const seconds = new Intl.NumberFormat(formatLocale(), { style: "unit", unit: "second", unitDisplay: "short", minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return (
    <>
      <Block title={t("voice.services")}>
        <p>{t("voice.servicesText")}</p>
        {serviceIds.map((id) => (
          <Service key={id} id={id} by={connected.get(id)} />
        ))}
      </Block>
      {canSpeak && (
        <Block title={t("voice.speaking")}>
          <VoicePicker label={t("voice.usual")} value={usual} none={t("voice.noneYet")} change={(voice) => void changeVoice({ usual: voice })} />
          <Switch label={t("voice.aloud")} hint={t("voice.aloudText")} on={aloud} change={(on) => void changeVoice({ aloud: on })} />
          <Segmented label={t("voice.pieces")} value={reading} choices={readings.map((r) => ({ value: r, label: t(`voice.readings.${r}`) }))} change={(r) => void changeVoice({ reading: r })} />
          <p className="-mt-1.5 text-sm text-ink3">{t("voice.piecesText")}</p>
        </Block>
      )}
      {ears.length > 0 && (
        <Block title={t("voice.listening")}>
          {ears.length > 1 && (
            <Labelled label={t("voice.listener")} hint={ears.some((l) => l.stream) ? t("voice.alongText") : undefined}>
              {(ids) => (
                <select {...ids} value={(ears.find((l) => l.id === listener) ?? listenerNow() ?? ears[0]!).id} onChange={(e) => void changeVoice({ listener: e.target.value })} className={`${fieldLook} h-11.5`}>
                  {ears.map((l) => (
                    <option key={l.id} value={l.id}>
                      {`${services[l.service].name}: ${l.name}`}
                    </option>
                  ))}
                </select>
              )}
            </Labelled>
          )}
          <Labelled label={t("voice.pauseLength")} hint={t("voice.pauseText")}>
            {(ids) => (
              <div className="flex items-center gap-4">
                <input {...ids} type="range" min={pause.least} max={5760} step={192} value={Math.min(pauseMs, 5760)} onChange={(e) => void changeVoice({ pauseMs: Number(e.target.value) })} className="h-8 min-w-0 flex-1 accent-spot" />
                <output htmlFor={ids.id} className="min-w-14 text-right font-semibold tabular-nums">
                  {seconds.format(pauseMs / 1000)}
                </output>
              </div>
            )}
          </Labelled>
          <Segmented label={t("voice.surroundings")} value={sensitivity} choices={sensitivities.map((s) => ({ value: s, label: t(`voice.sensitivities.${s}`) }))} change={(s) => void changeVoice({ sensitivity: s })} />
          <Switch label={t("voice.barge")} hint={t("voice.bargeText")} on={barge} change={(on) => void changeVoice({ barge: on })} />
        </Block>
      )}
    </>
  );
}
