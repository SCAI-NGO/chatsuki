// SPDX-License-Identifier: AGPL-3.0-or-later
import { SHOWER_PROMPT, TEAL_EXPRESSION_PROMPT } from "@chatsuki/voice";
import { knowsTime, type Persona } from "../personas/persona";
import { adult, adultsOnly, roleplayAdult, roleplayBehaviour, roleplayForm, timeStamps, tonality } from "./texts";

/** What is said to every persona (Settings › You). */
export interface General {
  /** The user's instructions for all personas. */
  instructions: string;
  aboutMe: string;
}

/**
 * The system prompt of a chat, in Chatsundere's order, which was found by trying: the roleplay's rules stand directly
 * before the character, and what changes least comes first. The adults-only rule is last, whatever was chosen.
 * `memory`: what the persona remembers (memory/memory.ts). `vaults`: what is said about the notes the persona can open (notes/tools.ts). `shower`: emoji showers may be asked for.
 */
export function composeInstructions(persona: Persona, general: General, vaults = "", shower = false, memory = ""): string {
  return [
    persona.tonality && tonality,
    persona.adult && adult,
    general.instructions,
    TEAL_EXPRESSION_PROMPT,
    shower && SHOWER_PROMPT,
    persona.roleplay && roleplayForm(persona.narration, persona.name.trim() || "the character"),
    persona.roleplay && roleplayBehaviour,
    persona.roleplay && persona.adult && roleplayAdult,
    persona.instructions.trim() || "You are a friendly assistant.",
    persona.aboutMe.trim() || general.aboutMe,
    memory,
    vaults,
    knowsTime(persona) && timeStamps,
    adultsOnly,
  ]
    .map((part) => (part || "").trim())
    .filter(Boolean)
    .join("\n\n");
}
