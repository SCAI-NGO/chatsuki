// SPDX-License-Identifier: AGPL-3.0-or-later
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { chatType, messageType } from "../chats/chat";
import { newPersona, type Persona } from "../personas/persona";
import { useChats } from "../state/chats";
import { addPersona, startData } from "../state/data";
import { type Proxy, setProxy } from "../net/ways";
import { useRain } from "../shower/rain";
import { memoryStorage } from "../storage/memory";
import { changeVoice, chooseSpeechWay, connectSpeech, useSpeech, voiceOf } from "./services";
import { pauseSpeaking, readAloud, resumeSpeaking, skipPiece, speakAlong, stopSpeaking, tryPieceAgain, useSpeaking } from "./speaking";

/** What was played; each sound ends when it is told to. */
const heard: { text: string; end: () => void }[] = [];
vi.mock("./output", () => ({
  UnreadableSound: class extends Error {},
  wakeOutput: () => {},
  pauseOutput: async () => {},
  resumeOutput: async () => {},
  play: async (sound: Blob, { signal }: { signal: AbortSignal }) => {
    const text = await sound.text();
    await new Promise<void>((end) => {
      heard.push({ text, end });
      signal.addEventListener("abort", () => end());
    });
  },
}));

let asked: { voice: string; text: string }[];
let refuse: (text: string) => number;
let persona: Persona;
const voices = [
  { voice_id: "ara", name: "Ara" },
  { voice_id: "leo", name: "Leo" },
];
const playing = (n: number) => vi.waitFor(() => expect(heard).toHaveLength(n));
const texts = () => heard.map((h) => h.text);
const message = (text: string) => ({ ...messageType.fresh("m1"), chat: "c1", text });

beforeEach(async () => {
  heard.length = 0;
  asked = [];
  refuse = () => 0;
  vi.stubGlobal("fetch", async (to: string, init: RequestInit = {}) => {
    if (to.endsWith("/tts/voices")) return new Headers(init.headers).get("authorization") === "Bearer right" ? Response.json({ voices }) : new Response("", { status: 401 });
    const body = JSON.parse(init.body as string) as { text: string; voice_id: string };
    asked.push({ voice: body.voice_id, text: body.text });
    const status = refuse(body.text);
    return status ? Response.json({ error: "No." }, { status }) : new Response(body.text, { headers: { "content-type": "audio/mpeg" } });
  });
  await startData(memoryStorage());
  persona = { ...newPersona(), name: "Ren" };
  await addPersona(persona);
  await connectSpeech("xai", " right ");
});
afterEach(() => {
  stopSpeaking();
  vi.unstubAllGlobals();
});

describe("a speech service", () => {
  it("isn't kept with a key it doesn't take, and brings a first voice with it", async () => {
    expect(useSpeech.getState().settings.usual).toEqual({ speaker: "xai/grok-tts", voice: "ara", name: "Ara" });
    expect(await connectSpeech("xai", "wrong")).toEqual({ trouble: "key", detail: "" });
    expect(useSpeech.getState().keys.get("xai")).toEqual({ key: "right", way: { by: "direct" } });
  });

  it("speaks with a persona's own voice, and with the usual one if that service is gone", () => {
    const own = { speaker: "xai/grok-tts", voice: "leo", name: "Leo" };
    expect(voiceOf({ voice: own, narratorVoice: null }, "narrator")?.voice).toBe("leo");
    expect(voiceOf({ voice: { ...own, speaker: "elevenlabs/eleven_v4" }, narratorVoice: null }, "dialogue")?.voice).toBe("ara");
  });
});

describe("the way to a speech service", () => {
  const hestia = { by: "hestia" } as const;
  let through: string[];
  let allowed: boolean;
  const proxy: Proxy = {
    offered: async () => [],
    fetch: async (_, to) => (through.push(String(to)), Response.json({ voices })),
    allow: async () => allowed,
  };
  beforeEach(() => {
    through = [];
    allowed = false;
    setProxy(["hestia"], proxy);
  });
  afterEach(() => setProxy(["hestia"], undefined));
  const way = () => useSpeech.getState().keys.get("xai")?.way.by;

  it("changes once it is allowed, and then holds for every call", async () => {
    expect(await chooseSpeechWay("xai", hestia)).toEqual({ trouble: "forbidden", detail: "https://api.x.ai" });
    expect(way()).toBe("direct");
    allowed = true;
    expect(await chooseSpeechWay("xai", hestia)).toBeUndefined();
    expect(way()).toBe("hestia");
    await voiceOf({ voice: null, narratorVoice: null }, "dialogue")!.access.fetch("https://api.x.ai/v1/tts");
    expect(through).toEqual(["https://api.x.ai/v1/tts"]);
  });

  it("stays when the key is changed", async () => {
    allowed = true;
    await connectSpeech("xai", "another", hestia);
    expect(through[0]).toContain("/tts/voices");
    expect(useSpeech.getState().keys.get("xai")).toEqual({ key: "another", way: hestia });
  });
});

