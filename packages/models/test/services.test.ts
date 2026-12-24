// SPDX-License-Identifier: AGPL-3.0-or-later
import { afterEach, describe, expect, it, vi } from "vitest";
import { about, answer, chat, offers, type Part, probe, recognise, type ServiceId, services, tidyAddress } from "../src/index.ts";
import { at, error, events, lines, serve } from "./fake.ts";

afterEach(() => vi.unstubAllGlobals());

const service = (kind: ServiceId, more = {}) => ({ ...at(kind, "k"), address: services[kind].address, ...more });
const say = (delta: object, finish_reason: string | null = null) => ({ choices: [{ delta, finish_reason }] });
const model = (id: string, more = {}) => ({ id, name: `The ${id}`, context_length: 1000, architecture: { input_modalities: ["text"], output_modalities: ["text"] }, pricing: { prompt: "0.0000025", completion: "0.00001" }, supported_parameters: ["tools"], ...more });

describe("an address of a service", () => {
  it.each([
    ["openrouter.ai", "https://openrouter.ai/api"],
    ["https://openrouter.ai/api/v1/chat/completions", "https://openrouter.ai/api"],
    ["https://api.nano-gpt.com/api/v1", "https://nano-gpt.com/api"],
    ["nano-gpt.com", "https://nano-gpt.com/api"],
    ["http://api.tensorx.ai/v1", "https://api.tensorx.ai"],
    ["https://ollama.com/api", "https://ollama.com"],
  ])("%s", (typed, whole) => expect(tidyAddress(typed)).toBe(whole));
  it("is no other one that looks like it", () => expect(tidyAddress("https://openrouter.ai.example.org/v1")).toBe("https://openrouter.ai.example.org"));
});

describe("connecting a service", () => {
  it("wants a key, because its list is open to everybody", async () => {
    const asked = serve({});
    await expect(recognise(service("openrouter", { key: "" }))).rejects.toMatchObject({ trouble: "key" });
    expect(asked).toEqual([]);
  });
  it("finds out whether the key of Ollama Cloud is right", async () => {
    serve({ "/api/balance": () => error(401, "Invalid credentials.") });
    await expect(recognise(service("ollamacloud"))).rejects.toMatchObject({ trouble: "key" });
    serve({ "/api/balance": () => ({ included: {} }) });
    expect((await recognise(service("ollamacloud"))).kind).toBe("ollamacloud");
  });
  it("finds out whether the key of nano-gpt is right", async () => {
    serve({ "/api/v1/usage": () => error(401, "Invalid API key") });
    await expect(recognise(service("nano-gpt"))).rejects.toMatchObject({ trouble: "key" });
    serve({ "/api/v1/usage": () => ({ object: "usage" }) });
    expect((await recognise(service("nano-gpt"))).kind).toBe("nano-gpt");
  });
  it("doesn't take a page that checks for robots for a wrong key", async () => {
    serve({ "/api/v1/chat/completions": () => new Response("<!DOCTYPE html><title>Security Checkpoint</title>", { status: 403 }) });
    await expect(answer(service("nano-gpt"), "m", { turns: [] })).rejects.toMatchObject({ trouble: "busy", detail: "" });
  });
  it("doesn't take a plan or a rule that forbids something for a wrong key", async () => {
    serve({ "/api/chat": () => error(403, "this model requires a subscription") });
    await expect(answer(service("ollamacloud"), "m", { turns: [] })).rejects.toMatchObject({ trouble: "refused", detail: "this model requires a subscription" });
  });
});

