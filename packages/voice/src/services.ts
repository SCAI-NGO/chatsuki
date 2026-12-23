// SPDX-License-Identifier: AGPL-3.0-or-later
import type { TealLevel } from "./teal.ts";

export const serviceIds = ["xai", "elevenlabs", "mistral", "nano-gpt"] as const;
export type ServiceId = (typeof serviceIds)[number];
export const isService = (v: unknown): v is ServiceId => serviceIds.includes(v as ServiceId);

export interface Service {
  name: string;
  /** With the version, without a slash at its end. */
  address: string;
  /** Where to get a key. */
  keys: string;
  /** Where what is sent there goes. */
  place: "US" | "EU";
}

/** Tried in Chatsundere, CORS included: the browser can ask each of them itself. */
export const services: Readonly<Record<ServiceId, Service>> = {
  xai: { name: "xAI", address: "https://api.x.ai/v1", keys: "https://console.x.ai", place: "US" },
  elevenlabs: { name: "ElevenLabs", address: "https://api.elevenlabs.io/v1", keys: "https://elevenlabs.io/app/settings/api-keys", place: "US" },
  mistral: { name: "Mistral", address: "https://api.mistral.ai/v1", keys: "https://console.mistral.ai/api-keys", place: "EU" },
  "nano-gpt": { name: "nano-gpt", address: "https://nano-gpt.com/api/v1", keys: "https://nano-gpt.com/api", place: "US" },
};

/** Something that reads aloud. */
export interface Speaker {
  /** Kept in the settings. */
  id: string;
  service: ServiceId;
  /** What the service calls it. */
  model: string;
  name: string;
  /** How much of TEAL it can speak. */
  teal: TealLevel;
  /** The service checks what it is sent, and may refuse some of it. */
  moderated: boolean;
  /** Below this many hertz it only rumbles. */
  highpass?: number;
}

/** Something that writes down what is said. */
export interface Listener {
  id: string;
  service: ServiceId;
  model: string;
  name: string;
  /** The model that gives the words while somebody still speaks, if the service has one. */
  stream?: string;
}

/** In the order in which one is taken if nobody chose: the fewest in between come first. */
export const speakers: readonly Speaker[] = [
  { id: "xai/grok-tts", service: "xai", model: "", name: "Grok", teal: 1, moderated: false, highpass: 50 },
  { id: "nano-gpt/xai-tts", service: "nano-gpt", model: "xai-tts", name: "Grok", teal: 1, moderated: false, highpass: 50 },
  { id: "elevenlabs/eleven_v4", service: "elevenlabs", model: "eleven_v4", name: "Eleven v4", teal: 2, moderated: true },
  { id: "elevenlabs/eleven_v4_turbo", service: "elevenlabs", model: "eleven_v4_turbo", name: "Eleven v4 Turbo", teal: 2, moderated: true },
  { id: "nano-gpt/elevenlabs/eleven-v4", service: "nano-gpt", model: "elevenlabs/eleven-v4", name: "Eleven v4", teal: 2, moderated: true },
  { id: "nano-gpt/elevenlabs/eleven-v4-turbo", service: "nano-gpt", model: "elevenlabs/eleven-v4-turbo", name: "Eleven v4 Turbo", teal: 2, moderated: true },
];

/** Mistral comes first: what a microphone hears stays in the EU unless somebody chooses otherwise. */
export const listeners: readonly Listener[] = [
  { id: "mistral/voxtral-mini-latest", service: "mistral", model: "voxtral-mini-latest", name: "Voxtral" },
  { id: "xai/grok-stt", service: "xai", model: "", name: "Grok" },
  { id: "nano-gpt/xai/speech-to-text/v1", service: "nano-gpt", model: "xai/speech-to-text/v1", name: "Grok" },
  { id: "elevenlabs/scribe_v2", service: "elevenlabs", model: "scribe_v2", name: "Scribe", stream: "scribe_v2_realtime" },
];

/** The chosen one if its service has a key, else the first that has one. */
export function pick<T extends { id: string; service: ServiceId }>(all: readonly T[], chosen: string | null, hasKey: (service: ServiceId) => boolean): T | undefined {
  const ready = all.filter((o) => hasKey(o.service));
  return ready.find((o) => o.id === chosen) ?? ready[0];
}
