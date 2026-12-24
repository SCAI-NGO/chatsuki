// SPDX-License-Identifier: AGPL-3.0-or-later
import { isService, listeners, type ServiceId, speakers } from "@chatsuki/voice";
import { direct, isWay, type Way } from "../net/ways";
import { type Kept, recordType } from "../storage/records";
import { pause, sensitivities, type Sensitivity } from "./cutter";

/** A voice, by the speaker that has it. */
export interface VoiceRef {
  speaker: string;
  voice: string;
  /** As the service calls it, so that it can be shown without asking. */
  name: string;
}
const isVoiceRef = (v: unknown): v is VoiceRef => {
  const ref = v as VoiceRef | null;
  return typeof ref?.voice === "string" && typeof ref.name === "string" && speakers.some((s) => s.id === ref.speaker);
};
export const orNoVoice: [VoiceRef | null, (v: unknown) => boolean] = [null, (v) => v === null || isVoiceRef(v)];

/** A speech service the user connected; its id is the service's. */
export interface SpeechKey extends Kept {
  key: string;
  /** Who asks it. */
  way: Way;
}
export const speechKeyType = recordType<SpeechKey>("speechServices", { key: ["", (v) => typeof v === "string"], way: [direct, isWay] }, {});
export const isKnownKey = (k: SpeechKey): k is SpeechKey & { id: ServiceId } => isService(k.id) && k.key !== "";

export const readings = ["sentence", "paragraph"] as const;

/** Settings › Voice; one record. */
export interface VoiceSettings extends Kept {
  /** The voice of every persona without one of its own. */
  usual: VoiceRef | null;
  listener: string | null;
  /** Read each answer aloud as it comes. */
  aloud: boolean;
  /** What is spoken in one go: sentences are heard sooner, paragraphs sound more of a piece. */
  reading: (typeof readings)[number];
  sensitivity: Sensitivity;
  /** The silence that ends what somebody says, in ms. */
  pauseMs: number;
  /** In live voice: whether speaking up stops the persona. */
  barge: boolean;
}
const flag = (v: unknown) => typeof v === "boolean";
export const voiceSettingsId = "voice";
export const voiceType = recordType<VoiceSettings>(
  "settings",
  {
    usual: orNoVoice,
    listener: [null, (v) => v === null || listeners.some((l) => l.id === v)],
    aloud: [false, flag],
    reading: ["sentence", (v) => readings.includes(v as VoiceSettings["reading"])],
    sensitivity: ["medium", (v) => sensitivities.includes(v as Sensitivity)],
    pauseMs: [pause.usual, (v) => typeof v === "number" && v >= pause.least && v <= pause.most],
    barge: [false, flag],
  },
  { only: [voiceSettingsId] },
);
