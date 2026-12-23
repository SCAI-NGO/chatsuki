// SPDX-License-Identifier: AGPL-3.0-or-later
import type { CSSProperties } from "react";
import { mix, readable } from "./colour";

/** A scheme's colours. The interface uses only these, as CSS custom properties of the same names (index.css). */
export interface Colours {
  bg: string;
  /** The sidebar and quiet boxes. */
  side: string;
  /** What lies on top: fields and cards. */
  raise: string;
  /** Under the pointer, behind icons and pills. */
  soft: string;
  line: string;
  /** Text: the main, the second and the faintest; each reads at 4.5:1 on every ground. */
  ink: string;
  ink2: string;
  ink3: string;
  /** The accent, where no persona brings its own (spots.ts). */
  spot: string;
  tint: string;
  /** Deleting, and what went wrong. */
  danger: string;
}

export interface Scheme {
  id: string;
  name: string;
  light: boolean;
  colours: Colours;
}

/** The accent's quiet companion, behind a persona's head and a chosen card. */
export const tintOf = (accent: string, bg: string, light: boolean) => mix(bg, accent, light ? 0.1 : 0.14);

/** `colours`: bg, side, raise, soft, line, ink, ink2, ink3, spot, danger. */
function scheme(id: string, name: string, kind: "light" | "dark", colours: string): Scheme {
  const light = kind === "light";
  const [bg, side, raise, soft, line, ink, ink2, ink3, accent, danger] = colours.split(" ") as [string, string, string, string, string, string, string, string, string, string];
  const tint = tintOf(accent, bg, light);
  const grounds = [bg, side, raise, soft, tint];
  return { id, name, light, colours: { bg, side, raise, soft, line, ink, ink2, ink3, spot: readable(accent, grounds, light), tint, danger: readable(danger, grounds, light) } };
}

