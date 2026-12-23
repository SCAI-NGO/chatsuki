// SPDX-License-Identifier: AGPL-3.0-or-later
import { contextOf, type Effort, effortsOf, type Offer, type Profile, tokensOfCheck, usesTools } from "@chatsuki/models";
import { useEffect, useId } from "react";
import { useTranslation } from "react-i18next";
import { formatLocale } from "../i18n/i18n";
import { check, freshen, isFree, loadOffers, useModels } from "../state/models";
import { Button, Segmented } from "../ui/controls";
import { type Connection, knownId, type ModelRef, nameOf, sameModel, shortModel } from "./records";
import { Trouble } from "./Trouble";

export const count = (n: number) => new Intl.NumberFormat(formatLocale(), { notation: "compact", maximumFractionDigits: 0 }).format(n);

function Facts({ profile }: { profile: Profile | null | undefined }) {
  const { t } = useTranslation();
  if (!profile) return null;
  const room = contextOf(profile);
  const facts = [
    effortsOf(profile.sends).length > 0 && t("models.thinks"),
    (usesTools(profile, "default") || usesTools(profile, "off")) && t("models.tools"),
    profile.pictures === "yes" && t("models.pictures"),
    room && t("models.context", { n: count(room) }),
  ];
  return <small className="block text-sm text-ink3">{facts.filter(Boolean).join(" · ")}</small>;
}

/** How far a model's check is, or how to begin one. */
export function CheckState({ model }: { model: ModelRef }) {
  const { t } = useTranslation();
  const id = knownId(model);
  const state = useModels((m) => m.checks.get(id));
  const profile = useModels((m) => m.known.get(id)?.profile);
  // So that it is shown anew once the list is there, which says whether asking costs.
  useModels((m) => m.offered.get(model.connection));
  if (state && "done" in state)
    return (
      <div role="status" className="grid gap-1.5 text-sm text-ink2">
        {t("models.checking")}
        <span aria-hidden="true" className="h-1.5 w-full max-w-72 overflow-hidden rounded-full bg-line">
          <span style={{ width: `${(100 * state.done) / state.of}%` }} className="block h-full min-w-2 rounded-full bg-spot transition-[width]" />
        </span>
      </div>
    );
  const free = isFree(model);
  return (
    <div className="grid justify-items-start gap-2 text-sm text-ink2">
      {state && <Trouble failure={state} />}
      {!profile && <p>{free ? t("models.unchecked") : t("models.uncheckedPaid", { n: count(tokensOfCheck) })}</p>}
      {profile?.lacks.map((l) => <p key={l}>{t(l === "tool parser" ? "models.lacksTools" : "models.lacksThinking")}</p>)}
      <Button onClick={() => void check(model)}>{profile ? t("models.checkAgain") : t("models.check")}</Button>
    </div>
  );
}

/** One connection's models to choose from. */
export function Offers({ connection, chosen, choose }: { connection: Connection; chosen: ModelRef | null; choose: (model: ModelRef) => void }) {
  const { t } = useTranslation();
  const name = useId();
  const offered = useModels((m) => m.offered.get(connection.id));
  const known = useModels((m) => m.known);
  useEffect(() => void loadOffers(connection.id), [connection.id]);
  if (!offered || offered === "asking") return <p role="status" className="py-2 text-sm text-ink3">{t("models.asking")}</p>;
  if (!Array.isArray(offered))
    return (
      <div className="grid justify-items-start gap-3 py-2">
        <Trouble failure={offered} address={connection.address} way={connection.way} />
        <Button onClick={() => void loadOffers(connection.id)}>{t("start.again")}</Button>
      </div>
    );
  if (offered.length === 0) return <p className="py-2 text-sm text-ink2">{t("models.none")}</p>;
  const pick = (o: Offer) => {
    const model = { connection: connection.id, model: o.id };
    choose(model);
    void freshen(model);
  };
  return (
    <div role="radiogroup" aria-label={nameOf(connection)} className="-mx-2.5">
      {offered.map((o) => (
        <label key={o.id} className="flex min-h-12 cursor-pointer items-center gap-3 rounded-xl px-2.5 py-1.5 hover:bg-soft has-focus-visible:outline-2 has-focus-visible:outline-spot">
          <input type="radio" name={name} checked={sameModel(chosen, { connection: connection.id, model: o.id })} onChange={() => pick(o)} className="size-4.5 flex-none accent-spot" />
          <span className="min-w-0 leading-snug">
            <b className="block font-semibold [overflow-wrap:anywhere]">{shortModel(o.id)}</b>
            <Facts profile={known.get(knownId({ connection: connection.id, model: o.id }))?.profile} />
            {o.elsewhere && <small className="block text-sm text-ink3">{t("models.elsewhere")}</small>}
          </span>
        </label>
      ))}
    </div>
  );
}

/** Every model there is, by connection. */
export function ModelList({ chosen, choose }: { chosen: ModelRef | null; choose: (model: ModelRef) => void }) {
  const connections = useModels((m) => m.connections);
  return connections.map((c) => (
    <section key={c.id} aria-label={nameOf(c)}>
      <h3 className="pb-1 text-sm font-semibold text-ink3">{nameOf(c)}</h3>
      <Offers connection={c} chosen={chosen} choose={choose} />
    </section>
  ));
}

/** How long a model thinks, as far as it can be told. */
export function EffortChoice({ profile, value, change }: { profile: Profile | null; value: Effort; change: (effort: Effort) => void }) {
  const { t } = useTranslation();
  const all = profile ? effortsOf(profile.sends) : [];
  if (all.length < 2) return profile ? <p className="text-sm text-ink2">{all.length ? t("models.alwaysThinks") : t("models.neverThinks")}</p> : null;
  return <Segmented label={t("models.effort")} value={value} choices={all.map((e) => ({ value: e, label: t(`efforts.${e}`) }))} change={change} />;
}
