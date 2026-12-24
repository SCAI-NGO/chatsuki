// SPDX-License-Identifier: AGPL-3.0-or-later
import { useLook } from "../theme/look";
import { VoicePicker } from "../voice/VoicePicker";
import { useCanSpeak, useSpeech } from "../voice/services";
import { ChevronDown } from "lucide-react";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { AccessList } from "../notes/AccessList";
import { aboutVaults, openVaults } from "../notes/tools";
import { withAccess } from "../notes/note";
import { aboutWeb } from "../tools/web/toolbox";
import { useSearchers } from "../tools/web/services";
import { useMcp } from "../tools/mcp/services";
import { aboutMcp } from "../tools/mcp/toolbox";
import { useExpert } from "../tools/expert/services";
import { aboutExpert } from "../tools/expert/toolbox";
import { ToolSwitches } from "../tools/ToolSwitches";
import { MemoryPanel, useMemoryOf } from "../memory/MemoryPanel";
import { toldOf } from "../memory/memory";
import { aboutRemembering } from "../memory/tool";
import { composeInstructions } from "../prompt/compose";
import { EffortChoice, ModelList } from "../models/ModelList";
import { knownId, shortModel } from "../models/records";
import { useData } from "../state/data";
import { useModels } from "../state/models";
import { useHidePrivate, useShownVaults } from "../state/privacy";
import { Button, buttonLook, Labelled, Segmented, Switch, TextArea } from "../ui/controls";
import { formatLocale } from "../i18n/i18n";
import { LookSection } from "./LookSection";
import { chatModes, knowsTime, narrations, type Persona, temperature } from "./persona";

export interface EditorProps {
  persona: Persona;
  change: (change: Partial<Persona>) => void;
  /** Not created yet. */
  isNew?: boolean;
}

