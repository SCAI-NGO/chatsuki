// SPDX-License-Identifier: AGPL-3.0-or-later
import { FileUp } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { create } from "zustand";
import { formatLocale } from "../i18n/i18n";
import { UnreadableFile } from "../import/archive";
import { type Foreign, ownPersona, parcelFrom } from "../import/foreign";
import type { Opened } from "../import/open";
import { countedKinds, countsOf, leftKinds, type Parcel } from "../import/parcel";
import type { Report } from "../import/write";
import { PassphraseForm } from "../lock/PassphraseForm";
import { keepImport, useData } from "../state/data";
import { useHidePrivate, useShownPersonas } from "../state/privacy";
import { stillUsed } from "../state/vault";
import { matches } from "../search/find";
import { Block } from "../ui/Block";
import { Button, fieldLook, Labelled } from "../ui/controls";

type State =
  | { at: "start"; trouble?: "unreadable" | "failed" }
  | { at: "reading" }
  | { at: "locked"; name: string; unlock: Extract<Opened, { kind: "locked" }>["unlock"] }
  | { at: "foreign"; foreign: Foreign }
  | { at: "ready"; parcel: Parcel }
  | { at: "running"; share: number }
  | { at: "done"; parcel: Parcel; report: Report };

/** Not in the page: an import goes on, and says how it went, while somebody looks at something else. */
export const useImport = create<{ now: State }>(() => ({ now: { at: "start" } }));
const go = (now: State) => useImport.setState({ now });

async function read(file: File): Promise<void> {
  go({ at: "reading" });
  try {
    const { openExport } = await import("../import/open");
    const opened = await openExport(file);
    if (opened.kind === "parcel") go({ at: "ready", parcel: opened.parcel });
    else if (opened.kind === "foreign") go({ at: "foreign", foreign: opened.foreign });
    else go({ at: "locked", name: file.name, unlock: opened.unlock });
  } catch (e) {
    console.warn(e instanceof UnreadableFile ? e.message : e);
    go({ at: "start", trouble: "unreadable" });
  }
}

async function run(parcel: Parcel): Promise<void> {
  go({ at: "running", share: 0 });
  try {
    const report = await keepImport(parcel, (share) => {
      // Nobody touches the app while they wait, and it mustn't lock on what they wait for.
      stillUsed();
      go({ at: "running", share });
    });
    go({ at: "done", parcel, report });
  } catch (e) {
    console.warn(e);
    go({ at: "start", trouble: "failed" });
  }
}

const shown = (n: number) => n.toLocaleString(formatLocale());
const box = "grid gap-3 rounded-xl p-4 ring-[1.5px] ring-inset ring-line";

function Numbers({ of }: { of: readonly [label: string, n: number][] }) {
  return (
    <dl className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-1">
      {of.map(([label, n]) => (
        <div key={label} className="col-span-2 grid grid-cols-subgrid">
          <dt>{label}</dt>
          <dd className="text-right font-semibold text-ink tabular-nums">{shown(n)}</dd>
        </div>
      ))}
    </dl>
  );
}

