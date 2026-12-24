// SPDX-License-Identifier: AGPL-3.0-or-later
import { useEffect, useId } from "react";
import { useTranslation } from "react-i18next";
import { direct, loadWays, sameWay, useWays, type Way } from "../net/ways";

/**
 * How a server is reached, with what each way means for who can read along. Shown only where there is more than one
 * way, or where another than the direct one was chosen.
 */
export function WayChoice({ way, change, address }: { way: Way; change: (way: Way) => void; address: string | undefined }) {
  const { t } = useTranslation();
  const name = useId();
  const { offered, asked } = useWays();
  useEffect(() => void loadWays(), []);
  // Its address is made up for this way, so it has no other.
  if (way.by === "service")
    return (
      <div className="leading-snug">
        <h4 className="pb-1.5 text-sm font-semibold text-ink3">{t("models.way")}</h4>
        <p className="font-semibold [overflow-wrap:anywhere]">{way.at}</p>
        <p className="text-sm text-ink3">{t("models.wayHome")}</p>
      </div>
    );
  if (offered.length === 0 && way.by === "direct") return null;
  const plain = address?.startsWith("http:");
  const rows = [
    { way: direct, label: t("models.wayDirect"), text: t("models.wayDirectText"), closed: false },
    ...offered.map((o) => ({ way: o.way, label: o.name, text: plain ? t(o.way.by === "home" ? "models.wayPlainHome" : "models.wayPlain") : `${o.online ? "" : `${t("models.wayOffline")}. `}${o.reads ? t("models.wayReads") : t("models.wayHome")}`, closed: Boolean(plain) })),
  ];
  // The chosen one is gone, and nobody must take the direct one for it.
  if (asked && !rows.some((r) => sameWay(r.way, way))) rows.push({ way, label: t("trouble.away"), text: t("trouble.awayWhy"), closed: false });
  return (
    <fieldset>
      <legend className="pb-1.5 text-sm font-semibold text-ink3">{t("models.way")}</legend>
      <div className="-mx-2.5">
        {rows.map((r, n) => (
          <label key={`${r.way.by} ${"id" in r.way ? r.way.id : ""}`} className="flex min-h-12 items-start gap-3 rounded-xl px-2.5 py-2 has-enabled:cursor-pointer has-enabled:hover:bg-soft has-focus-visible:outline-2 has-focus-visible:outline-spot">
            <input type="radio" name={name} checked={sameWay(r.way, way)} disabled={r.closed} aria-describedby={`${name}-${n}`} onChange={() => change(r.way)} className="mt-0.5 size-4.5 flex-none accent-spot" />
            <span className="min-w-0 leading-snug">
              <span className={`font-semibold [overflow-wrap:anywhere] ${r.closed ? "text-ink3" : ""}`}>{r.label}</span>
              <small id={`${name}-${n}`} className="block text-sm text-ink3">
                {r.text}
              </small>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
