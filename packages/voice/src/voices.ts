// SPDX-License-Identifier: AGPL-3.0-or-later
import { isJuvenileVoice } from "./juvenile.ts";
import { type Asking, json, request, type Send, SpeechError } from "./request.ts";
import type { ServiceId, Speaker } from "./services.ts";

export interface Voice {
  id: string;
  name: string;
  /** Made or cloned by the user, not one the service gives everybody. */
  own?: boolean;
  gender?: "female" | "male" | "neutral";
  /** ISO 639-1. */
  language?: string;
  description?: string;
}

export interface VoiceList {
  voices: Voice[];
  /** How many were left out because they describe themselves as a child's. */
  hidden: number;
}

type Row = Record<string, unknown>;
const rows = (v: unknown): Row[] => {
  if (!Array.isArray(v)) throw new SpeechError("stranger");
  return v.filter((r): r is Row => typeof r === "object" && r !== null);
};
const text = (v: unknown) => (typeof v === "string" && v ? v : undefined);

function sorted(found: (Voice & { descriptive?: string })[]): VoiceList {
  const kept = found.filter((v) => !isJuvenileVoice(v));
  return { voices: kept.map(({ descriptive: _, ...voice }) => voice), hidden: found.length - kept.length };
}

/** nano-gpt has no list for Grok's voices; these are xAI's five. */
const grok = ["Ara", "Eve", "Leo", "Rex", "Sal"].map((name) => ({ id: name.toLowerCase(), name }));

async function fromElevenLabs(asking: Asking): Promise<VoiceList> {
  const found: (Voice & { descriptive?: string })[] = [];
  const seen = new Set<string>();
  let next: string | undefined;
  // Ends with the list, with a page that was there before, or after 5,000 voices.
  for (let page = 0; page < 50; page++) {
    const address = `https://api.elevenlabs.io/v2/voices?page_size=100${next ? `&next_page_token=${encodeURIComponent(next)}` : ""}`;
    const said = (await json(await request(asking, address, undefined, 30), asking.signal)) as Row | null;
    for (const row of rows(said?.voices)) {
      const [id, name] = [text(row.voice_id), text(row.name)];
      if (!id || !name) continue;
      const labels = (row.labels ?? {}) as Row;
      const gender = (["female", "male", "neutral"] as const).find((g) => g === labels.gender);
      const [language, description, descriptive] = [text(labels.language), text(row.description), text(labels.descriptive)];
      found.push({ id, name, own: row.category !== "premade", ...(gender && { gender }), ...(language && { language }), ...(description && { description }), ...(descriptive && { descriptive }) });
    }
    next = said?.has_more === true ? text(said.next_page_token) : undefined;
    if (!next || seen.has(next)) break;
    seen.add(next);
  }
  return sorted(found);
}

/** The voices a speaker has. */
export async function voicesOf(speaker: Speaker, key: string, signal?: AbortSignal, send?: Send): Promise<VoiceList> {
  const asking: Asking = { service: speaker.service, key, signal, send };
  if (speaker.service === "elevenlabs") return fromElevenLabs(asking);
  if (speaker.service === "xai") {
    const said = (await json(await request(asking, "/tts/voices", undefined, 30), signal)) as Row | null;
    return sorted(rows(said?.voices).flatMap((r) => (text(r.voice_id) && text(r.name) ? [{ id: text(r.voice_id)!, name: text(r.name)! }] : [])));
  }
  if (speaker.model === "xai-tts") return sorted(grok);
  const said = await json(await request(asking, "/audio-models?type=tts&detailed=true", undefined, 30), signal);
  const model = rows(Array.isArray(said) ? said : (said as Row | null)?.data).find((m) => m.id === speaker.model);
  const names = (model?.supported_parameters as Row | undefined)?.voices;
  if (!Array.isArray(names)) throw new SpeechError("stranger");
  return sorted(names.flatMap((name) => (text(name) ? [{ id: name as string, name: name as string }] : [])));
}

/** Rejects if the service doesn't take this key. nano-gpt shows its lists to everybody, so there a wrong one comes out with the first use. */
export async function tryKey(service: ServiceId, key: string, signal?: AbortSignal, send?: Send): Promise<void> {
  const cheapest: Record<ServiceId, string> = { xai: "/tts/voices", elevenlabs: "https://api.elevenlabs.io/v2/voices?page_size=1", mistral: "/models", "nano-gpt": "/models" };
  await json(await request({ service, key, signal, send }, cheapest[service], undefined, 30), signal);
}