/** What the file keeps to itself: said before the import, so that nobody deletes the file too early. */
function Stays({ parcel, portraits = 0 }: { parcel: Parcel; portraits?: number }) {
  const { t } = useTranslation();
  const hide = useHidePrivate();
  const left = leftKinds.flatMap((kind): [string, number][] => (parcel.left[kind] ? [[t(`import.left.${kind}`), parcel.left[kind]]] : []));
  if (portraits > 0) left.push([t("import.noPortrait"), portraits]);
  if (parcel.missing.length > 0) left.push([t("import.missing"), parcel.missing.length]);
  if (left.length === 0) return null;
  return (
    <div className="grid gap-2 border-t border-line pt-3 text-sm">
      <b className="text-ink">{t("import.stays")}</b>
      <p>{t("import.staysText")}</p>
      <Numbers of={left} />
      {/* Their names tell what private chats are about. */}
      {parcel.missing.length > 0 && !hide && (
        <ul className="max-h-48 list-disc overflow-y-auto pl-5">
          {parcel.missing.map((name, i) => (
            <li key={i} className="break-words">
              {name}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Ready({ parcel, back }: { parcel: Parcel; back: () => void }) {
  const { t } = useTranslation();
  const counts = countsOf(parcel);
  return (
    <div className={box}>
      <b className="text-ink">{t("import.inFile", { from: parcel.from })}</b>
      <Numbers of={countedKinds.filter((k) => counts[k] > 0).map((k) => [t(`import.${k}`), counts[k]])} />
      <Stays parcel={parcel} />
      <p className="text-sm">{t("import.keeps")}</p>
      <div className="flex flex-wrap gap-2">
        <Button look="main" onClick={() => void run(parcel)}>
          {t("import.start")}
        </Button>
        <Button onClick={back}>{t("common.cancel")}</Button>
      </div>
    </div>
  );
}

/** Chats of another app: with whom they were, and which of them are to come. */
function Choose({ foreign, back }: { foreign: Foreign; back: () => void }) {
  const { t } = useTranslation();
  const personas = useShownPersonas();
  const everybody = useData((d) => d.personas);
  const own = ownPersona(foreign.from);
  const [persona, setPersona] = useState(personas.some((p) => p.id === own) ? own : "");
  const [chosen, setChosen] = useState<ReadonlySet<string>>(() => new Set(foreign.chats.map((c) => c.id)));
  const [typed, setTyped] = useState("");
  const count = useId();
  const found = foreign.chats.filter((c) => !typed.trim() || matches(c.title, typed));
  const all = found.length > 0 && found.every((c) => chosen.has(c.id));
  const choose = (ids: readonly string[], on: boolean) => {
    const next = new Set(chosen);
    for (const id of ids) if (on) next.add(id); else next.delete(id);
    setChosen(next);
  };
  const day = new Intl.DateTimeFormat(formatLocale(), { dateStyle: "medium" });
  const line = "flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2 hover:bg-soft";
  return (
    <form
      className={box}
      onSubmit={(e) => {
        e.preventDefault();
        void run(parcelFrom(foreign, chosen, persona || null, everybody));
      }}
    >
      <b className="text-ink">{t("import.inFile", { from: foreign.from })}</b>
      <Labelled label={t("import.who")}>
        {(ids) => (
          <select {...ids} value={persona} onChange={(e) => setPersona(e.target.value)} className={`${fieldLook} h-11.5`}>
            {!personas.some((p) => p.id === own) && <option value="">{t("import.somebodyNew", { name: foreign.from })}</option>}
            {personas.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name || t("gallery.unnamed")}
              </option>
            ))}
          </select>
        )}
      </Labelled>
      <fieldset className="min-w-0">
        <legend className="pb-1.5 text-sm font-semibold text-ink3">{t("import.which")}</legend>
        <input type="search" aria-label={t("import.find")} placeholder={t("import.find")} autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} className={`${fieldLook} h-11.5`} />
        <label className={`${line} mt-2 font-semibold text-ink`}>
          <input type="checkbox" className="size-5 accent-spot" checked={all} disabled={found.length === 0} onChange={() => choose(found.map((c) => c.id), !all)} />
          {t("import.all")}
        </label>
        <ul className="max-h-96 overflow-y-auto border-y border-line">
          {found.map((c) => (
            // Hundreds are common, thousands happen: what isn't in sight isn't laid out.
            <li key={c.id} className="[contain-intrinsic-size:auto_2.75rem] [content-visibility:auto]">
              <label className={line}>
                <input type="checkbox" className="size-5 flex-none accent-spot" checked={chosen.has(c.id)} onChange={() => choose([c.id], !chosen.has(c.id))} />
                <span className="min-w-0 flex-1 truncate">{c.title || t("import.unnamed")}</span>
                {c.usedAt > 0 && <span className="flex-none text-sm text-ink3">{day.format(c.usedAt)}</span>}
              </label>
            </li>
          ))}
          {found.length === 0 && <li className="px-2 py-3">{t("search.none")}</li>}
        </ul>
      </fieldset>
      <p id={count} role="status" className="text-sm">
        {t("import.chosen", { n: shown(chosen.size) })}
      </p>
      <p className="text-sm">{t("import.keeps")}</p>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" look="main" disabled={chosen.size === 0} aria-describedby={count}>
          {t("import.start")}
        </Button>
        <Button onClick={back}>{t("common.cancel")}</Button>
      </div>
    </form>
  );
}

function Done({ parcel, report: { held, added, whole, pictures, general } }: { parcel: Parcel; report: Report }) {
  const { t } = useTranslation();
  const hide = useHidePrivate();
  const remembers = parcel.notes.length > 0 && parcel.personas.some((p) => parcel.vaults.some((v) => p.vaults.some((g) => g.vault === v.id) && v.about === t("import.vaultAbout")));
  return (
    <div className={box}>
      <p role={whole ? "status" : "alert"} className={`font-semibold ${whole ? "text-ink" : "text-danger"}`}>
        {whole ? t("import.done") : t("import.partly")}
      </p>
      <table className="w-full">
        <thead className="text-sm text-ink3">
          <tr>
            <td />
            <th scope="col" className="pl-4 text-right font-normal">
              {t("import.added")}
            </th>
            <th scope="col" className="pl-4 text-right font-normal">
              {t("import.already")}
            </th>
          </tr>
        </thead>
        <tbody>
          {countedKinds
            .filter((k) => held[k] > 0)
            .map((k) => (
              <tr key={k}>
                <th scope="row" className="py-0.5 text-left font-normal">
                  {t(`import.${k}`)}
                </th>
                <td className="text-right font-semibold text-ink tabular-nums">{shown(added[k])}</td>
                <td className="text-right tabular-nums">{shown(held[k] - added[k])}</td>
              </tr>
            ))}
        </tbody>
      </table>
      {hide && [...parcel.personas, ...parcel.vaults].some((x) => x.adult) && <p>{t("import.hidden")}</p>}
      {added.personas > 0 && <p>{t("import.aboutModel")}</p>}
      {remembers && <p>{t("import.aboutMemory")}</p>}
      {general === "kept" && <p>{t("import.generalKept")}</p>}
      <Stays parcel={parcel} portraits={pictures} />
    </div>
  );
}

const sources = ["Chatsundere", "ChatGPT", "Grok", "Chatsune"] as const;

/** Settings › Import: chats, personas and notes from another app's file. */
export function Import() {
  const { t } = useTranslation();
  const now = useImport((s) => s.now);
  const input = useRef<HTMLInputElement>(null);
  const back = () => go({ at: "start" });
  // What was read and not taken isn't kept in memory.
  useEffect(
    () => () => {
      const { at } = useImport.getState().now;
      if (at !== "running") go({ at: "start" });
    },
    [],
  );
  return (
    <Block title={t("import.title")}>
      <p>{t("import.text")}</p>
      {now.at === "start" && (
        <dl className="grid gap-2">
          {sources.map((s) => (
            <div key={s}>
              <dt className="font-semibold text-ink">{s}</dt>
              <dd>{t(`import.from${s}`)}</dd>
            </div>
          ))}
        </dl>
      )}
      {now.at === "start" && now.trouble && (
        <p role="alert" className="text-danger">
          {t(`import.${now.trouble}`)}
        </p>
      )}
      {(now.at === "start" || now.at === "done") && (
        <Button className="order-last justify-self-start" onClick={() => input.current!.click()}>
          <FileUp size={18} />
          {now.at === "done" ? t("import.another") : t("import.choose")}
        </Button>
      )}
      <input
        ref={input}
        type="file"
        hidden
        data-testid="import"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void read(file);
        }}
      />
      {now.at === "reading" && <p role="status">{t("import.reading")}</p>}
      {now.at === "locked" && (
        <div className={box}>
          <b className="font-semibold break-words text-ink">{now.name}</b>
          <PassphraseForm
            known={t("import.password")}
            action={t("lock.open")}
            cancel={back}
            submit={async ({ known }) => {
              try {
                const parcel = await now.unlock(known);
                if (!parcel) return t("import.wrong");
                go({ at: "ready", parcel });
              } catch (e) {
                if (!(e instanceof UnreadableFile)) throw e;
                go({ at: "start", trouble: "unreadable" });
              }
              return undefined;
            }}
          />
        </div>
      )}
      {now.at === "foreign" && <Choose foreign={now.foreign} back={back} />}
      {now.at === "ready" && <Ready parcel={now.parcel} back={back} />}
      {now.at === "running" && (
        <div className={box}>
          <p role="status">{t("import.running")}</p>
          <progress aria-label={t("import.running")} value={now.share} max={1} className="h-2 w-full accent-spot" />
        </div>
      )}
      {now.at === "done" && <Done parcel={now.parcel} report={now.report} />}
    </Block>
  );
}
