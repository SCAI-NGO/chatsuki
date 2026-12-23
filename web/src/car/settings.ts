// SPDX-License-Identifier: AGPL-3.0-or-later
import { create } from "zustand";
import { tuning } from "./tuning";

/** What the user sets in the mode itself. It stays on this device: a car's phone and a desk want different answers. */
export interface CarSettings {
  /** The pause that ends a turn where the words don't tell, in ms. */
  pause: number;
  /** Whether talking over the persona interrupts it. */
  mayBarge: boolean;
  signs: boolean;
}
export const pauses = { least: 800, most: 5_000, step: 100 };

const storageKey = "chatsuki.car";

/** Each part checked: storage may be blocked or hold anything. */
function read(): CarSettings {
  let kept: Partial<Record<keyof CarSettings, unknown>> = {};
  try {
    kept = (JSON.parse(localStorage.getItem(storageKey) ?? "null") as typeof kept | null) ?? {};
  } catch {
    // As if nothing were chosen.
  }
  const { pause } = kept;
  return {
    pause: typeof pause === "number" && pause >= pauses.least && pause <= pauses.most ? pause : tuning.turns.pause,
    mayBarge: kept.mayBarge === true,
    signs: kept.signs !== false,
  };
}

export const useCarSettings = create<CarSettings>(read);

export function setCar(change: Partial<CarSettings>): void {
  useCarSettings.setState(change);
  try {
    localStorage.setItem(storageKey, JSON.stringify(useCarSettings.getState()));
  } catch {
    // It still applies for this visit.
  }
}
