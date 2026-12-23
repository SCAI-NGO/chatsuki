// SPDX-License-Identifier: AGPL-3.0-or-later
import { ServerError } from "@chatsuki/models";
import { SpeechError, type SpeechTrouble } from "@chatsuki/voice";
import { MicrophoneError, type MicrophoneReason } from "./microphone";

/** Why something with voice didn't work: the service, the microphone ("lost": it was taken away), or "gone": the service has this voice no more. */
export interface VoiceFailure {
  trouble: SpeechTrouble | MicrophoneReason | "lost" | "gone" | "unsaved" | Closed;
  /** The service's own words, if there are any. */
  detail: string;
}
/** The way to the service is closed (net/ways.ts); said in the same words as for a model server. */
export const closed = ["away", "forbidden", "plain"] as const;
type Closed = (typeof closed)[number];
export const isClosed = (trouble: string): trouble is Closed => closed.includes(trouble as Closed);

export class VoiceGone extends Error {}

export const voiceFailure = (e: unknown): VoiceFailure => {
  if (e instanceof SpeechError) return { trouble: e.trouble, detail: e.detail };
  if (e instanceof ServerError && isClosed(e.trouble)) return { trouble: e.trouble, detail: e.detail };
  if (e instanceof MicrophoneError) return { trouble: e.reason, detail: "" };
  return { trouble: e instanceof VoiceGone ? "gone" : "stranger", detail: "" };
};
