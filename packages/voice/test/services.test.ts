// SPDX-License-Identifier: AGPL-3.0-or-later
import { afterEach, describe, expect, it, vi } from "vitest";
import { listeners, pick, speak, speakers, transcribe, tryKey, voicesOf, wav } from "../src/index.ts";

afterEach(() => void vi.unstubAllGlobals());

interface Asked {
  to: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}
/** Answers every request with what `answer` says, and keeps what was asked. */
function service(answer: (asked: Asked) => Response | Promise<Response>): Asked[] {
  const all: Asked[] = [];
  vi.stubGlobal("fetch", async (to: string, init: RequestInit) => {
    const { body } = init;
    const asked = { to, method: init.method!, headers: init.headers as Record<string, string>, body: body instanceof FormData ? Object.fromEntries(body) : body ? JSON.parse(body as string) : undefined };
    all.push(asked);
    init.signal?.throwIfAborted();
    return answer(asked);
  });
  return all;
}
/** The browser's own `fetch`, as `service` has put it there. */
const k = { key: "k", fetch: ((url, init) => fetch(url, init)) as typeof fetch };
const sound = () => new Response("sound", { headers: { "content-type": "audio/mpeg" } });
const speaker = (id: string) => speakers.find((s) => s.id === id)!;
const listener = (id: string) => listeners.find((s) => s.id === id)!;

describe("what is taken if nobody chose", () => {
  it("is the first whose service has a key", () => {
    expect(pick(speakers, null, (s) => s === "elevenlabs" || s === "nano-gpt")?.id).toBe("nano-gpt/xai-tts");
    expect(pick(listeners, null, () => true)?.service).toBe("mistral");
    expect(pick(listeners, null, () => false)).toBeUndefined();
  });

  it("gives way to a choice, as long as that has a key", () => {
    expect(pick(speakers, "elevenlabs/eleven_v4_turbo", () => true)?.model).toBe("eleven_v4_turbo");
    expect(pick(speakers, "elevenlabs/eleven_v4_turbo", (s) => s === "xai")?.service).toBe("xai");
  });
});

describe("speaking", () => {
  const text = "[teasing] Well, [laugh] <whisper>come here</whisper>.";

  it("asks xAI, with the tags it knows and without moods", async () => {
    const asked = service(sound);
    expect((await speak(speaker("xai/grok-tts"), k, "eve", text)).size).toBe(5);
    expect(asked).toEqual([{ to: "https://api.x.ai/v1/tts", method: "POST", headers: { Authorization: "Bearer k", "Content-Type": "application/json" }, body: { text: "Well, [laugh] <whisper>come here</whisper>.", voice_id: "eve", language: "auto" } }]);
  });

  it("takes the sound out of JSON", async () => {
    service(() => Response.json({ audio: btoa("sound"), content_type: "audio/mpeg" }));
    expect(await (await speak(speaker("xai/grok-tts"), k, "eve", "Hello.")).text()).toBe("sound");
    service(() => Response.json({ hello: 1 }));
    await expect(speak(speaker("xai/grok-tts"), k, "eve", "Hello.")).rejects.toMatchObject({ trouble: "stranger" });
  });

  it("asks ElevenLabs, with everything", async () => {
    const asked = service(sound);
    await speak(speaker("elevenlabs/eleven_v4"), k, "a b", text);
    expect(asked[0]).toMatchObject({ to: "https://api.elevenlabs.io/v1/text-to-speech/a%20b?output_format=mp3_44100_128", headers: { "xi-api-key": "k" }, body: { text, model_id: "eleven_v4" } });
    expect(asked[0]!.headers.Authorization).toBeUndefined();
  });

  it("asks nano-gpt", async () => {
    const asked = service(sound);
    await speak(speaker("nano-gpt/xai-tts"), k, "leo", "Hello.");
    expect(asked[0]).toMatchObject({ to: "https://nano-gpt.com/api/v1/audio/speech", body: { model: "xai-tts", input: "Hello.", voice: "leo" } });
  });

  it("lets no voice's id lead to another address", async () => {
    const asked = service(sound);
    for (const id of ["", "..", "a/b", "a?b", "a#b"]) await expect(speak(speaker("elevenlabs/eleven_v4"), k, id, "Hello.")).rejects.toMatchObject({ trouble: "refused" });
    expect(asked).toEqual([]);
  });

  it("says what went wrong", async () => {
    const wrong = async (answer: () => Response | Promise<Response>) => {
      service(answer);
      return speak(speaker("xai/grok-tts"), k, "eve", "Hello.").catch((e: unknown) => e);
    };
    expect(await wrong(() => new Response('{"detail":{"message":"No credits"}}', { status: 401 }))).toMatchObject({ trouble: "key", detail: "No credits" });
    expect(await wrong(() => new Response("<html>", { status: 502 }))).toMatchObject({ trouble: "busy", detail: "" });
    expect(await wrong(() => new Response('{"error":"Not this"}', { status: 400 }))).toMatchObject({ trouble: "refused", detail: "Not this" });
    expect(await wrong(() => new Response("<html>", { headers: { "content-type": "text/html" } }))).toMatchObject({ trouble: "stranger" });
    expect(await wrong(() => Promise.reject(new TypeError("Failed to fetch")))).toMatchObject({ trouble: "unreachable" });
  });

  it("ends when it is told to, and that is no failure", async () => {
    service(sound);
    await expect(speak(speaker("xai/grok-tts"), k, "eve", "Hello.", AbortSignal.abort())).rejects.toMatchObject({ name: "AbortError" });
  });
});

