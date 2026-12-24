// SPDX-License-Identifier: AGPL-3.0-or-later
import { type Grant, isGrants } from "../notes/note";
import { isTools } from "../tools/toolbox";
import type { Effort } from "@chatsuki/models";
import { type ModelRef, orNoEffort, orNoModel } from "../models/records";
import { conflictMark } from "../i18n/i18n";
import { type Fields, notDeleted, recordType } from "../storage/records";
import { type Spot, spotNames } from "../theme/spots";
import { orNoVoice, type VoiceRef } from "../voice/records";

export const personaFonts = ["app", "sans", "serif", "handwriting"] as const;
export const chatModes = ["ongoing", "topic"] as const;
export const narrations = ["first", "third"] as const;

/** A persona, as it is kept. What needs parts that aren't built yet isn't in it. */
export interface Persona {
  id: string;
  name: string;
  /** What the persona is for, in a few words. */
  tagline: string;
  /** 18 or more, or not said. */
  age: number | null;
  spot: Spot;
  /** The font of its messages; "app" follows the reading font. */
  font: (typeof personaFonts)[number];
  /** Its portrait's record; another picture is another record. */
  portrait: string | null;
  instructions: string;
  tonality: boolean;
  adult: boolean;
  roleplay: boolean;
  narration: (typeof narrations)[number];
  /** The persona opens each new chat, by these rules. Only in roleplay. */
  greeting: boolean;
  greetingInstructions: string;
  /** One chat that goes on, or a new one per topic. */
  chatMode: (typeof chatModes)[number];
  /** Whether it knows the date and time. Unsaid, it does, except in roleplay: a character of another age has no clock. */
  timeAwareness: boolean | null;
  memory: boolean;
  memoryInstructions: string;
  /** What it knows about the user, in place of the text for all personas. Empty: that text. */
  aboutMe: string;
  temperature: number;
  /** Its own model, in place of the usual one, and how long it thinks. */
  model: ModelRef | null;
  effort: Effort | null;
  /** The vaults it may always use, besides its own memory. A chat may add some for itself. */
  vaults: Grant[];
  /** What else it may always use (tools/toolbox.ts). */
  tools: string[];
  /** Its own voice, in place of the usual one. */
  voice: VoiceRef | null;
  /** Who reads what isn't spoken, in roleplay. Null: the persona itself. */
  narratorVoice: VoiceRef | null;
  createdAt: number;
  /** Since when it is in the trash. */
  deletedAt: number | null;
}

export const temperature = { min: 0, max: 2, step: 0.05, usual: 0.85 } as const;
export const minimumAge = 18;
export const isAge = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= minimumAge && (v as number) <= 100_000;

const text = (v: unknown) => typeof v === "string";
const flag = (v: unknown) => typeof v === "boolean";
const oneOf = (all: readonly unknown[]) => (v: unknown) => all.includes(v);
const orNull = (check: (v: unknown) => boolean) => (v: unknown) => v === null || check(v);

const fields: Fields<Persona> = {
  name: ["", text],
  tagline: ["", text],
  age: [null, orNull(isAge)],
  spot: ["crimson", oneOf(spotNames)],
  font: ["app", oneOf(personaFonts)],
  portrait: [null, orNull(text)],
  instructions: ["", text],
  tonality: [true, flag],
  adult: [false, flag],
  roleplay: [false, flag],
  narration: ["first", oneOf(narrations)],
  greeting: [false, flag],
  greetingInstructions: ["", text],
  chatMode: ["topic", oneOf(chatModes)],
  timeAwareness: [null, orNull(flag)],
  memory: [true, flag],
  memoryInstructions: ["", text],
  aboutMe: ["", text],
  temperature: [temperature.usual, (v) => typeof v === "number" && v >= temperature.min && v <= temperature.max],
  model: orNoModel,
  effort: orNoEffort,
  vaults: [[], isGrants],
  tools: [[], isTools],
  voice: orNoVoice,
  narratorVoice: orNoVoice,
  createdAt: [0, (v) => typeof v === "number"],
  deletedAt: notDeleted,
};

export const personaType = recordType<Persona>("personas", fields, {
  texts: ["instructions", "greetingInstructions", "memoryInstructions", "aboutMe"],
  needs: ({ portrait }) => (portrait ? [{ collection: "portraits", id: portrait }] : []),
  copy: (persona, id) => ({ ...persona, id, name: `${persona.name} (${conflictMark()})` }),
});
/** A persona still being made, kept while the app is locked. */
export const draftType = recordType<Persona>("drafts", fields);

/** A persona's picture, beside it and not in it, so that a list of personas doesn't read every picture. */
export interface Portrait {
  id: string;
  type: string;
  bytes: Uint8Array<ArrayBuffer>;
}

export const portraitType = recordType<Portrait>("portraits", {
  type: ["image/webp", oneOf(["image/webp", "image/png", "image/jpeg"])],
  bytes: [new Uint8Array(), (v) => v instanceof Uint8Array],
}, {});

export function newPersona(others: readonly Persona[] = []): Persona {
  // The colour used least, so that personas are easy to tell apart without choosing one.
  const uses = (s: Spot) => others.filter((p) => p.spot === s).length;
  const spot = spotNames.reduce((least, s) => (uses(s) < uses(least) ? s : least));
  return { ...personaType.fresh(crypto.randomUUID()), spot, createdAt: Date.now() };
}

export const knowsTime = (p: Pick<Persona, "timeAwareness" | "roleplay">): boolean => p.timeAwareness ?? !p.roleplay;
