// SPDX-License-Identifier: AGPL-3.0-or-later
import { Library, Plus } from "lucide-react";
import { type FormEvent, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router-dom";
import { Face } from "../personas/Face";
import { addVault, useNotes } from "../state/notes";
import { useShownPersonas, useShownVaults } from "../state/privacy";
import { Button, fieldLook, Labelled } from "../ui/controls";
import { Empty, Page } from "../ui/Page";
import { vaultNameProblem } from "./note";

function NewVault({ close }: { close: () => void }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const all = useNotes((d) => d.vaults);
  const [name, setName] = useState("");
  const problem = vaultNameProblem(name, all);
  const make = (e: FormEvent) => {
    e.preventDefault();
    // Straight to who may use it, which is what comes next.
    if (!problem) void addVault(name).then((v) => navigate(`/vaults/${v.id}`, { state: { settings: true } }));
  };
  return (
    <form onSubmit={make} className="w-full pb-5 text-left">
      <Labelled label={t("vaults.name")} error={problem && problem !== "missing" ? t(`vaults.problems.${problem}`) : undefined}>
        {(ids) => <input {...ids} type="text" autoFocus autoComplete="off" maxLength={80} placeholder={t("vaults.nameHint")} value={name} onChange={(e) => setName(e.target.value)} className={`${fieldLook} h-11`} />}
      </Labelled>
      <div className="flex gap-2 pt-3">
        <Button look="main" type="submit" disabled={Boolean(problem)}>
          {t("persona.create")}
        </Button>
        <Button onClick={close}>{t("common.cancel")}</Button>
      </div>
    </form>
  );
}

/** All vaults, with the personas that may use each. */
export function VaultsPage() {
  const { t } = useTranslation();
  const vaults = useShownVaults();
  const personas = useShownPersonas();
  const [making, setMaking] = useState(false);
  const add = !making && (
    <Button onClick={() => setMaking(true)}>
      <Plus size={18} />
      {t("vaults.new")}
    </Button>
  );
  const form = making && <NewVault close={() => setMaking(false)} />;
  if (vaults.length === 0)
    return (
      <Page title={t("nav.vaults")}>
        <Empty title={t("vaults.emptyTitle")} text={t("vaults.emptyText")}>
          {add}
          {form}
        </Empty>
      </Page>
    );
  return (
    <Page title={t("nav.vaults")} action={add}>
      <div className="mx-auto max-w-[720px] px-4 pt-4 pb-10 md:px-6">
        {form}
        <ul>
          {vaults.map((v) => (
            <li key={v.id}>
              <Link to={`/vaults/${v.id}`} className="-mx-2.5 flex min-h-16 items-center gap-3 rounded-xl px-2.5 py-2 hover:bg-soft">
                <span className="grid size-11 flex-none place-items-center rounded-[11px] bg-soft text-ink2">
                  <Library size={20} strokeWidth={1.75} />
                </span>
                <span className="min-w-0 flex-1 leading-snug">
                  <b className="block truncate font-semibold">{v.name}</b>
                  {v.about && <small className="block truncate text-sm text-ink3">{v.about}</small>}
                </span>
                <span className="flex flex-none -space-x-2">
                  {personas
                    .filter((p) => p.vaults.some((g) => g.vault === v.id))
                    .slice(0, 4)
                    .map((p) => (
                      <span key={p.id} className="rounded-full ring-2 ring-bg">
                        <Face persona={p} size={28} />
                      </span>
                    ))}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </Page>
  );
}