function CharacterSection({ persona, change }: EditorProps) {
  const { t } = useTranslation();
  const hide = useHidePrivate();
  const name = persona.name.trim() || t("gallery.unnamed");
  return (
    <>
      <Labelled label={t("character.instructions")} hint={t("character.instructionsText")}>
        {(ids) => <TextArea {...ids} rows={5} placeholder={t("character.instructionsHint")} value={persona.instructions} onChange={(e) => change({ instructions: e.target.value })} />}
      </Labelled>
      <div>
        <Switch label={t("character.tonality")} hint={t("character.tonalityText")} on={persona.tonality} change={(tonality) => change({ tonality })} />
        <Switch label={t("character.adult")} hint={hide ? t("character.adultHidden") : t("character.adultText")} on={persona.adult} disabled={hide} change={(adult) => change({ adult })} />
        <Switch label={t("character.roleplay")} hint={t("character.roleplayText")} on={persona.roleplay} change={(roleplay) => change({ roleplay })} />
        {persona.roleplay && (
          <div className="mt-1 mb-2 grid gap-4 border-l-[2.5px] border-spot pl-4">
            <div>
              <Segmented label={t("character.narration")} value={persona.narration} change={(narration) => change({ narration })} choices={narrations.map((n) => ({ value: n, label: t(`character.narrations.${n}`) }))} />
              <p className="pt-1.5 font-reading text-sm text-ink2">{t(`character.narrationSamples.${persona.narration}`, { name })}</p>
            </div>
            <div>
              <Switch label={t("character.greeting")} hint={t("character.greetingText")} on={persona.greeting} change={(greeting) => change({ greeting })} />
              {persona.greeting && (
                <div className="pt-1">
                  <Labelled label={t("character.greetingRules")} hint={persona.greetingInstructions.trim() ? undefined : t("character.greetingMissing")}>
                    {(ids) => <TextArea {...ids} rows={2} placeholder={t("character.greetingHint")} value={persona.greetingInstructions} onChange={(e) => change({ greetingInstructions: e.target.value })} />}
                  </Labelled>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </>
  );
}

function ChatsSection({ persona, change }: EditorProps) {
  const { t } = useTranslation();
  const name = useId();
  return (
    <>
      <fieldset>
        <legend className="pb-1.5 text-sm font-semibold text-ink3">{t("chats.mode")}</legend>
        <div className="grid grid-cols-2 gap-2.5">
          {chatModes.map((m) => (
            <label
              key={m}
              className="cursor-pointer rounded-[13px] bg-raise px-3.5 py-3 ring-[1.5px] ring-inset ring-line hover:ring-ink3 has-checked:bg-tint has-checked:ring-[2.5px] has-checked:ring-spot has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-spot"
            >
              <input type="radio" name={name} className="sr-only" checked={persona.chatMode === m} onChange={() => change({ chatMode: m })} />
              <b className="block leading-snug">{t(`chats.${m}`)}</b>
              <span className="block pt-0.5 text-sm leading-snug text-ink2">{t(`chats.${m}Text`)}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <Switch label={t("chats.time")} hint={persona.roleplay && persona.timeAwareness === null ? t("chats.timeRoleplay") : t("chats.timeText")} on={knowsTime(persona)} change={(timeAwareness) => change({ timeAwareness })} />
    </>
  );
}

/** Options whose feature isn't built yet, with what each waits for or will do. */
function Later({ options }: { options: readonly (readonly [name: string, note: string])[] }) {
  const { t } = useTranslation();
  return (
    <div className="rounded-xl bg-side px-4 py-3">
      <h3 className="font-semibold">{t("common.later")}</h3>
      <p className="pb-1.5 text-sm text-ink3">{t("model.laterText")}</p>
      <ul className="text-[0.9375rem]">
        {options.map(([name, note]) => (
          <li key={name} className="flex flex-wrap items-baseline justify-between gap-x-4 border-t border-line py-2 text-ink2">
            {name}
            <small className="text-[0.8125rem] text-ink3">{note}</small>
          </li>
        ))}
      </ul>
    </div>
  );
}

function MemorySection({ persona, change, isNew }: EditorProps) {
  const { t } = useTranslation();
  const general = useData((d) => d.general.aboutMe).trim();
  return (
    <>
      <Labelled label={t("memory.aboutMe")} hint={t("memory.aboutMeText")}>
        {(ids) => <TextArea {...ids} rows={2} placeholder={general || t("memory.aboutMeNone")} value={persona.aboutMe} onChange={(e) => change({ aboutMe: e.target.value })} />}
      </Labelled>
      <div>
        <Switch label={t("memory.remember")} hint={t("memory.rememberText")} on={persona.memory} change={(memory) => change({ memory })} />
        {persona.memory && (
          <div className="mt-1 grid gap-5 border-l-[2.5px] border-spot pl-4">
            <Labelled label={t("memory.watch")}>{(ids) => <TextArea {...ids} rows={2} placeholder={t("memory.watchHint")} value={persona.memoryInstructions} onChange={(e) => change({ memoryInstructions: e.target.value })} />}</Labelled>
            {!isNew && <MemoryPanel persona={persona} />}
          </div>
        )}
      </div>
    </>
  );
}

function VaultsSection({ persona, change }: EditorProps) {
  const { t } = useTranslation();
  const vaults = useShownVaults();
  if (vaults.length === 0)
    return (
      <div className="grid justify-items-start gap-3">
        <p className="text-ink2">{t("vaults.emptyText")}</p>
        <Link to="/vaults" className={buttonLook("quiet")}>
          {t("vaults.toVaults")}
        </Link>
      </div>
    );
  return (
    <div className="grid gap-4">
      <p className="text-ink2">{t("access.text")}</p>
      <AccessList
        rows={vaults.map((v) => ({ id: v.id, name: v.name, about: v.about, access: persona.vaults.find((g) => g.vault === v.id)?.access }))}
        change={(id, access) => change({ vaults: withAccess(persona.vaults, id, access) })}
      />
    </div>
  );
}

function ToolsSection({ persona, change }: EditorProps) {
  return <ToolSwitches tools={persona.tools} change={(tools) => change({ tools })} />;
}

/** What a persona will be able to have, and what it waits for. */
const later = [
  ["helper", "models"],
  ["helperGreeting", "models"],
] as const;

/** Its own model, or the one of the settings. */
function OwnModel({ persona, change }: EditorProps) {
  const { t } = useTranslation();
  const { connections, usual, known } = useModels();
  const model = persona.model && connections.some((c) => c.id === persona.model!.connection) ? persona.model : null;
  const [choosing, setChoosing] = useState(false);
  if (connections.length === 0)
    return (
      <div className="grid justify-items-start gap-3">
        <p className="text-ink2">{t("models.text")}</p>
        <Link to="/settings/models" className={buttonLook("quiet")}>
          {t("models.new")}
        </Link>
      </div>
    );
  const profile = known.get(knownId(model ?? usual ?? { connection: "", model: "" }))?.profile ?? null;
  return (
    <div className="grid gap-4">
      <div>
        <h3 className="pb-1.5 text-sm font-semibold text-ink3">{t("models.model")}</h3>
        <Button aria-expanded={choosing} onClick={() => setChoosing(!choosing)} className="max-w-full">
          <span className="truncate">{model ? shortModel(model.model) : usual ? t("models.asUsualNamed", { model: shortModel(usual.model) }) : t("models.asUsual")}</span>
          <ChevronDown size={16} className={`flex-none ${choosing ? "rotate-180" : ""}`} />
        </Button>
      </div>
      {choosing && (
        <div className="grid gap-4 border-l-[2.5px] border-spot pl-4">
          {model && (
            <Button className="justify-self-start" onClick={() => change({ model: null, effort: null })}>
              {t("models.asUsual")}
            </Button>
          )}
          <ModelList chosen={model} choose={(m) => change({ model: m })} />
        </div>
      )}
      <EffortChoice profile={profile} value={persona.effort ?? "default"} change={(effort) => change({ effort })} />
    </div>
  );
}

function ModelSection({ persona, change }: EditorProps) {
  const { t } = useTranslation();
  const number = new Intl.NumberFormat(formatLocale(), { minimumFractionDigits: 2 });
  return (
    <>
      <OwnModel persona={persona} change={change} />
      <Labelled label={t("model.temperature")} hint={t("model.temperatureText")}>
        {(ids) => (
          <div className="flex items-center gap-4">
            <input {...ids} type="range" min={temperature.min} max={temperature.max} step={temperature.step} value={persona.temperature} onChange={(e) => change({ temperature: Number(e.target.value) })} className="h-8 min-w-0 flex-1 accent-spot" />
            <output htmlFor={ids.id} className="w-12 text-right font-semibold tabular-nums">
              {number.format(persona.temperature)}
            </output>
          </div>
        )}
      </Labelled>
      <Later options={later.map(([option, need]) => [t(`model.options.${option}`), t(`model.needs.${need}`)])} />
    </>
  );
}

function VoiceSection({ persona, change }: EditorProps) {
  const { t } = useTranslation();
  const usual = useSpeech((s) => s.settings.usual);
  const gap = useCanSpeak(persona);
  if (gap === "noSpeaker")
    return (
      <div className="grid justify-items-start gap-3">
        <p className="text-ink2">{t("voice.why.noSpeaker")}</p>
        <Link to="/settings/voice" className={buttonLook("quiet")}>
          {t("voice.toSettings")}
        </Link>
      </div>
    );
  return (
    <>
      <VoicePicker clearable label={t("voice.title")} value={persona.voice} none={usual ? t("voice.asUsualNamed", { name: usual.name }) : t("voice.asUsual")} change={(voice) => change({ voice })} />
      {persona.roleplay && <VoicePicker clearable label={t("voice.narrator")} value={persona.narratorVoice} none={t("voice.narratorNone")} change={(narratorVoice) => change({ narratorVoice })} />}
    </>
  );
}

function ToldSection({ persona }: EditorProps) {
  const { t } = useTranslation();
  const general = useData((d) => d.general);
  const vaults = useShownVaults();
  const web = useSearchers().now && persona.tools.includes("web");
  const expert = useExpert() && persona.tools.includes("expert");
  const servers = useMcp((m) => m.servers).filter((s) => persona.tools.includes(s.id));
  const { shower } = useLook();
  const remembered = useMemoryOf(persona.id);
  const [shown, setShown] = useState(false);
  return (
    <div>
      <p className="pb-3 text-ink2">{t("told.text")}</p>
      <Button aria-expanded={shown} onClick={() => setShown(!shown)}>
        {shown ? t("told.hide") : t("told.show")}
      </Button>
      {shown && (
        <p lang="en" className="mt-3 rounded-xl bg-side px-4 py-3 text-[0.9375rem] leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">
          {composeInstructions(persona, general, [aboutVaults(openVaults(vaults, persona.vaults)), web && aboutWeb, expert && aboutExpert, ...servers.map(aboutMcp), persona.memory && aboutRemembering].filter(Boolean).join("\n\n"), shower, persona.memory ? toldOf(remembered, null) : "")}
        </p>
      )}
    </div>
  );
}

const sections = [
  ["look", LookSection],
  ["character", CharacterSection],
  ["chats", ChatsSection],
  ["memory", MemorySection],
  ["vaults", VaultsSection],
  ["tools", ToolsSection],
  ["voice", VoiceSection],
  ["model", ModelSection],
  ["told", ToldSection],
] as const;

const sectionTitle = (id: (typeof sections)[number][0]) => (id === "vaults" ? "nav.vaults" : (`${id}.title` as const));

/** Marks for jumping along the page; the one in view is set off. */
function Marks() {
  const { t } = useTranslation();
  const [current, setCurrent] = useState<string>("look");
  const bar = useRef<HTMLElement>(null);
  useEffect(() => {
    const seen = new IntersectionObserver(
      (entries) => entries.forEach((e) => e.isIntersecting && setCurrent(e.target.id)),
      // A line across the upper part of the page: exactly one section lies on it.
      { root: bar.current!.closest("[data-scroller]"), rootMargin: "-25% 0px -74% 0px" },
    );
    for (const [id] of sections) seen.observe(document.getElementById(id)!);
    return () => seen.disconnect();
  }, []);
  useEffect(() => {
    const mark = bar.current!.querySelector<HTMLElement>("[aria-current]");
    if (mark) bar.current!.scrollLeft = mark.offsetLeft - 60;
  }, [current]);
  return (
    <nav ref={bar} aria-label={t("persona.sections")} className="sticky top-0 z-10 overflow-x-auto border-b border-line bg-bg [scrollbar-width:none]">
      <div className="mx-auto flex w-max min-w-full max-w-none gap-1 px-2 md:w-auto md:max-w-[720px] md:px-3.5">
        {sections.map(([id]) => (
          <button
            key={id}
            type="button"
            aria-current={current === id ? "true" : undefined}
            onClick={() => document.getElementById(id)!.scrollIntoView({ behavior: "smooth" })}
            className={`min-h-12 flex-none px-2.5 text-[0.9375rem] whitespace-nowrap ${current === id ? "font-semibold shadow-[inset_0_-2.5px_var(--spot)]" : "text-ink2 hover:text-ink"}`}
          >
            {t(sectionTitle(id))}
          </button>
        ))}
      </div>
    </nav>
  );
}

/** Everything about a persona on one page. What depends on a choice opens right below it. */
export function Editor({ children, ...props }: EditorProps & { children?: ReactNode }) {
  const { t } = useTranslation();
  return (
    <>
      <Marks />
      <div className="mx-auto max-w-[720px] px-4 pb-16 md:px-6">
        {sections.map(([id, Section]) => (
          <section key={id} id={id} aria-labelledby={`${id}-title`} className="scroll-mt-12 pt-7">
            <h2 id={`${id}-title`} className="pb-3 font-display text-xl font-bold">
              {t(sectionTitle(id))}
            </h2>
            <div className="grid gap-5">
              <Section {...props} />
            </div>
          </section>
        ))}
        {children}
      </div>
    </>
  );
}
