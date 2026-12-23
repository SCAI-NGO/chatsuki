// SPDX-License-Identifier: AGPL-3.0-or-later
import { json, request, type Send, SpeechError } from "./request.ts";
import type { Listener } from "./services.ts";

/** What was said in a recording. The language isn't named: all of them hear it by themselves. */
export async function transcribe(listener: Listener, key: string, recording: Blob, signal?: AbortSignal, send?: Send): Promise<string> {
  const form = new FormData();
  let path = "/audio/transcriptions";
  if (listener.service === "xai") path = "/stt";
  else if (listener.service === "elevenlabs") {
    path = "/speech-to-text";
    form.append("model_id", listener.model);
    // Else "(laughs)" would stand in what the user is taken to have said.
    form.append("tag_audio_events", "false");
  } else form.append("model", listener.model);
  // The last one: xAI asks for that.
  form.append("file", new File([recording], "recording.wav", { type: "audio/wav" }));
  const said = (await json(await request({ service: listener.service, key, signal, send }, path, form, 30), signal)) as { text?: unknown } | null;
  if (typeof said?.text !== "string") throw new SpeechError("stranger");
  return said.text.trim();
}