describe("reading aloud", () => {
  it("reads piece by piece, and loads the next one meanwhile", async () => {
    const done = readAloud(message("The first sentence is this one here. The second sentence is that one there."), persona);
    await playing(1);
    expect(useSpeaking.getState()).toMatchObject({ message: "m1", chat: "c1", phase: "playing" });
    await vi.waitFor(() => expect(asked).toHaveLength(2));
    heard[0]!.end();
    await playing(2);
    heard[1]!.end();
    await done;
    expect(useSpeaking.getState().phase).toBe("idle");
    // Once more costs nothing.
    void readAloud(message("The first sentence is this one here. The second sentence is that one there."), persona);
    await playing(3);
    expect(asked).toHaveLength(2);
  });

  it("gives the narrator a voice in roleplay", async () => {
    const both: Persona = { ...persona, roleplay: true, narratorVoice: { speaker: "xai/grok-tts", voice: "leo", name: "Leo" } };
    void readAloud(message("*She looks out of the window for a while.* The harbour is quiet tonight."), both);
    await vi.waitFor(() => expect(asked.map((a) => a.voice)).toEqual(["leo", "ara"]));
  });

  it("pauses and goes on, and stops at once", async () => {
    const done = readAloud(message("The harbour is quiet tonight."), persona);
    await playing(1);
    pauseSpeaking();
    expect(useSpeaking.getState().phase).toBe("paused");
    resumeSpeaking();
    expect(useSpeaking.getState().phase).toBe("playing");
    stopSpeaking();
    expect(useSpeaking.getState()).toMatchObject({ phase: "idle", message: null });
    await done;
  });

  it("leaves out a sentence the service refuses, and says how many", async () => {
    refuse = (text) => (text.startsWith("The first") ? 400 : 0);
    void readAloud(message("The first gull is asleep on the roof. The second gull is awake on the pier."), persona);
    await playing(1);
    expect(texts()).toEqual(["The second gull is awake on the pier."]);
    expect(useSpeaking.getState().skipped).toBe(1);
  });

  it("waits after a failure until it is told to try again or to go on", async () => {
    refuse = () => 401;
    void readAloud(message("The old boat is out on the water. The new boat is still in the yard."), persona);
    await vi.waitFor(() => expect(useSpeaking.getState()).toMatchObject({ phase: "failed", failure: { trouble: "key" } }));
    skipPiece();
    await vi.waitFor(() => expect(useSpeaking.getState().phase).toBe("failed"));
    refuse = () => 0;
    await vi.waitFor(() => (tryPieceAgain(), expect(heard).toHaveLength(1)));
    expect(texts()).toEqual(["The new boat is still in the yard."]);
  });

  it("doesn't use a voice the service no longer lists", async () => {
    await changeVoice({ usual: { speaker: "xai/grok-tts", voice: "old", name: "Old" } });
    void readAloud(message("The harbour is quiet tonight."), persona);
    await vi.waitFor(() => expect(useSpeaking.getState().failure?.trouble).toBe("gone"));
    expect(asked).toEqual([]);
  });
});

describe("speaking along", () => {
  const come = (text: string) => useChats.setState({ coming: new Map([["c1", { id: "m2", before: null, thinking: "", text, steps: [], checks: false }]]) });
  beforeEach(() => useChats.setState({ chats: [{ ...chatType.fresh("c1"), persona: persona.id }], messages: new Map(), coming: new Map(), failed: new Map() }));

  it("reads each paragraph when it is finished, and the last when the answer is", async () => {
    const done = speakAlong("c1");
    come("The harbour is quiet tonight.");
    await Promise.resolve();
    expect(useSpeaking.getState()).toMatchObject({ chat: "c1", phase: "waiting" });
    come("The harbour is quiet tonight.\n\nNobody is out");
    await playing(1);
    heard[0]!.end();
    await vi.waitFor(() => expect(useSpeaking.getState()).toMatchObject({ phase: "waiting", message: "m2" }));
    const text = "The harbour is quiet tonight.\n\nNobody is out at this hour.";
    useChats.setState({ messages: new Map([["m2", { ...message(text), id: "m2", end: "done" }]]), coming: new Map() });
    await playing(2);
    expect(texts()).toEqual(["The harbour is quiet tonight.", "Nobody is out at this hour."]);
    heard[1]!.end();
    await done;
  });

  it("ends when no answer comes, and with an answer that is stopped", async () => {
    let done = speakAlong("c1");
    useChats.setState({ failed: new Map([["c1", { trouble: "busy", detail: "" }]]) });
    await done;
    done = speakAlong("c1");
    come("The harbour is quiet tonight.\n\nNobody");
    await playing(1);
    useChats.setState({ messages: new Map([["m2", { ...message("The harbour is quiet tonight.\n\nNobody"), id: "m2", end: "stopped" }]]), coming: new Map() });
    heard[0]!.end();
    await done;
    expect(useSpeaking.getState().phase).toBe("idle");
  });
});

describe("an emoji shower", () => {
  const falling = () => [...useRain.getState().showers.values()].map((drops) => drops[0]!.emoji);
  beforeEach(() => useRain.setState({ showers: new Map() }));

  it("falls when its place is heard, and after the last words when nothing follows it", async () => {
    const done = readAloud(message("First we wait for a good while.\n\nNow it is time, at long last! [sfx:emoji-shower 🔥]\n\n[sfx:emoji-shower 🎉]"), persona);
    await playing(1);
    expect(falling()).toEqual([]);
    heard[0]!.end();
    await playing(2);
    expect(texts()[1]).toBe("Now it is time, at long last!");
    expect(falling()).toEqual(["🔥"]);
    heard[1]!.end();
    await done;
    expect(falling()).toEqual(["🔥", "🎉"]);
  });
});