describe("OpenRouter", () => {
  it("offers what the key may use, with names and prices", async () => {
    serve({ "/api/v1/models/user": () => ({ data: [model("a/one", { endpoints: ["/api/v1/chat/completions", "/api/v1/messages"], architecture: { input_modalities: ["text", "image"] } }), model("a/paints", { architecture: { output_modalities: ["image"] } }), model("a/one:batch", { endpoints: ["/api/v1/batches"] }), model("openrouter/auto", { pricing: { prompt: "-1", completion: "-1" } })] }) });
    expect(await offers(service("openrouter"))).toEqual([
      { id: "a/one", elsewhere: false, name: "The a/one", context: 1000, price: { input: 2.5, output: 10 }, pictures: true },
      { id: "openrouter/auto", elsewhere: false, name: "The openrouter/auto", context: 1000, pictures: false },
    ]);
  });
  it("offers and asks only providers that keep nothing, where that is wanted", async () => {
    const asked = serve({
      "/api/v1/models/user": () => ({ data: [model("a/one"), model("a/two")] }),
      "/api/v1/models": (_, url) => ({ data: url.searchParams.get("zdr") === "true" ? [model("a/two")] : [] }),
      "/api/v1/chat/completions": () => events(say({ content: "ok" }, "stop")),
    });
    const server = service("openrouter", { keepsNothing: true });
    expect((await offers(server)).map((o) => o.id)).toEqual(["a/two"]);
    await answer(server, "a/two", { turns: [] });
    expect(asked.at(-1)!.body.provider).toEqual({ zdr: true });
  });
  it("says what a model takes", async () => {
    const reasoning = { mandatory: true, supported_efforts: ["high", "low"], default_effort: "high" };
    serve({ "/api/v1/models/user": () => ({ data: [model("a/one", { reasoning, architecture: { input_modalities: ["text", "image"] } }), model("a/two")] }) });
    expect(await about(service("openrouter"), "a/one")).toMatchObject({ thinks: true, thinking: { levels: ["high", "low"], off: false, usual: "high" }, tools: true, pictures: true, context: { served: 1000 } });
    expect(await about(service("openrouter"), "a/two")).toMatchObject({ thinks: false, pictures: false });
  });
  it("has Anthropic's models remember a long chat, and asks others for nothing they don't know", async () => {
    const asked = serve({ "/api/v1/chat/completions": () => events(say({ content: "ok" }, "stop")), "/v1/chat/completions": () => events(say({ content: "ok" }, "stop")) });
    await answer(service("openrouter"), "anthropic/m", { turns: [] });
    await answer(service("openrouter"), "a/m", { turns: [] });
    await answer(at("openai"), "anthropic/m", { turns: [] });
    expect(asked.map((a) => a.body.cache_control)).toEqual([{ type: "ephemeral" }, undefined, undefined]);
  });
  it("gives sealed thinking back whole after a tool", async () => {
    const asked = serve({
      "/api/v1/chat/completions": () =>
        events(
          say({ reasoning: "H", reasoning_details: [{ type: "reasoning.text", index: 0, text: "H" }] }),
          say({ reasoning: "m", reasoning_details: [{ type: "reasoning.text", index: 0, text: "m" }] }),
          say({ reasoning_details: [{ type: "reasoning.text", index: 0, signature: "sig" }, { type: "reasoning.encrypted", index: 1, data: "x" }] }),
          say({ tool_calls: [{ index: 0, id: "c", function: { name: "read", arguments: "{}" } }] }, "tool_calls"),
        ),
    });
    const parts: Part[] = [];
    for await (const part of chat(service("openrouter"), "a/m", { turns: [] })) parts.push(part);
    const sealed = [{ type: "reasoning.text", index: 0, text: "Hm", signature: "sig" }, { type: "reasoning.encrypted", index: 1, data: "x" }];
    expect(parts).toContainEqual({ type: "sealed", sealed });
    await answer(service("openrouter"), "a/m", { turns: [{ role: "assistant", text: "", calls: [{ id: "c", name: "read", input: {} }], sealed }] });
    expect(asked.at(-1)!.body.messages[0].reasoning_details).toEqual(sealed);
  });
  it("is checked by the efforts it names, and an off that is refused is none", async () => {
    const asked = serve({
      "/api/v1/models/user": () => ({ data: [model("a/one", { supported_parameters: [], reasoning: { mandatory: false, supported_efforts: ["high", "low"], default_effort: "high" } })] }),
      "/api/v1/chat/completions": ({ reasoning }) => (reasoning?.enabled === false ? error(400, "Reasoning is mandatory for this endpoint and cannot be disabled") : events(say({ reasoning: "Hm", content: "It is 42." }, "stop"))),
    });
    expect(await probe(service("openrouter"), "a/one")).toMatchObject({ sends: { default: { reasoning: { effort: "high" } }, low: { reasoning: { effort: "low" } }, high: { reasoning: { effort: "high" } } }, trace: "field", tools: { thinking: "no" }, pictures: "no" });
    expect((await probe(service("openrouter"), "a/one")).sends.off).toBeUndefined();
    expect(asked.every((a) => a.path.startsWith("/api/v1/"))).toBe(true);
  });
});

