// SPDX-License-Identifier: AGPL-3.0-or-later
import { ExternalLink } from "lucide-react";
import { useTranslation } from "react-i18next";
import { buttonLook } from "../ui/controls";
import { Logo } from "../ui/Logo";

const repository = "https://github.com/SCAI-NGO/chatsuki";

export function About() {
  const { t } = useTranslation();
  const { version, commit } = __VERSION__;
  // The source of exactly this build, which the AGPL gives everyone who uses it over a network.
  const source = commit ? `${repository}/tree/${commit}` : repository;
  return (
    <>
      <div className="flex items-center gap-4">
        <Logo size={56} />
        <div>
          <p className="font-display text-2xl font-black">Chatsuki</p>
          <p className="text-ink3">
            {t("about.version", { version })}
            {commit && <code className="pl-2 text-sm">{commit.slice(0, 7)}</code>}
          </p>
        </div>
      </div>
      <p className="text-ink2">{t("about.free")}</p>
      <div className="flex flex-wrap gap-2">
        {([["source", source], ["licence", `${repository}/blob/${commit || "master"}/LICENSE`]] as const).map(([name, href]) => (
          <a key={name} href={href} target="_blank" rel="noreferrer" className={buttonLook("quiet")}>
            {t(`about.${name}`)}
            <ExternalLink size={16} />
          </a>
        ))}
      </div>
    </>
  );
}