describe("the voices", () => {
  it("come from ElevenLabs page by page, without those that call themselves a child's", async () => {
    const pages = [
      { voices: [{ voice_id: "1", name: "Rosa", category: "premade", labels: { gender: "female", language: "en" }, description: "Warm" }, { voice_id: "2", name: "Kid Tom", category: "premade" }], has_more: true, next_page_token: "p 2" },
      { voices: [{ voice_id: "3", name: "Mine", category: "cloned", labels: null }, { voice_id: "4", name: "Sunny", labels: { descriptive: "childlike" } }, { name: "no id" }], has_more: false },
    ];
    const asked = service(() => Response.json(pages.shift()));
    expect(await voicesOf(speaker("elevenlabs/eleven_v4"), k)).toEqual({ voices: [{ id: "1", name: "Rosa", own: false, gender: "female", language: "en", description: "Warm" }, { id: "3", name: "Mine", own: true }], hidden: 2 });
    expect(asked.map((a) => a.to)).toEqual(["https://api.elevenlabs.io/v2/voices?page_size=100", "https://api.elevenlabs.io/v2/voices?page_size=100&next_page_token=p%202"]);
  });

  it("don't go round in circles", async () => {
    const asked = service(() => Response.json({ voices: [], has_more: true, next_page_token: "same" }));
    await voicesOf(speaker("elevenlabs/eleven_v4"), k);
    expect(asked).toHaveLength(2);
  });

  it("come from xAI and nano-gpt", async () => {
    service(() => Response.json({ voices: [{ voice_id: "ara", name: "Ara" }, { voice_id: 7 }] }));
    expect(await voicesOf(speaker("xai/grok-tts"), k)).toEqual({ voices: [{ id: "ara", name: "Ara" }], hidden: 0 });
    service(() => Response.json({ data: [{ id: "elevenlabs/eleven-v4", supported_parameters: { voices: ["Rachel", "Little girl"] } }] }));
    expect(await voicesOf(speaker("nano-gpt/elevenlabs/eleven-v4"), k)).toEqual({ voices: [{ id: "Rachel", name: "Rachel" }], hidden: 1 });
    service(() => Response.error());
    expect((await voicesOf(speaker("nano-gpt/xai-tts"), k)).voices).toHaveLength(5);
  });

  it("are not made up where a service says something else", async () => {
    service(() => Response.json({ hello: 1 }));
    for (const s of speakers.filter((s) => s.id !== "nano-gpt/xai-tts")) await expect(voicesOf(s, k)).rejects.toMatchObject({ trouble: "stranger" });
  });
});

describe("listening", () => {
  const recording = wav(new Float32Array(16));
  const heard = async (id: string) => {
    const asked = service(() => Response.json({ text: " Hello there. " }));
    expect(await transcribe(listener(id), k, recording)).toBe("Hello there.");
    const { file, ...fields } = asked[0]!.body as { file: File };
    expect([file.name, file.type]).toEqual(["recording.wav", "audio/wav"]);
    return { to: asked[0]!.to, fields };
  };

  it("sends the recording where it belongs", async () => {
    expect(await heard("mistral/voxtral-mini-latest")).toEqual({ to: "https://api.mistral.ai/v1/audio/transcriptions", fields: { model: "voxtral-mini-latest" } });
    expect(await heard("xai/grok-stt")).toEqual({ to: "https://api.x.ai/v1/stt", fields: {} });
    expect(await heard("nano-gpt/xai/speech-to-text/v1")).toEqual({ to: "https://nano-gpt.com/api/v1/audio/transcriptions", fields: { model: "xai/speech-to-text/v1" } });
    expect(await heard("elevenlabs/scribe_v2")).toEqual({ to: "https://api.elevenlabs.io/v1/speech-to-text", fields: { model_id: "scribe_v2", tag_audio_events: "false" } });
  });

  it("takes nothing for an answer that isn't one", async () => {
    service(() => Response.json({}));
    await expect(transcribe(listener("xai/grok-stt"), k, recording)).rejects.toMatchObject({ trouble: "stranger" });
  });
});

it("writes WAV", async () => {
  const view = new DataView(await wav(new Float32Array([0, 1, -1, 2])).arrayBuffer());
  const letters = (at: number) => String.fromCharCode(...new Uint8Array(view.buffer, at, 4));
  expect([letters(0), letters(8), letters(36), view.getUint32(24, true), view.getUint32(40, true)]).toEqual(["RIFF", "WAVE", "data", 16_000, 8]);
  expect([0, 1, 2, 3].map((n) => view.getInt16(44 + n * 2, true))).toEqual([0, 32767, -32768, 32767]);
});

describe("another way to a service", () => {
  it("is taken for every request, and the direct one isn't", async () => {
    const direct = service(() => sound());
    const sent: string[] = [];
    const access = {
      key: "k",
      fetch: async (url: unknown) => {
        sent.push(new URL(String(url)).pathname);
        return String(url).endsWith("/tts") ? sound() : Response.json({ text: "Hello", voices: [] });
      },
    };
    await speak(speaker("xai/grok-tts"), access, "eve", "Hello");
    await transcribe(listener("xai/grok-stt"), access, wav(new Float32Array(1)));
    await voicesOf(speaker("elevenlabs/eleven_v4"), access);
    await tryKey("mistral", access);
    expect(sent).toEqual(["/v1/tts", "/v1/stt", "/v2/voices", "/v1/models"]);
    expect(direct).toEqual([]);
  });

  it("says itself why it is closed", async () => {
    const closed = new Error("The computer at home is off");
    await expect(tryKey("xai", { key: "k", fetch: () => Promise.reject(closed) })).rejects.toBe(closed);
    await expect(tryKey("xai", { key: "k", fetch: () => Promise.reject(new TypeError("Failed to fetch")) })).rejects.toMatchObject({ trouble: "unreachable" });
  });
});
