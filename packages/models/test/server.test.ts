// SPDX-License-Identifier: AGPL-3.0-or-later
import { afterEach, describe, expect, it, vi } from "vitest";
import { about, addressSpace, offers, recognise, ServerError, tidyAddress } from "../src/index.ts";
import { at, error, serve } from "./fake.ts";

afterEach(() => vi.unstubAllGlobals());

describe("a typed address", () => {
  it.each([
    ["localhost:11434", "http://localhost:11434"],
    ["192.168.1.20:8080/", "http://192.168.1.20:8080"],
    ["box.local", "http://box.local"],
    ["models.example.org", "https://models.example.org"],
    [" https://models.example.org/v1/ ", "https://models.example.org"],
    ["http://box:8000/v1/chat/completions", "http://box:8000"],
    ["https://example.org/api/v1", "https://example.org/api"],
    ["http://localhost:11434/api/chat", "http://localhost:11434"],
  ])("%s", (typed, whole) => expect(tidyAddress(typed)).toBe(whole));
  it.each(["", "two words", "ftp://box", "https://me:secret@example.org", "javascript:alert(1)"])("refuses %j", (typed) => expect(tidyAddress(typed)).toBeUndefined());
  it("is known to be at home", () => {
    expect(addressSpace("http://localhost:1")).toBe("loopback");
    expect(addressSpace("http://10.0.0.4")).toBe("local");
    expect(addressSpace("http://[fd12::1]:80")).toBe("local");
    expect(addressSpace("https://example.org")).toBeUndefined();
  });
});

describe("what runs there", () => {
  it.each(["llamacpp", "vllm"] as const)("is %s by its signature", async (kind) => {
    serve({ "/v1/models": () => ({ data: [{ id: "a", owned_by: kind }] }) });
    expect((await recognise(at("openai"))).kind).toBe(kind);
  });
  it("is Ollama by its version, also behind a relay", async () => {
    serve({ "/v1/models": () => ({ data: [{ id: "a", owned_by: "relay" }] }), "/api/version": () => ({ version: "0.40.0" }) });
    expect((await recognise(at("openai"))).kind).toBe("ollama");
  });
  it("is anything else that has the list", async () => {
    serve({ "/v1/models": () => ({ data: [{ id: "a" }] }) }, () => new Response("<html>", { headers: { "content-type": "text/html" } }));
    expect((await recognise(at("openai"))).kind).toBe("openai");
  });
  it("is a stranger where web pages answer everything", async () => {
    serve({}, () => new Response("<html>"));
    await expect(recognise(at("openai"))).rejects.toMatchObject({ trouble: "stranger" });
  });
  it("says that a key is missing", async () => {
    serve({ "/v1/models": () => error(401, "no key") });
    await expect(recognise(at("openai"))).rejects.toMatchObject({ trouble: "key", detail: "no key" });
  });
  it("sends the key it has", async () => {
    const asked = serve({ "/v1/models": () => ({ data: [] }) });
    await recognise(at("openai", "abc"));
    expect(asked[0]!.headers.Authorization).toBe("Bearer abc");
  });
  it("says that nothing answers", async () => {
    vi.stubGlobal("fetch", () => Promise.reject(new TypeError("Failed to fetch")));
    await expect(recognise(at("openai"))).rejects.toBeInstanceOf(ServerError);
  });
  it("is asked only by whoever is to make the calls", async () => {
    vi.stubGlobal("fetch", () => expect.fail("the browser's own was used"));
    const asked: string[] = [];
    const other = (async (to: string) => (asked.push(to), Response.json({ data: [{ id: "a", owned_by: "vllm" }] }))) as typeof fetch;
    const server = await recognise({ address: "https://models.test", key: "", fetch: other });
    expect(await offers(server)).toEqual([{ id: "a", elsewhere: false }]);
    expect(asked).toEqual(["https://models.test/v1/models", "https://models.test/v1/models"]);
  });
  it("passes on why a call couldn't be made", async () => {
    const other = () => Promise.reject(new ServerError("away"));
    await expect(recognise({ address: "https://models.test", key: "", fetch: other })).rejects.toMatchObject({ trouble: "away" });
  });
});

it("offers only what can chat, and marks what runs elsewhere", async () => {
  serve({
    "/api/tags": () => ({ models: [{ name: "a" }, { name: "vectors" }, { name: "big", remote_host: "https://cloud.test" }] }),
    "/api/show": ({ model }) => ({ capabilities: model === "vectors" ? ["embedding"] : ["completion"] }),
    "/api/version": () => ({ version: "1" }),
  });
  expect(await offers(at("ollama"))).toEqual([{ id: "a", elsewhere: false }, { id: "big", elsewhere: true }]);
});

it("reads what each kind says about a model", async () => {
  serve({
    "/api/show": () => ({ capabilities: ["completion", "tools"], thinking: { values: [false, "low", "high"], default: "high" }, model_info: { "x.context_length": 1000 }, serving_context_length: 500, modified_at: "today" }),
    "/api/version": () => ({ version: "1" }),
    "/props": () => ({ default_generation_settings: { n_ctx: 4096 }, modalities: { vision: true }, build_info: "b1", chat_template: "abc" }),
    "/v1/models": () => ({ data: [{ id: "m", max_model_len: 8192, root: "org/m" }] }),
    "/version": () => ({ version: "0.35" }),
  });
  expect(await about(at("ollama"), "m")).toEqual({ chats: true, thinks: true, thinking: { levels: ["low", "high"], off: true, usual: "high" }, tools: true, pictures: false, context: { model: 1000, served: 500 }, mark: "today 1" });
  expect(await about(at("llamacpp"), "m")).toMatchObject({ pictures: true, context: { model: null, served: 4096 }, mark: "b1 3" });
  expect(await about(at("vllm"), "m")).toMatchObject({ context: { served: 8192 }, mark: "org/m 0.35" });
});
