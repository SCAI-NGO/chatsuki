// SPDX-License-Identifier: AGPL-3.0-or-later
import { type Access, listeners, pick, type ServiceId, serviceIds, services, type Speaker, speakers, SpeechError, streamWords, transcribe as ask, tryKey, type VoiceList, voicesOf, wav, type WordStream } from "@chatsuki/voice";
import { create } from "zustand";
import type { Connection } from "../models/records";
import { allow, direct, sameWay, via, type Way } from "../net/ways";
import type { Persona } from "../personas/persona";
import { useModels } from "../state/models";
import type { Storage } from "../storage/records";
import type { Spoken } from "./cutter";
import { type VoiceFailure, voiceFailure } from "./failure";
import { isKnownKey, speechKeyType, type VoiceRef, type VoiceSettings, voiceSettingsId, voiceType } from "./records";

interface Entry {
  key: string;
  way: Way;
}
interface Speech {
  /** The keys given for speech alone, with the way each service is asked. */
  keys: ReadonlyMap<ServiceId, Entry>;
  settings: VoiceSettings;
  /** The voices of each speaker, asked once a visit. */
  voices: ReadonlyMap<string, VoiceList | VoiceFailure | "asking">;
}
export const useSpeech = create<Speech>(() => ({ keys: new Map(), settings: voiceType.fresh(voiceSettingsId), voices: new Map() }));

let storage: Storage;
const loadKeys = async () => useSpeech.setState({ keys: new Map((await storage.list(speechKeyType)).filter(isKnownKey).map(({ id, key, way }) => [id, { key, way }])) });
const loadSettings = async () => useSpeech.setState({ settings: (await storage.get(voiceType, voiceSettingsId)) ?? voiceType.fresh(voiceSettingsId) });

export async function startSpeech(from: Storage): Promise<void> {
  storage = from;
  asked.clear();
  useSpeech.setState({ voices: new Map() });
  await Promise.all([loadKeys(), loadSettings()]);
  storage.watch(speechKeyType.collection, () => void loadKeys());
  storage.watch(voiceType.collection, () => void loadSettings());
}

/** The key of a model server at the service's own address, and its way: it is the same account. */
const sharedKey = (service: ServiceId, connections: readonly Connection[]): Entry | undefined => {
  const origin = new URL(services[service].address).origin;
  return connections.find((c) => c.key && new URL(c.address).origin === origin);
};
const keyIn = (service: ServiceId, { keys }: Pick<Speech, "keys">, connections: readonly Connection[]) => keys.get(service) ?? sharedKey(service, connections);
const entryOf = (service: ServiceId) => keyIn(service, useSpeech.getState(), useModels.getState().connections);
const keyOf = (service: ServiceId) => entryOf(service)?.key;

/** How a service is asked. */
const accessTo = (service: ServiceId, { key, way }: Entry = entryOf(service) ?? { key: "", way: direct }): Access => ({ key, fetch: via(way) });

/** Which services can be used, and whether by a key of their own or by a model server's. */
export function useServices(): ReadonlyMap<ServiceId, "own" | "shared"> {
  const keys = useSpeech((s) => s.keys);
  const connections = useModels((m) => m.connections);
  return new Map(serviceIds.filter((id) => keyIn(id, { keys }, connections)).map((id) => [id, keys.has(id) ? "own" : "shared"]));
}

/** Connects a speech service, if it can be asked that way and takes the key. */
export async function connectSpeech(service: ServiceId, typed: string, way: Way = direct): Promise<VoiceFailure | undefined> {
  const key = typed.trim();
  try {
    await allow(way, services[service].address);
    await tryKey(service, accessTo(service, { key, way }));
  } catch (e) {
    return voiceFailure(e);
  }
  try {
    await storage.put(speechKeyType, { id: service, key, way });
  } catch {
    return { trouble: "unsaved", detail: "" };
  }
  forget(service);
  useSpeech.setState(({ keys }) => ({ keys: new Map(keys).set(service, { key, way }) }));
  // So that something can be heard at once; it is easily changed.
  const speaker = speakers.find((s) => s.service === service);
  if (speaker && !usable(useSpeech.getState().settings.usual)) {
    const first = await listOf(speaker).then((l) => l.voices[0], () => undefined);
    if (first && !usable(useSpeech.getState().settings.usual)) await changeVoice({ usual: { speaker: speaker.id, voice: first.id, name: first.name } });
  }
  return undefined;
}

/** Has a service with a key of its own asked another way from now on, if that way may ask it. */
export async function chooseSpeechWay(service: ServiceId, way: Way): Promise<VoiceFailure | undefined> {
  const before = useSpeech.getState().keys.get(service);
  if (!before || sameWay(before.way, way)) return undefined;
  try {
    await allow(way, services[service].address);
    await storage.change(speechKeyType, service, { way });
  } catch (e) {
    return voiceFailure(e);
  }
  forget(service);
  useSpeech.setState(({ keys }) => ({ keys: new Map(keys).set(service, { ...before, way }) }));
  return undefined;
}

