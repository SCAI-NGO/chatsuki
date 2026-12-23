// SPDX-License-Identifier: AGPL-3.0-or-later
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pathTo } from "../chats/chat";
import { newPersona, type Persona } from "../personas/persona";
import { beginChat, chatOf, quiet, send, setUnsent, unsentKey, useChats } from "../state/chats";
import { addPersona, startData } from "../state/data";
import { connect } from "../state/models";
import { memoryStorage } from "../storage/memory";
import { type Asked, fakeOllama } from "../test/models";
import { dictate, dropDictation, finishDictation, useDictation } from "./dictation";
import { endLive, holdLive, interruptLive, resumeLive, startLive, tryLiveAgain, useLive } from "./live";
import type { MicrophoneOptions } from "./microphone";
import { changeVoice, connectSpeech } from "./services";
import { useSpeaking } from "./speaking";

const { microphones, sounds } = vi.hoisted(() => ({
  microphones: [] as { options: MicrophoneOptions; open: boolean }[],
  sounds: [] as { text: string; end: () => void }[],
}));
let refused = "";
let down = false;
vi.mock("./microphone", async (real) => {
  const { MicrophoneError } = await real<typeof import("./microphone")>();
  return {
    MicrophoneError,
    openMicrophone: async (options: MicrophoneOptions) => {
      if (refused) throw new MicrophoneError(refused as "denied");
      const one = { options, open: true };
      microphones.push(one);
      const close = (throwAway = false) => {
        if (one.open && !throwAway && options.mode === "hold") options.onEnd({ pcm: new Float32Array(16000), seconds: 1 });
        one.open = false;
      };
      return { close, setPause() {}, setSensitivity() {} };
    },
  };
});
vi.mock("../state/vault", () => ({ stillUsed: () => {} }));
vi.mock("./output", () => ({
  UnreadableSound: class extends Error {},
  wakeOutput: () => {},
  pauseOutput: async () => {},
  resumeOutput: async () => {},
  outputAnalyser: () => undefined,
  play: async (sound: Blob, { signal }: { signal: AbortSignal }) => {
    const text = await sound.text();
    await new Promise<void>((end) => {
      sounds.push({ text, end });
      signal.addEventListener("abort", () => end());
    });
  },
}));

let asked: Asked[];
let persona: Persona;
let chat: string;
/** What the service writes down, one after the other; a number is an error's status. */
let words: (string | number)[];
const ears = () => microphones.at(-1)!;
const open = () => microphones.filter((m) => m.open).length;
const phase = (of: string) => vi.waitFor(() => expect(useLive.getState().phase).toBe(of));
const say = async (text: string | number) => {
  words.push(text);
  await phase("listening");
  ears().options.onStart!();
  expect(useLive.getState().phase).toBe("hearing");
  ears().options.onEnd({ pcm: new Float32Array(16000), seconds: 1 });
};
const said = () => pathTo(useChats.getState().messages, chatOf(chat)!.tip).map((m) => m.text);
const field = () => useChats.getState().unsent.get(unsentKey(chatOf(chat)!)) ?? "";

beforeEach(async () => {
  microphones.length = sounds.length = 0;
  refused = "";
  down = false;
  words = [];
  asked = fakeOllama((a) => (down ? { status: 503, error: "Busy" } : `The answer to this is ${a.messages.at(-1)!.content}`));
  const models = fetch;
  vi.stubGlobal("fetch", async (to: string, init: RequestInit = {}) => {
    if (!to.startsWith("https://api.x.ai/")) return models(to, init);
    if (to.endsWith("/tts/voices")) return Response.json({ voices: [{ voice_id: "ara", name: "Ara" }] });
    if (to.endsWith("/tts")) return new Response((JSON.parse(init.body as string) as { text: string }).text, { headers: { "content-type": "audio/mpeg" } });
    const next = words.shift();
    return typeof next === "number" ? new Response("", { status: next }) : Response.json({ text: next });
  });
  await startData(memoryStorage());
  persona = { ...newPersona(), name: "Ren", chatMode: "ongoing", timeAwareness: false };
  await addPersona(persona);
  await connect("localhost:11434", "");
  await connectSpeech("xai", "key");
  beginChat(persona.id);
  chat = useChats.getState().begun.get(persona.id)!.id;
});
afterEach(async () => {
  endLive();
  dropDictation();
  await quiet();
  vi.unstubAllGlobals();
});

describe("words that come while somebody speaks", () => {
  const spoken = { pcm: new Float32Array(16000), seconds: 1 };

  it("are shown, and are what is sent; the recording stays here", async () => {
    startLive(chat);
    await phase("listening");
    ears().options.onStart!();
    ears().options.onWords!("What about");
    expect(useLive.getState().words).toBe("What about");
    ears().options.onEnd({ ...spoken, words: Promise.resolve("What about eggs?") });
    await phase("speaking");
    expect(said()[0]).toBe("What about eggs?");
  });

  it("are made from the recording if they fail", async () => {
    words.push("What about tea?", "And milk?");
    startLive(chat);
    await phase("listening");
    ears().options.onStart!();
    ears().options.onEnd({ ...spoken, words: Promise.reject(new Error("gone")) });
    await phase("speaking");
    expect(said()[0]).toBe("What about tea?");
    endLive();
    await quiet();
    await dictate(chat, "speech");
    ears().options.onStart!();
    ears().options.onWords!("And");
    expect(useDictation.getState().words).toBe("And");
    ears().options.onEnd({ ...spoken, words: Promise.reject(new Error("gone")) });
    await vi.waitFor(() => expect(field()).toBe("And milk?"));
    expect(useDictation.getState().words).toBe("");
  });
});