// Chatsuki's own six come from the click demo, each for the day and for the night. The others are Kumbu²'s, which are
// published palettes with their text darkened or lightened until it reads; the sources stand in Kumbu²'s schemes.ts.
export const schemes: readonly Scheme[] = [
  scheme("chatsuki", "Chatsuki", "light", "#ffffff #f5f4f6 #ffffff #f0eef2 #dedbe2 #19161d #57515f #6a6373 #b3264a #8c1d18"),
  scheme("chatsuki-night", "Chatsuki", "dark", "#16141a #1c1a21 #24212a #2a2731 #38343f #f1eef4 #bab3c4 #9d95a8 #f58ba4 #f6b5af"),
  scheme("washi", "Washi", "light", "#faf6ee #f1ebdf #fffcf6 #ebe4d6 #d9d0bf #211c15 #5a5145 #6a6052 #b3264a #8c1d18"),
  scheme("washi-night", "Washi", "dark", "#1a1713 #211d18 #2a251f #302a23 #423a30 #f3ede2 #c3b9a8 #a99e8c #f58ba4 #f6b5af"),
  scheme("sakura", "Sakura", "light", "#fffafb #f9eef1 #ffffff #f5e6ea #e6d0d7 #26161b #624f56 #735d66 #b3264a #8c1d18"),
  scheme("sakura-night", "Sakura", "dark", "#1b1417 #231a1e #2c2126 #33272c #463840 #f7ecf0 #c9b5bd #ae99a2 #f58ba4 #f6b5af"),
  scheme("matcha", "Matcha", "light", "#f9fbf5 #eef2e6 #ffffff #e6ecdb #d0d9c2 #171c12 #4c5643 #5c6752 #b3264a #8c1d18"),
  scheme("matcha-night", "Matcha", "dark", "#131712 #1a1f18 #22281f #283025 #384233 #edf3e8 #b4c0aa #97a48d #f58ba4 #f6b5af"),
  scheme("indigo", "Indigo", "light", "#f8fafd #ebf0f8 #ffffff #e3eaf4 #cbd6e6 #121a2a #47546b #58667e #b3264a #8c1d18"),
  scheme("indigo-night", "Indigo", "dark", "#0f1524 #151d30 #1c263c #222d45 #334160 #eaf0fb #aebbd4 #92a1be #f58ba4 #f6b5af"),
  scheme("kissaten", "Kissaten", "light", "#f6f0e8 #ebe1d4 #fdf9f3 #e5d9c9 #cfbfaa #2a1c12 #5f4c3d #6a5545 #b3264a #8c1d18"),
  scheme("kissaten-night", "Kissaten", "dark", "#1d1511 #261b15 #30231b #38291f #4d3a2d #f6eadc #ccb7a3 #b39d89 #f58ba4 #f6b5af"),
  scheme("kumbu", "Kumbu", "dark", "#111113 #1a1a1e #232328 #232328 #2e2e34 #eceae4 #a09d96 #8f8c86 #f0a848 #ff6b6b"),
  scheme("catppuccin-mocha", "Catppuccin Mocha", "dark", "#181825 #1e1e2e #313244 #313244 #45475a #cdd6f4 #a6adc8 #949ab3 #cba6f7 #f38ba8"),
  scheme("catppuccin-latte", "Catppuccin Latte", "light", "#eff1f5 #e6e9ef #eff1f5 #dce0e8 #ccd0da #3c3f58 #555870 #5f6278 #7a2fd6 #c50e36"),
  scheme("tokyo-night", "Tokyo Night", "dark", "#1a1b26 #24283b #292e42 #292e42 #3b4261 #c0caf5 #959ab9 #8f95b1 #7aa2f7 #f7768e"),
  scheme("tokyo-night-day", "Tokyo Night Day", "light", "#e1e2e7 #d0d5e3 #e1e2e7 #c4c8da #a8aecb #343b58 #484e6b #4e536b #1e529a #a11b42"),
  scheme("gruvbox-dark", "Gruvbox Dark", "dark", "#282828 #3c3836 #504945 #504945 #665c54 #fbf1c7 #cabea8 #c2b8a9 #fabd2f #fda398"),
  scheme("gruvbox-light", "Gruvbox Light", "light", "#fbf1c7 #ebdbb2 #fbf1c7 #d5c4a1 #bdae93 #282828 #564d46 #5b5149 #893c09 #9d0006"),
  scheme("nord", "Nord", "dark", "#2e3440 #3b4252 #434c5e #434c5e #4c566a #eceff4 #bbc2d2 #b5bccb #8fc4d3 #dfb0b4"),
  scheme("dracula", "Dracula", "dark", "#282a36 #313342 #3a3d4e #3a3d4e #44475a #f8f8f2 #bdc3de #9ea8c7 #be95f9 #ff8585"),
  scheme("solarized-dark", "Solarized Dark", "dark", "#002b36 #073642 #124753 #124753 #586e75 #eee8d5 #aab6b7 #a3b0b5 #72b4e2 #ed9593"),
  scheme("solarized-light", "Solarized Light", "light", "#fdf6e3 #eee8d5 #fdf6e3 #e1dac4 #93a1a1 #073642 #4e5e65 #566263 #1b6497 #b42927"),
  scheme("everforest-dark", "Everforest Dark", "dark", "#2d353b #343f44 #3d484d #3d484d #4f585e #d3c6aa #b3bcb4 #adb6b0 #a7c080 #eda0a1"),
  scheme("everforest-light", "Everforest Light", "light", "#fdf6e3 #f4f0d9 #fdf6e3 #e6e2cc #e0dcc7 #58666d #576257 #5e665d #5d6a01 #ae3c3a"),
  scheme("rose-pine", "Rosé Pine", "dark", "#191724 #1f1d2e #26233a #26233a #403d52 #e0def4 #9d9ab5 #8e8ba1 #c4a7e7 #eb6f92"),
  scheme("rose-pine-dawn", "Rosé Pine Dawn", "light", "#faf4ed #fffaf3 #faf4ed #f2e9e1 #dfdad9 #575279 #65627b #6c6875 #736287 #975366"),
  scheme("one-dark", "One Dark", "dark", "#282c34 #31353f #393f4a #393f4a #3b3f4c #dcdfe4 #acb1ba #a7abb2 #63b0ef #e89299"),
  scheme("one-light", "One Light", "light", "#fafafa #f0f0f0 #fafafa #e6e6e6 #dcdcdc #383a42 #5e616a #656569 #3461c4 #ae4238"),
];

/** The scheme of that name, if it is for that time of day; else the default. */
export function schemeFor(id: unknown, light: boolean): Scheme {
  return schemes.find((s) => s.id === id && s.light === light) ?? schemes.find((s) => s.light === light)!;
}

/** The colours as custom properties: on <html> for the app, on a card that shows another scheme. */
export const asProperties = (colours: Partial<Colours>) => Object.fromEntries(Object.entries(colours).map(([name, value]) => [`--${name}`, value])) as CSSProperties;
