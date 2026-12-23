// SPDX-License-Identifier: AGPL-3.0-or-later
import { services, type Speaker, speakers, type Voice } from "@chatsuki/voice";
import { ChevronDown, Square, Volume2 } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { formatLocale } from "../i18n/i18n";
import { Button, fieldLook, IconButton, Labelled } from "../ui/controls";
import type { VoiceRef } from "./records";
import { listOf, useServices, useSpeech } from "./services";
import { readAloud, stopSpeaking, useSpeaking } from "./speaking";
import { VoiceTrouble } from "./Trouble";

/** So many are seen at a glance; more can be searched. */
const atAGlance = 12;

const speakerName = (s: Speaker) => (s.service === "nano-gpt" ? `${s.name} (${services[s.service].name})` : `${services[s.service].name}: ${s.name}`);

function Facts({ voice }: { voice: Voice }) {
  const { t } = useTranslation();
  let language: string | undefined;
  try {
    language = voice.language && new Intl.DisplayNames([formatLocale()], { type: "language" }).of(voice.language);
  } catch {
    // Not a language's code.
  }
  const facts = [voice.own && t("voice.own"), voice.gender && t(`voice.genders.${voice.gender}`), language, voice.description].filter(Boolean);
  return facts.length > 0 && <small className="line-clamp-2 text-sm text-ink3">{facts.join(" · ")}</small>;
}

function Voices({ speaker, chosen, choose }: { speaker: Speaker; chosen: VoiceRef | null; choose: (voice: VoiceRef) => void }) {
  const { t } = useTranslation();
  const name = useId();
  const [wanted, setWanted] = useState("");
  const list = useSpeech((s) => s.voices.get(speaker.id));
  const heard = useSpeaking((s) => s.message);
  const failure = useSpeaking((s) => (s.message?.startsWith("sample ") ? s.failure : null));
  const ask = () => void listOf(speaker).catch(() => {});
  useEffect(ask, [speaker]);
  if (!list || list === "asking") return <p role="status" className="py-2 text-sm text-ink3">{t("voice.asking")}</p>;
  if ("trouble" in list)
    return (
      <div className="grid justify-items-start gap-3 py-2">
        <VoiceTrouble failure={list} />
        <Button onClick={ask}>{t("start.again")}</Button>
      </div>
    );
  const words = wanted.trim().toLocaleLowerCase();
  const shown = list.voices.filter((v) => `${v.name} ${v.description ?? ""}`.toLocaleLowerCase().includes(words));
  return (
    <div className="grid grid-cols-1 gap-2">
      {list.voices.length > atAGlance && <input type="search" autoComplete="off" aria-label={t("voice.find")} placeholder={t("voice.find")} value={wanted} onChange={(e) => setWanted(e.target.value)} className={`${fieldLook} h-11`} />}
      {failure && <VoiceTrouble failure={failure} />}
      <div role="radiogroup" aria-label={t("voice.voices")} className="-mx-2.5 max-h-80 overflow-y-auto overscroll-contain">
        {shown.map((v) => {
          const ref = { speaker: speaker.id, voice: v.id, name: v.name };
          const sample = `sample ${speaker.id} ${v.id}`;
          return (
            <div key={v.id} className="flex items-center rounded-xl hover:bg-soft has-focus-visible:outline-2 has-focus-visible:-outline-offset-2 has-focus-visible:outline-spot">
              <label className="flex min-h-12 min-w-0 flex-1 cursor-pointer items-center gap-3 py-1.5 pl-2.5">
                <input type="radio" name={name} checked={chosen?.speaker === speaker.id && chosen.voice === v.id} onChange={() => choose(ref)} className="size-4.5 flex-none accent-spot" />
                <span className="min-w-0 leading-snug">
                  <b className="block font-semibold [overflow-wrap:anywhere]">{v.name}</b>
                  <Facts voice={v} />
                </span>
              </label>
              <IconButton
                label={t(heard === sample ? "voice.stopReading" : "voice.hear", { name: v.name })}
                onClick={() => (heard === sample ? stopSpeaking() : void readAloud({ id: sample, chat: "", text: t("voice.sample", { name: v.name }), steps: [] }, { voice: ref, narratorVoice: null, roleplay: false }))}
              >
                {heard === sample ? <Square size={14} fill="currentColor" /> : <Volume2 size={18} strokeWidth={1.75} />}
              </IconButton>
            </div>
          );
        })}
      </div>
      {shown.length === 0 && <p className="text-sm text-ink2">{t("voice.none")}</p>}
      {list.hidden > 0 && <p className="text-sm text-ink3">{t("voice.hidden", { n: list.hidden })}</p>}
    </div>
  );
}

/** A voice of its own, or none; unfolds in place. */
export function VoicePicker({ label, value, none, clearable, change }: { label: string; value: VoiceRef | null; /** What holds without one. */ none: string; /** Whether none can be chosen again. */ clearable?: boolean; change: (voice: VoiceRef | null) => void }) {
  const { t } = useTranslation();
  const connected = useServices();
  const ready = speakers.filter((s) => connected.has(s.service));
  const [open, setOpen] = useState(false);
  const [looking, setLooking] = useState(value?.speaker);
  const speaker = ready.find((s) => s.id === looking) ?? ready.find((s) => s.id === value?.speaker) ?? ready[0];
  // A sample ends with the list it was started in.
  useEffect(() => () => void (useSpeaking.getState().message?.startsWith("sample ") && stopSpeaking()), [open]);
  if (!speaker) return null;
  const id = `${label}-voice`;
  return (
    <div className="grid grid-cols-1 gap-4">
      <div>
        <h3 id={id} className="pb-1.5 text-sm font-semibold text-ink3">
          {label}
        </h3>
        <Button aria-expanded={open} aria-describedby={id} onClick={() => setOpen(!open)} className="max-w-full">
          <span className="truncate">{value?.name ?? none}</span>
          <ChevronDown size={16} className={`flex-none ${open ? "rotate-180" : ""}`} />
        </Button>
      </div>
      {open && (
        <div className="grid grid-cols-1 gap-4 border-l-[2.5px] border-spot pl-4">
          {value && clearable && (
            <Button className="justify-self-start" onClick={() => change(null)}>
              {none}
            </Button>
          )}
          {ready.length > 1 && (
            <Labelled label={t("voice.service")} hint={speaker.moderated ? t("voice.moderated") : undefined}>
              {(ids) => (
                <select {...ids} value={speaker.id} onChange={(e) => setLooking(e.target.value)} className={`${fieldLook} h-11.5`}>
                  {ready.map((s) => (
                    <option key={s.id} value={s.id}>
                      {speakerName(s)}
                    </option>
                  ))}
                </select>
              )}
            </Labelled>
          )}
          <Voices key={speaker.id} speaker={speaker} chosen={value} choose={change} />
        </div>
      )}
    </div>
  );
}
