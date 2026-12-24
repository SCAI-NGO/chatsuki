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
