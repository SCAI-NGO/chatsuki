// SPDX-License-Identifier: AGPL-3.0-or-later
import { create } from "zustand";
import type { Persona } from "../personas/persona";

/** The persona being made. It outlives the page, so that a look at another one doesn't cost what was typed. */
export const useDraft = create<Persona | null>(() => null);
export const setDraft = (draft: Persona | null) => useDraft.setState(draft, true);
