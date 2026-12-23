// SPDX-License-Identifier: AGPL-3.0-or-later
import { SpeechError, type SpeechTrouble } from "@chatsuki/voice";
import { MicrophoneError, type MicrophoneReason } from "./microphone";

/** Why something with voice didn't work: the service, the microphone ("lost": it was taken away), or "gone": the service has this voice no more. */
export interface VoiceFailure {
  trouble: SpeechTrouble | MicrophoneReason | "lost" | "gone" | "unsaved";
  /** The service's own words, if there are any. */
  detail: string;
}
export class VoiceGone extends Error {}

export const voiceFailure = (e: unknown): VoiceFailure => {
  if (e instanceof SpeechError) return { trouble: e.trouble, detail: e.detail };
  if (e instanceof MicrophoneError) return { trouble: e.reason, detail: "" };
  return { trouble: e instanceof VoiceGone ? "gone" : "stranger", detail: "" };
};
