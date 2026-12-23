// SPDX-License-Identifier: AGPL-3.0-or-later
import { type CSSProperties, useEffect, useState } from "react";
import { portraitUrl } from "../state/data";
import { useScheme } from "../theme/look";
import { spotOn } from "../theme/spots";
import type { Persona } from "./persona";

/** The persona's colour in place of the app's, for everything inside. */
export function useSpot({ spot }: Pick<Persona, "spot">): CSSProperties {
  const { spot: colour, tint } = spotOn(spot, useScheme());
  return { "--spot": colour, "--tint": tint } as CSSProperties;
}

export function usePortrait({ portrait }: Pick<Persona, "portrait">): string | null {
  const [found, setFound] = useState<{ id: string; url: string | null }>();
  useEffect(() => {
    let wanted = true;
    if (portrait) portraitUrl(portrait).then((url) => wanted && setFound({ id: portrait, url }), () => {});
    return () => {
      wanted = false;
    };
  }, [portrait]);
  return found && found.id === portrait ? found.url : null;
}

/** The first letter as people count letters; a surrogate half or a lone accent is none. */
export const initial = (name: string) => [...new Intl.Segmenter().segment(name.trim())][0]?.segment.toUpperCase() ?? "?";

export const fontClass = { app: "font-reading", sans: "font-sans", serif: "font-serif", handwriting: "font-hand" } as const;
