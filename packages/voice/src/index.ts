// SPDX-License-Identifier: AGPL-3.0-or-later
export { maskCodeRegions } from "./codeMask.ts";
export { transcribe } from "./listen.ts";
export { type Access, SpeechError, type SpeechTrouble } from "./request.ts";
export * from "./services.ts";
export { speak } from "./speak.ts";
export { type Piece, streamWords, type WordStream } from "./stream.ts";
export * from "./teal.ts";
export { type Voice, tryKey, type VoiceList, voicesOf } from "./voices.ts";
export { wav } from "./wav.ts";
