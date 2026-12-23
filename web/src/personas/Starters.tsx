// SPDX-License-Identifier: AGPL-3.0-or-later
import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate } from "react-router-dom";
import { fillDraft, isUntouched, useDraft } from "../state/draft";
import { fromStarter, type Starter, starters } from "./starters";

/** The people who come with Chatsuki. One tap fills in a new persona; nothing is kept before it is created. */
export function Starters() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const wanted = useRef<string>(null);
  const take = async (starter: Starter) => {
    wanted.current = starter.id;
    const persona = await fromStarter(starter, t(`starters.taglines.${starter.id}`));
    // Another one was tapped meanwhile, or somebody began to type.
    if (wanted.current !== starter.id || !isUntouched(useDraft.getState())) return;
    fillDraft(persona);
    if (pathname !== "/personas/new") navigate("/personas/new");
  };
  return (
    <section aria-labelledby="starters-title" className="text-left">
      <h2 id="starters-title" className="font-semibold">
        {t("starters.title")}
      </h2>
      <p className="text-sm text-ink3">{t("starters.text")}</p>
      {(["ongoing", "topic"] as const).map((mode) => (
        <div key={mode} role="group" aria-labelledby={`starters-${mode}`} className="pt-3">
          <h3 id={`starters-${mode}`} className="pb-1 text-sm font-semibold text-ink3">
            {t(mode === "ongoing" ? "starters.company" : "starters.expertise")}
          </h3>
          <ul className="-mx-2 grid grid-cols-2 gap-x-2 max-[22rem]:grid-cols-1">
            {starters
              .filter((s) => s.chatMode === mode)
              .map((s) => (
                <li key={s.id}>
                  <button type="button" onClick={() => void take(s)} className="flex min-h-16 w-full items-center gap-3 rounded-xl p-2 text-left hover:bg-soft">
                    <img src={s.picture} alt="" className="size-12 flex-none rounded-full object-cover object-[50%_18%]" />
                    <span className="min-w-0 leading-snug">
                      <b className="block font-semibold">{s.name}</b>
                      <small className="block text-[0.8125rem] text-ink3">{t(`starters.taglines.${s.id}`)}</small>
                    </span>
                  </button>
                </li>
              ))}
          </ul>
        </div>
      ))}
    </section>
  );
}
