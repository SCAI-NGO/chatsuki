// SPDX-License-Identifier: AGPL-3.0-or-later
import { MessageCircle } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { buttonLook } from "../ui/controls";
import { BackLink } from "../ui/Page";
import { Picture } from "./Face";
import { fontClass } from "./looks";
import type { Persona } from "./persona";

/** The top of a persona's page: who it is, as its look has it. */
export function Hero({ persona, back, chat }: { persona: Persona; back?: string; /** Where a chat with it is. */ chat?: string }) {
  const { t } = useTranslation();
  const name = persona.name || t("gallery.unnamed");
  return (
    <div className="relative h-[250px] overflow-hidden bg-tint">
      {back && <BackLink to={back} className="absolute top-1.5 left-1 z-10" />}
      <div className="absolute inset-y-0 right-0 w-[min(62%,430px)] [clip-path:polygon(16%_0,100%_0,100%_100%,0_100%)]">
        <Picture persona={persona} alt={t("persona.portraitOf", { name })} />
      </div>
      <div aria-hidden="true" className="halftone absolute inset-y-0 left-0 w-1/2 opacity-[.13] [mask:linear-gradient(20deg,#000,transparent_62%)]" />
      <div className="absolute bottom-5 left-4 max-w-[42%] md:left-[max(24px,calc(50%-336px))] md:max-w-[46%]">
        <h1 className="line-clamp-3 font-display text-[2rem] leading-none font-black [overflow-wrap:anywhere] md:text-[2.375rem]">{name}</h1>
        {persona.tagline && <p className={`line-clamp-4 pt-2 leading-snug text-ink2 ${fontClass[persona.font]} ${persona.font === "handwriting" ? "text-xl" : ""}`}>{persona.tagline}</p>}
        {chat && (
          <Link to={chat} className={`${buttonLook("main")} mt-3`}>
            <MessageCircle size={18} />
            {t("talk.chat")}
          </Link>
        )}
      </div>
    </div>
  );
}
