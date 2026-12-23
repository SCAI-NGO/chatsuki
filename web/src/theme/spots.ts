// SPDX-License-Identifier: AGPL-3.0-or-later
import { readable } from "./colour";
import { type Colours, type Scheme, tintOf } from "./schemes";

/** A persona's colour: one for light schemes, one for dark. */
export const spots = {
  crimson: { light: "#a83246", dark: "#f0909d" },
  terracotta: { light: "#8f4218", dark: "#eba178" },
  ochre: { light: "#7c590b", dark: "#e0b659" },
  moss: { light: "#46632a", dark: "#a9ca84" },
  teal: { light: "#0f6468", dark: "#74c9cb" },
  blue: { light: "#35568f", dark: "#9cb9ec" },
  plum: { light: "#7a3872", dark: "#d99ad2" },
} as const;

export type Spot = keyof typeof spots;
export const spotNames = Object.keys(spots) as Spot[];

/** The persona's colour on this scheme: moved until text in it reads, as no colour does on all 29 of them. */
export function spotOn(spot: Spot, { light, colours }: Scheme): Pick<Colours, "spot" | "tint"> {
  const base = spots[spot][light ? "light" : "dark"];
  const tint = tintOf(base, colours.bg, light);
  return { spot: readable(base, [colours.bg, colours.side, colours.raise, colours.soft, tint], light), tint };
}
