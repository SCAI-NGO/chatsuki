// SPDX-License-Identifier: AGPL-3.0-or-later
import { ImageUp } from "lucide-react";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { choosePortrait } from "../state/data";
import { useScheme } from "../theme/look";
import { spotNames, spotOn } from "../theme/spots";
import { Button, fieldLook, Labelled, Segmented } from "../ui/controls";
import { Face } from "./Face";
import { fontClass } from "./looks";
import { isAge, minimumAge, type Persona, personaFonts } from "./persona";
import { drawPortrait, PictureTooLarge } from "../pictures/draw";
import type { EditorProps } from "./Editor";

function PortraitField({ persona, change }: EditorProps) {
  const { t } = useTranslation();
  const file = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string>();
  const take = async (chosen: File) => {
    setError(undefined);
    try {
      change({ portrait: choosePortrait(await drawPortrait(chosen)) });
    } catch (e) {
      setError(e instanceof PictureTooLarge ? t("look.pictureTooLarge") : t("look.pictureFailed"));
    }
  };
  return (
    <div>
      <div className="flex items-center gap-4">
        <Face persona={persona} size={84} />
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => file.current!.click()}>
            <ImageUp size={18} />
            {persona.portrait ? t("look.change") : t("look.upload")}
          </Button>
          {persona.portrait && <Button onClick={() => change({ portrait: null })}>{t("look.remove")}</Button>}
        </div>
        <input
          ref={file}
          type="file"
          accept="image/*"
          hidden
          data-testid="portrait"
          onChange={(e) => {
            const chosen = e.target.files?.[0];
            if (chosen) void take(chosen);
            e.target.value = "";
          }}
        />
      </div>
      {error && (
        <p role="alert" className="pt-2 text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

function AgeField({ persona, change }: EditorProps) {
  const { t } = useTranslation();
  const [typed, setTyped] = useState(persona.age === null ? "" : String(persona.age));
  const [left, setLeft] = useState(false);
  const valid = typed.trim() === "" || isAge(Number(typed));
  // "4" on the way to "42" is no mistake yet.
  const wrong = !valid && (left || typed.trim().length > 1);
  return (
    <Labelled label={t("look.age")} hint={t("look.ageHint")} error={wrong ? t("look.ageTooYoung") : undefined}>
      {(ids) => (
        <input
          {...ids}
          aria-invalid={!valid}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          maxLength={6}
          min={minimumAge}
          value={typed}
          onBlur={() => setLeft(true)}
          onChange={(e) => {
            const text = e.target.value;
            setTyped(text);
            if (text.trim() === "") change({ age: null });
            else if (isAge(Number(text))) change({ age: Number(text) });
          }}
          className={`${fieldLook} h-11.5`}
        />
      )}
    </Labelled>
  );
}

function Swatches({ persona, change }: EditorProps) {
  const { t } = useTranslation();
  const scheme = useScheme();
  return (
    <fieldset>
      <legend className="pb-1.5 text-sm font-semibold text-ink3">
        {t("look.colour")}: <span className="text-ink">{t(`look.spots.${persona.spot}`)}</span>
      </legend>
      <div className="-ml-1 flex flex-wrap">
        {spotNames.map((s) => (
          <label key={s} title={t(`look.spots.${s}`)} className="grid size-11 cursor-pointer place-items-center rounded-full has-focus-visible:outline-2 has-focus-visible:outline-spot">
            <input type="radio" name="spot" className="peer sr-only" checked={persona.spot === s} onChange={() => change({ spot: s })} aria-label={t(`look.spots.${s}`)} />
            <span style={{ background: spotOn(s, scheme).spot }} className="size-7 rounded-full ring-offset-[3px] ring-offset-bg peer-checked:ring-[2.5px] peer-checked:ring-ink" />
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** What people see of the persona. */
export function LookSection({ persona, change, isNew }: EditorProps) {
  const { t } = useTranslation();
  const text = (key: "name" | "tagline") => (e: React.ChangeEvent<HTMLInputElement>) => change({ [key]: e.target.value } satisfies Partial<Persona>);
  // On a phone the keyboard would cover the ready-made people above the field.
  return (
    <>
      <div className="grid grid-cols-[1fr_7rem] gap-3 md:grid-cols-[1fr_9rem]">
        <Labelled label={t("look.name")}>{(ids) => <input {...ids} type="text" autoFocus={isNew && window.matchMedia("(pointer: fine)").matches} autoComplete="off" maxLength={80} value={persona.name} onChange={text("name")} className={`${fieldLook} h-11.5`} />}</Labelled>
        <AgeField persona={persona} change={change} />
      </div>
      <Labelled label={t("look.tagline")}>
        {(ids) => <input {...ids} type="text" autoComplete="off" maxLength={160} placeholder={t("look.taglineHint")} value={persona.tagline} onChange={text("tagline")} className={`${fieldLook} h-11.5`} />}
      </Labelled>
      <PortraitField persona={persona} change={change} />
      <Swatches persona={persona} change={change} />
      <Segmented label={t("look.font")} value={persona.font} change={(font) => change({ font })} choices={personaFonts.map((f) => ({ value: f, label: t(`look.fonts.${f}`), className: fontClass[f] }))} />
    </>
  );
}
