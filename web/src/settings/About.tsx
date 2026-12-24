// SPDX-License-Identifier: AGPL-3.0-or-later
import { ExternalLink } from "lucide-react";
import { useTranslation } from "react-i18next";
import { install, placeOf, useOffer } from "../state/install";
import { loadAnew, useVersion } from "../state/version";
import { Block } from "../ui/Block";
import { Button, buttonLook } from "../ui/controls";
import { Logo } from "../ui/Logo";

const repository = "https://github.com/SCAI-NGO/chatsuki";

function AsApp() {
  const { t } = useTranslation();
  const { kept } = useVersion();
  const { offer } = useOffer();
  const place = placeOf();
  return (
    <Block title={t("install.title")}>
      <p>{place === "app" ? t("install.is") : t("install.text")}</p>
      {offer ? (
        <Button look="main" className="justify-self-start" onClick={install}>
          {t("install.install")}
        </Button>
      ) : (
        place !== "app" && <p>{t(`install.${place}`)}</p>
      )}
      {(place === "iphone" || place === "mac") && <p>{t("install.apart")}</p>}
      <p>{kept ? t("install.kept") : t("install.notKept")}</p>
    </Block>
  );
}

export function About() {
  const { t } = useTranslation();
  const { fresh } = useVersion();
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
      {fresh && (
        <div className="grid justify-items-start gap-3 text-ink2">
          <p>{t("version.fresh")}</p>
          <Button look="main" onClick={loadAnew}>
            {t("version.load")}
          </Button>
        </div>
      )}
      <AsApp />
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
