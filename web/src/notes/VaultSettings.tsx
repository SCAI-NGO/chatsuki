// SPDX-License-Identifier: AGPL-3.0-or-later
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { Face } from "../personas/Face";
import { changePersona } from "../state/data";
import { changeVault, trashVault, useNotes } from "../state/notes";
import { useHidePrivate, useShownPersonas } from "../state/privacy";
import { Block } from "../ui/Block";
import { Confirmed } from "../ui/Confirmed";
import { fieldLook, Labelled, Switch } from "../ui/controls";
import { AccessList } from "./AccessList";
import { type NoteVault, vaultNameProblem, withAccess } from "./note";

/** Its name, who may use it, and everything else that holds for the whole vault. */
export function VaultSettings({ vault }: { vault: NoteVault }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const all = useNotes((d) => d.vaults);
  const personas = useShownPersonas();
  const hide = useHidePrivate();
  // What is typed stays, also where it can't be the name.
  const [name, setName] = useState(vault.name);
  const others = all.filter((v) => v.id !== vault.id);
  const problem = vaultNameProblem(name, others);
  return (
    <div className="mx-auto grid max-w-[720px] gap-6 px-4 py-6 md:px-6">
      <Labelled label={t("vaults.name")} error={problem && t(`vaults.problems.${problem}`)}>
        {(ids) => (
          <input
            {...ids}
            type="text"
            autoComplete="off"
            maxLength={80}
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              if (!vaultNameProblem(e.target.value, others)) changeVault(vault.id, { name: e.target.value.trim() });
            }}
            className={`${fieldLook} h-11`}
          />
        )}
      </Labelled>
      <Labelled label={t("vaults.about")}>
        {(ids) => <input {...ids} type="text" autoComplete="off" placeholder={t("vaults.aboutHint")} value={vault.about} onChange={(e) => changeVault(vault.id, { about: e.target.value })} className={`${fieldLook} h-11`} />}
      </Labelled>
      <Block title={t("vaults.who")}>
        <p>{t("access.text")}</p>
        {personas.length === 0 ? (
          <p className="text-ink3">{t("vaults.whoNone")}</p>
        ) : (
          <AccessList
            rows={personas.map((p) => ({ id: p.id, picture: <Face persona={p} size={40} />, name: p.name || t("gallery.unnamed"), about: p.tagline, access: p.vaults.find((g) => g.vault === vault.id)?.access }))}
            change={(id, access) => changePersona(id, { vaults: withAccess(personas.find((p) => p.id === id)!.vaults, vault.id, access) })}
          />
        )}
      </Block>
      <Switch label={t("vaults.private")} hint={hide ? t("character.adultHidden") : t("vaults.privateText")} disabled={hide} on={vault.adult} change={(adult) => changeVault(vault.id, { adult })} />
      <Block title={t("vaults.remove")}>
        <p>{t("vaults.removeText", { name: vault.name })}</p>
        <Confirmed
          action={t("vaults.remove")}
          question={t("remove.question", { name: vault.name })}
          why={t("remove.trashText")}
          run={() => void trashVault(vault.id).then(() => navigate("/vaults", { replace: true }))}
        />
      </Block>
    </div>
  );
}
