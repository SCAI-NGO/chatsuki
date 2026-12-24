// SPDX-License-Identifier: AGPL-3.0-or-later
import { inflateSync } from "node:zlib";
import { afterEach, describe, expect, it, vi } from "vitest";
import { contextOf, effortFor, isProfile, probe, questions, usesTools } from "../src/index.ts";
import { at, type Answers, error, events, lines, serve } from "./fake.ts";

afterEach(() => vi.unstubAllGlobals());

const city = (text: string) => /in (\w+) right/.exec(text)![1]!;
/** The colour in the middle of the picture it was shown. */
function seen(data: string): string {
  const png = Buffer.from(data, "base64");
  const at = png.indexOf("IDAT");
  const [r, g, b] = inflateSync(png.subarray(at + 4, at + 4 + png.readUInt32BE(at - 4))).subarray(1, 4) as unknown as [number, number, number];
  const names: Record<string, string> = { "220,20,20": "red", "20,160,40": "green", "20,40,220": "blue", "250,220,20": "yellow", "0,0,0": "black", "250,130,10": "orange" };
  return names[`${r},${g},${b}`]!;
}

/** An Ollama with one model that thinks, uses tools and sees, and does as it is told. */
function good(change: (body: any) => unknown = () => undefined): Answers {
  let tries = 0;
  return {
    "/api/version": () => ({ version: "1" }),
    "/api/ps": () => ({ models: [{ name: "m", context_length: 4096 }] }),
    "/api/show": () => ({ capabilities: ["completion", "tools", "vision", "thinking"], thinking: { values: [false, "low", "high"], default: "high" }, model_info: { "m.context_length": 131072 }, serving_context_length: 4096 }),
    "/api/chat": (body) => {
      const { think, _debug_render_only, messages, tools } = body;
      if (_debug_render_only) return think === "banana" ? error(400, "invalid think value") : { _debug_info: { rendered_template: `think ${["low", "minimal"].includes(think) ? "low" : think === false ? "no" : "high"}` } };
      const changed = change({ ...body, tries: ++tries });
      if (changed) return changed;
      const last = messages.at(-1);
      const thinking = think === false ? {} : { thinking: "Hm" };
      const end = { done: true, done_reason: "stop" };
      if (tools && last.role === "user") return lines({ message: { ...thinking, tool_calls: [{ function: { name: "get_weather", arguments: { city: city(last.content) } } }] } }, end);
      return lines({ message: { ...thinking, content: last.images ? `It is ${seen(last.images[0])}.` : "It is 42." } }, end);
    },
  };
}

