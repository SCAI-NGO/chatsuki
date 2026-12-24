// SPDX-License-Identifier: AGPL-3.0-or-later
import { type ReactNode, useId } from "react";
import { useTranslation } from "react-i18next";
import { applyLanguage, browserLanguage, type LanguageChoice, languages, useStoredLanguage } from "../i18n/i18n";
import { Face } from "../personas/Face";
import { fontClass, useSpot } from "../personas/looks";
import type { Persona } from "../personas/persona";
import { useShownPersonas } from "../state/privacy";
import { modes, readingFonts, setLook, textSizes, useLook } from "../theme/look";
import { type Scheme, schemes } from "../theme/schemes";
import { fieldLook, Labelled, Segmented, Switch } from "../ui/controls";

/** A small window in the scheme's own colours. */
const Preview = ({ colours: c }: Scheme) => (
  <span aria-hidden="true" className="flex h-13 overflow-hidden rounded-t-[10px]" style={{ background: c.bg }}>
    <span className="w-1/4" style={{ background: c.side, borderRight: `1px solid ${c.line}` }} />
    <span className="grid flex-1 content-center gap-1.5 px-2.5">
      <span className="h-1.5 w-2/5 rounded-full" style={{ background: c.spot }} />
      <span className="h-1.5 w-4/5 rounded-full" style={{ background: c.ink }} />
      <span className="h-1.5 w-3/5 rounded-full" style={{ background: c.ink3 }} />
    </span>
  </span>
);

function SchemeChoice({ label, light, value, change }: { label: string; light: boolean; value: string; change: (id: string) => void }) {
  const name = useId();
  return (
    <fieldset>
      <legend className="pb-2 text-sm font-semibold text-ink3">{label}</legend>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(7.25rem,1fr))] gap-2.5">
        {schemes
          .filter((s) => s.light === light)
          .map((s) => (
            <label
              key={s.id}
              className="cursor-pointer rounded-xl p-0.5 ring-[1.5px] ring-line hover:ring-ink3 has-checked:ring-[2.5px] has-checked:ring-spot has-focus-visible:outline-2 has-focus-visible:outline-offset-4 has-focus-visible:outline-spot"
            >
              <input type="radio" name={name} className="peer sr-only" checked={s.id === value} onChange={() => change(s.id)} />
              <Preview {...s} />
              <span className="block truncate px-2 py-1.5 text-sm peer-checked:font-semibold">{s.name}</span>
            </label>
          ))}
      </div>
    </fieldset>
  );
}

/** A line as a persona will say it: the first one there is. */
function Sample() {
  const { t } = useTranslation();
  const persona = useShownPersonas()[0];
  const text = <p className={persona ? `${fontClass[persona.font]} ${persona.font === "handwriting" ? "text-xl" : ""}` : "font-reading"}>{t("appearance.sample")}</p>;
  if (!persona) return <div className="mt-3 rounded-[14px] bg-side px-4 py-3.5">{text}</div>;
  return <SampleOf persona={persona}>{text}</SampleOf>;
}

function SampleOf({ persona, children }: { persona: Persona; children: ReactNode }) {
  const { t } = useTranslation();
  return (
    <div style={useSpot(persona)} className="mt-3 rounded-[14px] bg-side px-4 pt-3 pb-3.5">
      <div className="flex items-center gap-2.5 pb-1.5">
        <Face persona={persona} size={28} />
        <b className="truncate text-[0.9375rem] text-spot">{persona.name || t("gallery.unnamed")}</b>
      </div>
      {children}
    </div>
  );
}

export function Appearance() {
  const { t } = useTranslation();
  const look = useLook();
  const language = useStoredLanguage();
  const byBrowser = languages.find((l) => l.code === browserLanguage())!.name;
  return (
    <>
      <p className="text-ink2">{t("appearance.thisDevice")}</p>
      <Labelled label={t("appearance.language")}>
        {(ids) => (
          <select {...ids} value={language} onChange={(e) => void applyLanguage(e.target.value as LanguageChoice)} className={`${fieldLook} h-11.5`}>
            <option value="system">{t("appearance.browserLanguage", { language: byBrowser })}</option>
            {languages.map((l) => (
              <option key={l.code} value={l.code} lang={l.code}>
                {l.name}
              </option>
            ))}
          </select>
        )}
      </Labelled>
      <Segmented label={t("appearance.mode")} value={look.mode} change={(mode) => setLook({ mode })} choices={modes.map((m) => ({ value: m, label: t(`appearance.modes.${m}`) }))} />
      <SchemeChoice label={t("appearance.byDay")} light value={look.day} change={(day) => setLook({ day })} />
      <SchemeChoice label={t("appearance.atNight")} light={false} value={look.night} change={(night) => setLook({ night })} />
      <Segmented label={t("appearance.textSize")} value={look.textSize} change={(textSize) => setLook({ textSize })} choices={textSizes.map((s) => ({ value: s, label: t(`appearance.textSizes.${s}`) }))} />
      <div>
        <Segmented
          label={t("appearance.reading")}
          value={look.reading}
          change={(reading) => setLook({ reading })}
          choices={readingFonts.map((f) => ({ value: f, label: t(`appearance.readings.${f}`), className: f === "serif" ? "font-serif" : "font-sans" }))}
        />
        <Sample />
      </div>
      <Switch label={t("appearance.shower")} hint={t("appearance.showerHint")} on={look.shower} change={(shower) => setLook({ shower })} />
    </>
  );
}
