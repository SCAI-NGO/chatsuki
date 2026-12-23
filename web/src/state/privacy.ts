// SPDX-License-Identifier: AGPL-3.0-or-later
import { create } from "zustand";
import type { Persona } from "../personas/persona";
import { useData } from "./data";

const storageKey = "chatsuki.hidePrivate";
const stored = () => {
  try {
    return localStorage.getItem(storageKey) === "yes";
  } catch {
    return false;
  }
};

/** Whether adult personas are out of sight on this device, for when others look on. */
export const useHidePrivate = create<boolean>(() => stored());

export function setHidePrivate(hide: boolean): void {
  try {
    if (hide) localStorage.setItem(storageKey, "yes");
    else localStorage.removeItem(storageKey);
  } catch {
    // It still applies for this visit.
  }
  useHidePrivate.setState(hide, true);
}

/** The personas that may be shown. Every place that names personas asks here. */
export function useShownPersonas(): Persona[] {
  const hide = useHidePrivate();
  const personas = useData((d) => d.personas);
  return hide ? personas.filter((p) => !p.adult) : personas;
}