describe("the check of a model", () => {
  it("finds out what it can do", async () => {
    const asked = serve(good());
    const steps: number[] = [];
    const profile = await probe(at("ollama"), "m", { step: (done) => steps.push(done) });
    expect(profile).toMatchObject({
      sends: { off: { think: false }, default: { think: true }, low: { think: "low" }, high: { think: "high" } },
      trace: "field", tools: { thinking: "yes", plain: "yes" }, results: "yes", replays: "yes", pictures: "yes",
      context: { model: 131072, served: 4096, room: 16384 }, lacks: [], mark: " 1",
    });
    expect(contextOf(profile)).toBe(16384);
    expect(isProfile(JSON.parse(JSON.stringify(profile)))).toBe(true);
    expect(steps.at(-1)).toBe(questions);
    expect(steps).toEqual([...steps].sort((a, b) => a - b));
    expect(asked.filter((a) => a.path === "/api/chat" && !a.body._debug_render_only).every((a) => a.body.options.num_ctx === 16384)).toBe(true);
  });
  it("doesn't believe an off that goes on thinking", async () => {
    serve(good(({ think }) => (think === false ? lines({ message: { content: "<think>Hm</think>It is 42." } }, { done: true }) : undefined)));
    const profile = await probe(at("ollama"), "m");
    expect(Object.keys(profile.sends)).toEqual(["default", "low", "high"]);
    expect(profile.tools.plain).toBe("no");
  });
  it("lets tools go that work only now and then", async () => {
    serve(good(({ tools, tries, messages }) => (tools && messages.at(-1).role === "user" && tries % 2 ? lines({ message: { content: "Sunny!" } }, { done: true }) : undefined)));
    expect((await probe(at("ollama"), "m")).tools).toEqual({ thinking: "no", plain: "no" });
  });
  it("forgives one miss", async () => {
    serve(good(({ tools, tries }) => (tools && tries === 7 ? lines({ message: { content: "Sunny!" } }, { done: true }) : undefined)));
    expect((await probe(at("ollama"), "m")).tools).toEqual({ thinking: "yes", plain: "yes" });
  });
  it("takes a refusal for a no, and any other error for nothing", async () => {
    serve(good(({ tools, messages }) => (tools ? error(400, "m does not support tools") : messages[0].images ? error(500, "out of memory") : undefined)));
    expect(await probe(at("ollama"), "m")).toMatchObject({ tools: { thinking: "no", plain: "no" }, results: "no", pictures: "unknown" });
  });
  it("ends when the server is gone or the user has enough", async () => {
    serve({ ...good(), "/api/show": () => error(401, "") });
    await expect(probe(at("ollama"), "m")).rejects.toMatchObject({ trouble: "key" });
    serve(good());
    const stop = new AbortController();
    await expect(probe(at("ollama"), "m", { signal: stop.signal, step: () => stop.abort() })).rejects.toMatchObject({ name: "AbortError" });
  });
  it("asks a busy server again, and takes that for no fault of the model", async () => {
    let n = 0;
    serve(good(() => (++n % 3 === 0 ? new Response("{}", { status: 429, headers: { "Retry-After": "0" } }) : undefined)));
    const steps: number[] = [];
    expect(await probe(at("ollama"), "m", { step: (done) => steps.push(done) })).toMatchObject({ tools: { thinking: "yes", plain: "yes" }, results: "yes", replays: "yes", pictures: "yes" });
    expect(Math.max(...steps)).toBe(questions);
  });
  it("ends when a server stays busy, instead of calling everything unknown", async () => {
    const busy = (wait: string) => new Response("{}", { status: 429, headers: { "Retry-After": wait } });
    let asked = serve(good(({ tools }) => (tools ? busy("0") : undefined)));
    await expect(probe(at("ollama"), "m")).rejects.toMatchObject({ trouble: "busy" });
    expect(asked.filter((a) => a.body.tools)).toHaveLength(5);
    // A limit for the whole day.
    asked = serve(good(({ tools }) => (tools ? busy("40000") : undefined)));
    await expect(probe(at("ollama"), "m")).rejects.toMatchObject({ trouble: "busy", wait: 40000 });
    expect(asked.filter((a) => a.body.tools)).toHaveLength(1);
  });
  it("lets a chat go first", async () => {
    const asked = serve(good());
    let go = () => {};
    const running = probe(at("ollama"), "m", { turn: () => new Promise<void>((r) => (go = r)) });
    await new Promise((r) => setTimeout(r, 5));
    expect(asked).toHaveLength(0);
    const nudge = setInterval(() => go(), 0);
    await running;
    clearInterval(nudge);
    expect(asked.length).toBeGreaterThan(5);
  });
  it("tries what a server without prompts to show can do", async () => {
    serve({
      "/v1/models": () => ({ data: [{ id: "m" }] }),
      "/v1/chat/completions": ({ tools, reasoning_effort, messages }) => {
        if (tools) return error(400, '"auto" tool choice requires --enable-auto-tool-choice and --tool-call-parser to be set');
        if (Array.isArray(messages.at(-1).content)) return error(400, "m is not a multimodal model");
        return events({ choices: [{ delta: { ...(reasoning_effort !== "none" && { reasoning: "Hm" }), content: "It is 42." }, finish_reason: "stop" }] });
      },
    });
    expect(await probe(at("openai"), "m")).toMatchObject({
      sends: { off: { reasoning_effort: "none" }, default: {} }, trace: "field", tools: { thinking: "no", plain: "no" }, pictures: "no", lacks: ["tool parser"],
    });
  });
});

it("thinks for tools where a model uses them only then", async () => {
  serve(good(({ tools, think }) => (tools && think === false ? lines({ message: { content: "Sunny!" } }, { done: true }) : undefined)));
  const profile = await probe(at("ollama"), "m");
  expect(usesTools(profile, "low")).toBe(true);
  expect(usesTools(profile, "off")).toBe(false);
  expect(effortFor(profile, "off", true)).toBe("default");
  expect(effortFor(profile, "off", false)).toBe("off");
});

it("takes nothing for a profile that isn't one", () => {
  for (const bad of [null, {}, { format: 1 }, { format: 2 }, "x"]) expect(isProfile(bad)).toBe(false);
});
