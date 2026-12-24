// SPDX-License-Identifier: AGPL-3.0-or-later
import { useSyncExternalStore } from "react";
import { asProperties, type Scheme, schemeFor } from "./schemes";

export const modes = ["system", "light", "dark"] as const;
export const textSizes = ["small", "normal", "large"] as const;
export const readingFonts = ["sans", "serif"] as const;

/** How the app looks in this browser. Not synced: a phone and a desktop want different answers. */
export interface Look {
  mode: (typeof modes)[number];
  /** The schemes for the day and for the night; which of them applies is `mode`'s to say. */
  day: string;
  night: string;
  textSize: (typeof textSizes)[number];
  reading: (typeof readingFonts)[number];
  /** Whether a persona may let emojis fall over the screen. */
  shower: boolean;
}

const storageKey = "chatsuki.look";
const rootSize = { small: "93.75%", normal: "100%", large: "112.5%" } as const;
const oneOf = <T extends string>(all: readonly T[], value: unknown, otherwise: T): T => all.find((x) => x === value) ?? otherwise;

/** The choice, each part checked: storage may be blocked or hold anything. */
function read(): Look {
  let kept = null as Partial<Record<keyof Look, unknown>> | null;
  try {
    kept = JSON.parse(localStorage.getItem(storageKey) ?? "null") as typeof kept;
  } catch {
    // As if nothing were chosen.
  }
  return {
    mode: oneOf(modes, kept?.mode, "system"),
    day: schemeFor(kept?.day, true).id,
    night: schemeFor(kept?.night, false).id,
    textSize: oneOf(textSizes, kept?.textSize, "normal"),
    reading: oneOf(readingFonts, kept?.reading, "sans"),
    shower: kept?.shower !== false,
  };
}

const prefersDark = () => window.matchMedia("(prefers-color-scheme: dark)");

interface State {
  look: Look;
  scheme: Scheme;
}
const stateOf = (look: Look): State => {
  const dark = look.mode === "dark" || (look.mode === "system" && prefersDark().matches);
  return { look, scheme: schemeFor(dark ? look.night : look.day, !dark) };
};

let state: State | undefined;
const current = () => (state ??= stateOf(read()));
const listeners = new Set<() => void>();

function show(next: State): void {
  state = next;
  const { style, dataset } = document.documentElement;
  for (const [name, value] of Object.entries(asProperties(next.scheme.colours))) style.setProperty(name, value as string);
  style.colorScheme = next.scheme.light ? "light" : "dark";
  style.fontSize = rootSize[next.look.textSize];
  dataset.reading = next.look.reading;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", next.scheme.colours.side);
  listeners.forEach((l) => l());
}

/** Changes the look and keeps it. */
export function setLook(change: Partial<Look>): void {
  const look = { ...current().look, ...change };
  try {
    localStorage.setItem(storageKey, JSON.stringify(look));
  } catch {
    // It still applies for this visit.
  }
  show(stateOf(look));
}

/** Before the first render, so that nobody sees another scheme first. Follows the system and the app's other tabs. */
export function startLook(): void {
  const again = () => show(stateOf(read()));
  again();
  prefersDark().addEventListener("change", again);
  window.addEventListener("storage", (e) => e.key === storageKey && again());
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
export const lookNow = (): Look => current().look;
export const useLook = (): Look => useSyncExternalStore(subscribe, () => current().look, () => current().look);
export const useScheme = (): Scheme => useSyncExternalStore(subscribe, () => current().scheme, () => current().scheme);
