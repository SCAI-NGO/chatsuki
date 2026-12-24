// SPDX-License-Identifier: AGPL-3.0-or-later
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate } from "react-router-dom";
import akane from "../personas/starters/akane.webp";
import ilse from "../personas/starters/ilse.webp";
import juno from "../personas/starters/juno.webp";
import { sayAdult } from "../state/data";
import { placeOf } from "../state/install";
import { Button } from "../ui/controls";
import { useTitle } from "../ui/hooks";

// Slanted like the gallery's panels: each picture's left edge and width in percent, and its corners.
const pictures = [
  { src: akane, left: "0%", width: "40%", clipPath: "polygon(0 0, 100% 0, 82% 100%, 0 100%)" },
  { src: juno, left: "30.5%", width: "41%", clipPath: "polygon(26% 0, 100% 0, 82% 100%, 8% 100%)" },
  { src: ilse, left: "60%", width: "40%", clipPath: "polygon(29% 0, 100% 0, 100% 100%, 11% 100%)" },
];

/** What Chatsuki is and who it is for: shown until somebody says to be an adult, before anything else can be done. */
export function Welcome() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [goingTo, setGoingTo] = useState<string>();
  useTitle("");
  // Only once the address is there: the app would open the old one first, and "/" leads away to the gallery.
  useEffect(() => {
    if (goingTo && pathname === goingTo) void sayAdult();
  }, [goingTo, pathname]);
  return (
    <main className="mx-auto grid min-h-dvh max-w-[460px] content-start px-5 pt-6 pb-10 md:content-center">
      <div aria-hidden="true" className="relative h-52 overflow-hidden">
        {pictures.map(({ src, ...place }) => (
          <img key={src} src={src} alt="" style={place} className="absolute top-0 h-full object-cover object-[50%_20%]" />
        ))}
      </div>
      <h1 className="pt-6 pb-3 font-display text-[clamp(1.75rem,8vw,2.25rem)] leading-tight font-black">{t("welcome.title")}</h1>
      <p className="pb-6 text-ink2">{t("welcome.text")}</p>
      {placeOf() === "iphone" && (
        <p className="mb-6 rounded-xl bg-soft px-4 py-3 text-sm text-ink2">
          {t("install.first")} {t("install.iphone")}
        </p>
      )}
      <div className="grid gap-2.5">
        <Button look="main" className="min-h-13 py-2" onClick={() => void sayAdult()}>
          {t("welcome.adult")}
        </Button>
        {(["import", "backup"] as const).map((place) => (
          <Button
            key={place}
            className="min-h-13 py-2"
            onClick={() => {
              setGoingTo(`/settings/${place}`);
              navigate(`/settings/${place}`);
            }}
          >
            {t(place === "import" ? "welcome.import" : "welcome.restore")}
          </Button>
        ))}
      </div>
      <p className="pt-2.5 text-sm text-ink3">{t("welcome.confirm")}</p>
    </main>
  );
}
