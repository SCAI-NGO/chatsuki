// SPDX-License-Identifier: AGPL-3.0-or-later
import { create } from "zustand";
import type { Persona } from "../personas/persona";

/** The persona being made. It outlives the page, so that a look at another one doesn't cost what was typed. */
export const useDraft = create<Persona | null>(() => null);
let filled: Persona | null = null;
/** Puts a ready-made persona in the draft's place. */
export function fillDraft(persona: Persona): void {
  filled = persona;
  setDraft(persona);
}
/** Whether nothing would be lost by filling in another one. */
export const isUntouched = (draft: Persona | null) => draft === null || draft === filled;
export const setDraft = (draft: Persona | null) => useDraft.setState(draft, true);