export async function disconnectSpeech(service: ServiceId): Promise<void> {
  await storage.delete(speechKeyType, service);
  forget(service);
  useSpeech.setState(({ keys }) => ({ keys: new Map([...keys].filter(([id]) => id !== service)) }));
}

export async function changeVoice(change: Partial<Omit<VoiceSettings, "id">>): Promise<void> {
  useSpeech.setState(({ settings }) => ({ settings: { ...settings, ...change } }));
  const row = await storage.change<VoiceSettings>(voiceType, voiceSettingsId, change);
  if (!row) await storage.put(voiceType, { ...voiceType.fresh(voiceSettingsId), ...change });
}

const asked = new Map<string, Promise<VoiceList>>();
function forget(service: ServiceId): void {
  const gone = speakers.filter((s) => s.service === service).map((s) => s.id);
  for (const id of gone) asked.delete(id);
  useSpeech.setState(({ voices }) => ({ voices: new Map([...voices].filter(([id]) => !gone.includes(id))) }));
}

/** The voices of a speaker, asked for once; one that failed is asked again. */
export function listOf(speaker: Speaker): Promise<VoiceList> {
  const before = asked.get(speaker.id);
  if (before) return before;
  const say = (now: VoiceList | VoiceFailure | "asking") => {
    if (asked.get(speaker.id) === list) useSpeech.setState(({ voices }) => ({ voices: new Map(voices).set(speaker.id, now) }));
  };
  const list = voicesOf(speaker, accessTo(speaker.service));
  asked.set(speaker.id, list);
  say("asking");
  list.then(say, (e: unknown) => {
    say(voiceFailure(e));
    if (asked.get(speaker.id) === list) asked.delete(speaker.id);
  });
  return list;
}

const speakerOf = (ref: VoiceRef) => speakers.find((s) => s.id === ref.speaker);
/** A voice whose service is no longer connected counts as none. */
const usable = (ref: VoiceRef | null, key: (service: ServiceId) => unknown = keyOf): VoiceRef | null => {
  const speaker = ref && speakerOf(ref);
  return speaker && key(speaker.service) ? ref : null;
};

export type Voices = Pick<Persona, "voice" | "narratorVoice">;
export interface Speaking {
  speaker: Speaker;
  access: Access;
  voice: string;
}
/** Who speaks for a persona: its own voice, else the usual one. Null: there is none. */
export function voiceOf(persona: Voices, part: "dialogue" | "narrator"): Speaking | null {
  const ref = (part === "narrator" ? usable(persona.narratorVoice) : null) ?? usable(persona.voice) ?? usable(useSpeech.getState().settings.usual);
  const speaker = ref && speakerOf(ref);
  return speaker ? { speaker, access: accessTo(speaker.service), voice: ref.voice } : null;
}

/** Why something with voice can't be done now; each a key under `voice.why`. */
export type VoiceGap = "noSpeaker" | "noVoice" | "noListener" | "noMicrophone";

/** What is missing before a persona can be heard; null: nothing. */
export function useCanSpeak(persona: Voices): VoiceGap | null {
  const speech = useSpeech();
  const connections = useModels((m) => m.connections);
  const key = (service: ServiceId) => keyIn(service, speech, connections);
  if (!speakers.some((s) => key(s.service))) return "noSpeaker";
  return usable(persona.voice, key) || usable(speech.settings.usual, key) ? null : "noVoice";
}

/** What is missing before somebody can be heard; null: nothing. */
export function useCanListen(): VoiceGap | null {
  const speech = useSpeech();
  const connections = useModels((m) => m.connections);
  if (!listeners.some((l) => keyIn(l.service, speech, connections))) return "noListener";
  // Browsers have none for a page without https.
  return navigator.mediaDevices ? null : "noMicrophone";
}

/** The one that writes down what is said. */
export const listenerNow = () => pick(listeners, useSpeech.getState().settings.listener, (s) => keyOf(s) !== undefined);

/** What was said in a recording of 16 kHz. Empty: nothing that could be understood. Rejects with a SpeechError. */
export async function transcribe(pcm: Float32Array<ArrayBuffer>, signal?: AbortSignal): Promise<string> {
  const listener = listenerNow();
  if (!listener) throw new SpeechError("key");
  return ask(listener, accessTo(listener.service), wav(pcm), signal);
}

/** Gives the words while somebody still speaks, for one time the microphone is on; undefined where the service can't. */
export function wordStream(): WordStream | undefined {
  const listener = listenerNow();
  return listener && streamWords(listener, accessTo(listener.service));
}

/** What was said: the words that came while it was said, else what the service makes of the recording. */
export async function wordsOf({ pcm, words }: Pick<Spoken, "pcm" | "words">, signal?: AbortSignal): Promise<string> {
  const said = await words?.catch(() => undefined);
  signal?.throwIfAborted();
  return said ?? transcribe(pcm, signal);
}
