// SPDX-License-Identifier: AGPL-3.0-or-later
import { type Asking, json, request, type Send, SpeechError } from "./request.ts";
import type { Speaker } from "./services.ts";
import { stripTeal } from "./teal.ts";

const audio = async (response: Response, signal?: AbortSignal): Promise<Blob> => {
  // xAI's guide promises the sound itself, its reference the same inside JSON.
  if (/^application\/json/.test(response.headers.get("content-type") ?? "")) {
    const said = (await json(response, signal)) as { audio?: unknown } | null;
    try {
      return new Blob([Uint8Array.from(atob(typeof said?.audio === "string" && said.audio ? said.audio : "?"), (l) => l.charCodeAt(0))], { type: "audio/mpeg" });
    } catch {
      throw new SpeechError("stranger", response.status);
    }
  }
  // A web page that says "200 OK" must not be kept as speech.
  if (!/^audio\//.test(response.headers.get("content-type") ?? "")) throw new SpeechError("stranger", response.status);
  try {
    return await response.blob();
  } catch (e) {
    if (signal?.aborted) throw e;
    throw new SpeechError("unreachable");
  }
};

/** Whether a voice's id can stand in an address without leading somewhere else. */
const safeInPath = (id: string) => id !== "" && id !== "." && id !== ".." && !/[/\\?#]/.test(id);

/** One piece of text as speech. TEAL that this speaker can't speak is taken out first. */
export async function speak(speaker: Speaker, key: string, voice: string, text: string, signal?: AbortSignal, send?: Send): Promise<Blob> {
  const asking: Asking = { service: speaker.service, key, signal, send };
  const said = stripTeal(text, speaker.teal);
  const ask = (path: string, body: object) => request(asking, path, body, 120).then((r) => audio(r, signal));
  if (speaker.service === "xai") return ask("/tts", { text: said, voice_id: voice, language: "auto" });
  if (speaker.service === "elevenlabs") {
    if (!safeInPath(voice)) throw new SpeechError("refused");
    return ask(`/text-to-speech/${encodeURIComponent(voice)}?output_format=mp3_44100_128`, { text: said, model_id: speaker.model });
  }
  return ask("/audio/speech", { model: speaker.model, input: said, voice });
}
