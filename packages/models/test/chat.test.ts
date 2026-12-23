// SPDX-License-Identifier: AGPL-3.0-or-later
import { afterEach, describe, expect, it, vi } from "vitest";
import { answer, chat, type Part, type Turn } from "../src/index.ts";
import { at, error, events, lines, pieces, serve } from "./fake.ts";

afterEach(() => vi.unstubAllGlobals());
const turns: Turn[] = [{ role: "user", text: "Hi" }];
const say = (content: string, finish_reason: string | null = null) => ({ choices: [{ delta: { content }, finish_reason }] });

describe("Ollama", () => {
  const talk = (...all: unknown[]) => serve({ "/api/chat": () => lines(...all) });
  it("gives thinking, words, calls and numbers", async () => {
    const asked = talk(
      { message: { thinking: "Hm" } },
      { message: { content: "\n\nHel" } },
      { message: { content: "lo" } },
      { message: { tool_calls: [{ function: { name: "read", arguments: { path: "a" } } }] } },
      { message: { content: "" }, done: true, done_reason: "stop", prompt_eval_count: 7, eval_count: 3 },
    );
    expect(await answer(at("ollama"), "m", { turns, send: { think: "low" }, temperature: 0.5, room: 16384, most: 10 })).toEqual({
      thinking: "Hm", text: "Hello", calls: [{ id: "call_1", name: "read", input: { path: "a" } }], usage: { input: 7, output: 3 }, end: "done",
    });
    expect(asked[0]!.body).toEqual({ model: "m", messages: [{ role: "user", content: "Hi" }], stream: true, think: "low", options: { temperature: 0.5, num_ctx: 16384, num_predict: 10 } });
  });
  it("tells an answer that was cut off from one that ended", async () => {
    talk({ message: { content: "a" } }, { done: true, done_reason: "length" });
    expect((await answer(at("ollama"), "m", { turns })).end).toBe("length");
    talk({ message: { content: "a" } });
    await expect(answer(at("ollama"), "m", { turns })).rejects.toMatchObject({ trouble: "unreachable" });
  });
  it("passes on an error in the middle", async () => {
    talk({ message: { content: "a" } }, { error: "out of memory" });
    await expect(answer(at("ollama"), "m", { turns })).rejects.toMatchObject({ trouble: "refused", detail: "out of memory" });
  });
  it("reads letters and lines that arrive in halves", async () => {
    const whole = new TextEncoder().encode(`${JSON.stringify({ message: { content: "Grüße 🌙" } })}\n{"done":true}`);
    serve({ "/api/chat": () => new Response(new ReadableStream({ start: (c) => (whole.forEach((b) => c.enqueue(Uint8Array.of(b))), c.close()) })) });
    expect((await answer(at("ollama"), "m", { turns })).text).toBe("Grüße 🌙");
  });
});

describe("the others", () => {
  it("put calls together from their pieces", async () => {
    serve({
      "/v1/chat/completions": () =>
        events(
          { choices: [{ delta: { reasoning_content: "Hm" } }] },
          { choices: [{ delta: { tool_calls: [{ index: 0, id: "x", function: { name: "read", arguments: "" } }] } }] },
          { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: '{"path":' } }] } }] },
          { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: '"a"}' } }] }, finish_reason: "tool_calls" }] },
          { choices: [], usage: { prompt_tokens: 5, completion_tokens: 2 } },
        ),
    });
    expect(await answer(at("vllm"), "m", { turns })).toEqual({ thinking: "Hm", text: "", calls: [{ id: "x", name: "read", input: { path: "a" } }], usage: { input: 5, output: 2 }, end: "done" });
  });
  it("get a chat with tools and pictures in their own words", async () => {
    const asked = serve({ "/v1/chat/completions": () => events(say("ok", "stop")) });
    const call = { id: "x", name: "read", input: { path: "a" } };
    await answer(at("openai", "k"), "m", {
      turns: [{ role: "user", text: "See", pictures: [{ type: "image/png", data: "AA" }] }, { role: "assistant", text: "", calls: [call] }, { role: "tool", text: "found", call }],
      tools: [{ name: "read", description: "Reads", input: { type: "object" } }],
      send: { reasoning_effort: "low" },
    });
    expect(asked[0]!.body).toMatchObject({
      reasoning_effort: "low",
      tools: [{ type: "function", function: { name: "read" } }],
      messages: [
        { content: [{ type: "text", text: "See" }, { type: "image_url", image_url: { url: "data:image/png;base64,AA" } }] },
        { tool_calls: [{ id: "x", type: "function", function: { name: "read", arguments: '{"path":"a"}' } }] },
        { role: "tool", tool_call_id: "x", content: "found" },
      ],
    });
  });
  it.each([
    ["between tags", "tags", ["<th", "ink>One", " two</thi", "nk>\n\nThree"]],
    ["begun before the text", "open", ["One", " two</think>Three"]],
    ["begun twice", "open", ["<think>One two</think>", "Three"]],
  ] as const)("have thinking %s", async (_, trace, parts) => {
    serve({ "/v1/chat/completions": () => events(...parts.map((p) => say(p)), say("", "stop")) });
    expect(await answer(at("vllm"), "m", { turns, trace })).toMatchObject({ thinking: "One two", text: "Three" });
  });
  it("leave a tag alone that the model only writes about", async () => {
    serve({ "/v1/chat/completions": () => events(say("Use <think> and </think>."), say("", "stop")) });
    expect(await answer(at("vllm"), "m", { turns })).toMatchObject({ thinking: "", text: "Use <think> and </think>." });
  });
  it("are cut off where the end never comes", async () => {
    serve({ "/v1/chat/completions": () => pieces(`data: ${JSON.stringify(say("a"))}\n\n`) });
    await expect(answer(at("vllm"), "m", { turns })).rejects.toMatchObject({ trouble: "unreachable" });
  });
});

it("says why a server refused", async () => {
  serve({ "/api/chat": () => error(400, "model does not support thinking") });
  await expect(answer(at("ollama"), "m", { turns })).rejects.toMatchObject({ trouble: "refused", status: 400, detail: "model does not support thinking" });
});

it("stops the model when nobody listens any more", async () => {
  const stopped = vi.fn();
  serve({ "/api/chat": () => new Response(new ReadableStream({ start: (c) => c.enqueue(new TextEncoder().encode('{"message":{"content":"a"}}\n')), cancel: stopped })) });
  const heard: Part[] = [];
  for await (const part of chat(at("ollama"), "m", { turns })) {
    heard.push(part);
    break;
  }
  expect(heard).toHaveLength(1);
  expect(stopped).toHaveBeenCalled();
});

it("leaves out a field that a model refuses", async () => {
  const asked = serve({
    "/v1/chat/completions": (body) => {
      if ("max_tokens" in body) return error(400, "Unsupported parameter: 'max_tokens'. Use 'max_completion_tokens' instead.");
      if ("temperature" in body) return error(400, "'temperature' does not support 0.5 with this model.");
      return events(say("ok", "stop"));
    },
  });
  expect((await answer(at("openai"), "m", { turns, temperature: 0.5, most: 9 })).text).toBe("ok");
  expect(asked).toHaveLength(3);
  expect(asked[2]!.body.max_completion_tokens).toBe(9);
});