describe("live voice", () => {
  it("hears, asks, speaks, and hears again; the microphone is off while the persona has its turn", async () => {
    startLive(chat);
    await say("What about eggs?");
    await phase("speaking");
    expect(open()).toBe(0);
    expect(sounds[0]!.text).toBe("The answer to this is What about eggs?");
    expect(said()[0]).toBe("What about eggs?");
    sounds[0]!.end();
    await phase("listening");
    await say("And rice?");
    await phase("speaking");
    expect(said()).toHaveLength(4);
    endLive();
    expect(useLive.getState().phase).toBe("off");
    expect(useSpeaking.getState().phase).toBe("idle");
  });

  it("listens on when nothing was understood, and tries again after a failure without losing what was said", async () => {
    startLive(chat);
    await say("");
    await phase("listening");
    await say(401);
    await phase("failed");
    expect(useLive.getState().failure?.trouble).toBe("key");
    words = ["Eggs"];
    tryLiveAgain();
    await phase("speaking");
    expect(said()[0]).toBe("Eggs");
  });

  it("stops the persona at a tap and listens", async () => {
    startLive(chat);
    await say("Eggs");
    await phase("speaking");
    interruptLive();
    expect(useSpeaking.getState().phase).toBe("idle");
    await phase("listening");
    expect(open()).toBe(1);
  });

  it("holds with the microphone off, and goes on", async () => {
    startLive(chat);
    await phase("listening");
    holdLive();
    expect(open()).toBe(0);
    resumeLive();
    await vi.waitFor(() => expect(open()).toBe(1));
    await say("Eggs");
    await phase("speaking");
    holdLive();
    expect(useSpeaking.getState().phase).toBe("paused");
    sounds[0]!.end();
    await phase("listening");
    // Its turn came while it was held.
    expect(open()).toBe(0);
    resumeLive();
    await vi.waitFor(() => expect(open()).toBe(1));
  });

  it("lets somebody talk over the persona if that is wanted, but not cough over it", async () => {
    await changeVoice({ barge: true });
    startLive(chat);
    await say("Eggs");
    await phase("speaking");
    expect(open()).toBe(1);
    ears().options.onStart!();
    expect(useSpeaking.getState().phase).toBe("paused");
    ears().options.onMisfire!();
    expect(useSpeaking.getState().phase).toBe("playing");
    words.push("No, rice");
    ears().options.onStart!();
    ears().options.onEnd({ pcm: new Float32Array(16000), seconds: 1 });
    expect(useSpeaking.getState().phase).toBe("idle");
    await phase("speaking");
    expect(sounds.at(-1)!.text).toContain("No, rice");
    expect(open()).toBe(1);
  });

  it("speaks the answer to something typed as well", async () => {
    startLive(chat);
    await phase("listening");
    void send(chat, persona, "Typed");
    await phase("speaking");
    expect(open()).toBe(0);
    sounds[0]!.end();
    await phase("listening");
  });

  it("goes on when no answer comes", async () => {
    startLive(chat);
    down = true;
    await say("Eggs");
    await vi.waitFor(() => expect(useChats.getState().failed.get(chat)).toMatchObject({ trouble: "busy" }));
    await phase("listening");
    expect(open()).toBe(1);
  });

  it("says why there is no microphone", async () => {
    refused = "denied";
    startLive(chat);
    await phase("failed");
    expect(useLive.getState().failure?.trouble).toBe("denied");
    refused = "";
    tryLiveAgain();
    await phase("listening");
  });
});

describe("dictation", () => {
  it("puts what is said behind what stands there, until it is told to end", async () => {
    setUnsent(unsentKey(chatOf(chat)!), "Buy");
    await dictate(chat, "speech");
    words = ["eggs", "and rice."];
    for (let n = 0; n < 2; n++) ears().options.onEnd({ pcm: new Float32Array(16000), seconds: 1 });
    expect(await finishDictation()).toBe(true);
    expect(field()).toBe("Buy eggs and rice.");
    expect(useDictation.getState().phase).toBe("off");
    expect(open()).toBe(0);
    expect(asked).toEqual([]);
  });

  it("takes everything while the button is held, also if it was let go early", async () => {
    words = ["eggs"];
    const begun = dictate(chat, "hold");
    void finishDictation();
    await begun;
    await vi.waitFor(() => expect(useDictation.getState().phase).toBe("off"));
    expect(field()).toBe("eggs");
    expect(open()).toBe(0);
  });

  it("keeps what is there and says why when the service fails", async () => {
    await dictate(chat, "speech");
    words = ["eggs", 429];
    for (let n = 0; n < 2; n++) ears().options.onEnd({ pcm: new Float32Array(16000), seconds: 1 });
    expect(await finishDictation()).toBe(false);
    expect(field()).toBe("eggs");
    expect(useDictation.getState()).toMatchObject({ phase: "off", failure: { trouble: "busy" } });
  });
});