describe("nano-gpt", () => {
  type Told = string | undefined;
  /** A model that makes `did` of the effort it is told, and thinks where that isn't "none". */
  const does = (reasoning: object | undefined, did: (told: Told) => string | Response, more = {}) => ({
    "/api/v1/models": (_: unknown, url: URL) => ({
      data: [{ id: "a/one", ...(url.searchParams.get("detailed") === "true" && { name: "One", created: 7, context_length: 1000, capabilities: { reasoning: true, tool_calling: false, vision: false }, pricing: { prompt: 0.08, completion: 0.45, unit: "per_million_tokens" }, ...(reasoning && { reasoning }), ...more }) }],
    }),
    "/api/v1/chat/completions": ({ reasoning_effort }: any) => {
      const effort = did(reasoning_effort);
      if (effort instanceof Response) return effort;
      const said = events(say({ ...(!["none", "low, silently"].includes(effort) && { reasoning: "Hm" }), content: "It is 42." }, "stop"));
      said.headers.set("X-NanoGPT-Effective-Reasoning-Effort", effort.split(",")[0]!);
      return said;
    },
  });
  const effort = (e: string) => ({ reasoning_effort: e });

  it("offers its models with names and prices", async () => {
    serve(does(undefined, () => "none"));
    expect(await offers(service("nano-gpt"))).toEqual([{ id: "a/one", elsewhere: false, name: "One", context: 1000, price: { input: 0.08, output: 0.45 }, pictures: false }]);
  });
  it("finds a model that thinks only when it is told to, as DeepSeek V4.1 Flash", async () => {
    serve(does({ supported_efforts: ["none", "low", "high", "max"], toggleable: true }, (told = "none") => (told === "medium" ? error(400, "Invalid request parameters.") : told)));
    expect(await probe(service("nano-gpt"), "a/one")).toMatchObject({ sends: { off: effort("none"), default: effort("high"), low: effort("low"), high: effort("high"), max: effort("max") }, trace: "field", context: { model: 1000, served: 1000 } });
  });
  it("offers no off where the model has none, though it thinks little by itself, as GLM 5.4", async () => {
    serve(does({ supported_efforts: ["low", "high", "max"] }, (told = "low") => (told === "medium" ? error(400, "Invalid request parameters.") : ["none", "low"].includes(told) ? "low, silently" : told)));
    expect((await probe(service("nano-gpt"), "a/one")).sends).toEqual({ default: effort("high"), low: effort("low"), high: effort("high"), max: effort("max") });
  });
  it("offers on and off where there are no levels, as with Gemma 4", async () => {
    serve(does({ toggleable: true }, (told = "none") => told));
    expect((await probe(service("nano-gpt"), "a/one")).sends).toEqual({ off: effort("none"), default: effort("medium") });
  });
  it("offers no level that is another one in truth, as Ergo's max", async () => {
    serve(does({ supported_efforts: ["low", "medium", "high", "xhigh", "max"], toggleable: false }, (told = "high") => (told === "none" ? error(400, "Invalid value") : told === "max" ? "xhigh" : told)));
    expect(Object.keys((await probe(service("nano-gpt"), "a/one")).sends)).toEqual(["default", "low", "medium", "high", "xhigh"]);
  });
  it("believes the levels of a model that keeps its thoughts to itself", async () => {
    serve(does({ supported_efforts: ["low", "high"], toggleable: false }, (told = "low") => (told === "low" ? "low, silently" : "none")));
    expect(await probe(service("nano-gpt"), "a/one")).toMatchObject({ sends: { default: {}, low: effort("low"), high: effort("high") }, trace: "none" });
  });
});

describe("TensorX", () => {
  const info = (more: object) => ({ data: [{ model_name: "a/one", model_info: { mode: "chat", max_input_tokens: 5000, supports_reasoning: true, supports_function_calling: false, supports_vision: false, ...more } }, { model_name: "a/vectors", model_info: { mode: "embedding" } }] });
  /** Off until it is told to think; then as long as `long` says. */
  const thinker = (long: (effort: string) => number) => ({
    "/v1/model/info": () => info({}),
    "/v1/chat/completions": ({ reasoning_effort: effort }: any) => events(say({ ...(effort && effort !== "none" && { reasoning_content: "x".repeat(long(effort)), reasoning: "x".repeat(long(effort)) }), content: "It is 42." }, "stop")),
  });
  it("offers each chat model once", async () => {
    serve({ "/v1/models": () => ({ data: [{ id: "a/one" }, { id: "A/One" }, { id: "a/vectors" }, { id: "a/new" }] }), "/v1/model/info": () => info({}) });
    expect(await offers(service("tensorx"))).toEqual([{ id: "a/one", elsewhere: false, context: 5000, pictures: false }, { id: "a/new", elsewhere: false }]);
  });
  it("finds a model that thinks only when it is told to", async () => {
    serve(thinker((effort) => (effort === "low" ? 10 : 100)));
    expect((await probe(service("tensorx"), "a/one")).sends).toEqual({ off: { reasoning_effort: "none" }, default: { reasoning_effort: "medium" }, low: { reasoning_effort: "low" }, high: { reasoning_effort: "high" } });
  });
  it("offers no efforts that change nothing", async () => {
    let n = 0;
    serve(thinker(() => 100 + 7 * (n++ % 5)));
    expect((await probe(service("tensorx"), "a/one")).sends).toEqual({ off: { reasoning_effort: "none" }, default: { reasoning_effort: "medium" } });
  });
});

it("asks Ollama Cloud in Ollama's language, and never for a prompt to compare", async () => {
  const asked = serve({
    "/api/tags": () => ({ models: [{ name: "a", remote_host: "x", capabilities: ["completion", "vision"] }, { name: "looks", capabilities: ["vision"] }] }),
    "/api/show": () => ({ capabilities: ["completion", "thinking"], thinking: { values: [false, true, "low", "max"], default: true }, model_info: { "a.context_length": 9000 } }),
    "/api/chat": ({ think }) => lines({ message: { ...(think !== false && { thinking: "Hm" }), content: "It is 42." } }, { done: true }),
  });
  expect(await offers(service("ollamacloud"))).toEqual([{ id: "a", elsewhere: false, pictures: true }]);
  expect(await probe(service("ollamacloud"), "a")).toMatchObject({ sends: { off: { think: false }, default: { think: true }, low: { think: "low" }, max: { think: "max" } }, context: { room: null } });
  expect(asked.some((a) => a.body._debug_render_only || a.path === "/api/ps")).toBe(false);
});
