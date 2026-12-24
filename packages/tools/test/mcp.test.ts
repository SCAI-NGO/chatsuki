// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { headersOf, inHeader, mcpAddress, McpClient, Moved, resultText, SignInNeeded, toolName } from "../src/index.ts";

interface Asked {
  method: string;
  params: Record<string, any>;
  headers: Headers;
}
type Answer = (asked: Asked) => Response | Promise<Response>;
const tool = { name: "find", description: "Finds", inputSchema: { type: "object", properties: { words: { type: "string" } } }, annotations: { readOnlyHint: true, title: "Find it" } };
const server = (answer: Answer, key = "") => {
  const asked: Asked[] = [];
  const ids: number[] = [];
  const fetch = (async (_: string, init: RequestInit) => {
    const { id, method, params } = JSON.parse(init.body as string);
    const one = { method, params, headers: new Headers(init.headers) };
    asked.push(one);
    ids.push(id);
    const response = await answer(one);
    const type = response.headers.get("content-type") ?? "";
    if (!type || type === "text/html" || id === undefined) return response;
    // The id of the question goes into the answer.
    return new Response((await response.text()).replaceAll('"ID"', String(id)), { status: response.status, headers: response.headers });
  }) as unknown as typeof globalThis.fetch;
  return { asked, client: new McpClient(() => ({ address: "https://mcp.example/mcp", key, fetch })) };
};
const say = (result: unknown, headers = {}) => Response.json({ jsonrpc: "2.0", id: "ID", result }, { headers });
const refuse = (code: number, status = 400) => Response.json({ jsonrpc: "2.0", id: "ID", error: { code, message: "No" } }, { status });

const modern: Answer = ({ method, params }) => {
  if (method === "tools/list") return params.cursor ? say({ tools: [{ ...tool, name: "more" }] }) : say({ tools: [tool], nextCursor: "2", ttlMs: 0 });
  if (method === "server/discover") return say({ instructions: "Search first.", _meta: { "io.modelcontextprotocol/serverInfo": { name: "Harbour" } } });
  return say({ resultType: "complete", content: [{ type: "text", text: `Found ${params.arguments.words}` }] });
};
/** One of the versions with sessions; it forgets them when told so. */
const old = () => {
  let session = 1;
  const answer: Answer = ({ method, params, headers }) => {
    if (method === "initialize") return say({ protocolVersion: "2025-06-18", serverInfo: { name: "Old", title: "Old harbour" }, instructions: "Hello" }, { "mcp-session-id": `s${session}` });
    if (!headers.get("mcp-session-id")) return new Response("Bad Request: no session", { status: 400 });
    if (headers.get("mcp-session-id") !== `s${session}`) return new Response("", { status: 404 });
    if (method === "notifications/initialized") return new Response(null, { status: 202 });
    if (method === "tools/list") return say({ tools: [tool] });
    const event = JSON.stringify({ jsonrpc: "2.0", id: "ID", result: { content: [{ type: "text", text: params.arguments.words }] } });
    return new Response(`: hello\r\n\r\nevent: message\r\ndata: {"jsonrpc":"2.0","method":"notifications/progress"}\r\n\r\ndata: ${event}\r\n\r\n`, { headers: { "content-type": "text/event-stream" } });
  };
  return { answer, forget: () => session++ };
};

describe("a server of today", () => {
  it("is asked without a greeting, and says what it is and offers", async () => {
    const { asked, client } = server(modern, "k");
    expect(await client.about()).toEqual({
      name: "Harbour",
      instructions: "Search first.",
      tools: ["find", "more"].map((name) => ({ name, title: "Find it", description: "Finds", input: tool.inputSchema, reads: true })),
    });
    expect(asked[0]!.headers.get("authorization")).toBe("Bearer k");
    expect(asked[0]!.headers.get("mcp-protocol-version")).toBe("2026-07-28");
    expect(asked[0]!.params._meta["io.modelcontextprotocol/protocolVersion"]).toBe("2026-07-28");
    expect(await client.use({ name: "find", input: {} }, { words: "a" })).toEqual({ text: "Found a", ok: true });
    expect(asked.at(-1)!.headers.get("mcp-name")).toBe("find");
    expect(asked.map((a) => a.method)).toEqual(["tools/list", "tools/list", "server/discover", "tools/call"]);
  });
  it("gets the inputs it wants in headers", async () => {
    const { asked, client } = server(modern);
    await client.use({ name: "find", input: { type: "object", properties: { words: { type: "string", "x-mcp-header": "Words" } } } }, { words: "Größe" });
    expect(asked.at(-1)!.headers.get("mcp-param-words")).toBe("=?base64?R3LDtsOfZQ==?=");
  });
});

describe("an older server", () => {
  it("is greeted, and its stream is read", async () => {
    const { asked, client } = server(old().answer);
    expect(await client.about()).toMatchObject({ name: "Old harbour", instructions: "Hello", tools: [{ name: "find" }] });
    expect(await client.use({ name: "find", input: {} }, { words: "b" })).toEqual({ text: "b", ok: true });
    expect(asked.at(-1)!.headers.get("mcp-protocol-version")).toBe("2025-06-18");
    expect(asked.map((a) => a.method)).toEqual(["tools/list", "initialize", "notifications/initialized", "tools/list", "tools/call"]);
  });
  it("is greeted again when it has forgotten us", async () => {
    const { answer, forget } = old();
    const { client } = server(answer);
    await client.about();
    forget();
    expect(await client.use({ name: "find", input: {} }, { words: "c" })).toEqual({ text: "c", ok: true });
  });
  it("is found also where the browser lets the new headers not through", async () => {
    const { answer } = old();
    const { client } = server((a) => {
      if (a.headers.has("mcp-method")) throw new TypeError("Failed to fetch");
      return answer(a);
    });
    expect((await client.about()).tools).toHaveLength(1);
  });
});

describe("what goes wrong", () => {
  it("is said by its kind", async () => {
    await expect(server(() => new Response("", { status: 401, headers: { "www-authenticate": 'Bearer resource_metadata="https://a"' } })).client.about()).rejects.toSatisfy((e: SignInNeeded) => e instanceof SignInNeeded && e.challenge.includes("https://a"));
    await expect(server(() => new Response(null, { status: 307, headers: { location: "https://elsewhere.example" } })).client.about()).rejects.toBeInstanceOf(Moved);
    await expect(server(() => { throw new TypeError("no"); }).client.about()).rejects.toMatchObject({ trouble: "unreachable" });
    await expect(server(() => new Response("<html>", { headers: { "content-type": "text/html" } })).client.about()).rejects.toMatchObject({ trouble: "stranger" });
    await expect(server(() => refuse(-32601, 404)).client.about()).rejects.toMatchObject({ trouble: "refused", detail: "No" });
  });
  it("in a tool is no error of ours", async () => {
    const answering = (result: unknown) => server((a) => (a.method === "tools/call" ? say(result) : modern(a))).client.use({ name: "find", input: {} }, {});
    expect(await answering({ isError: true, content: [{ type: "text", text: "Not found" }] })).toEqual({ text: "Not found", ok: false });
    expect(await answering({ resultType: "input_required", inputRequests: {} })).toMatchObject({ ok: false });
  });
  it("stops with the answer", async () => {
    const stop = new AbortController();
    const { client } = server((a) => {
      if (a.method !== "tools/call") return modern(a);
      stop.abort();
      throw new DOMException("Aborted", "AbortError");
    });
    await expect(client.use({ name: "find", input: {} }, {}, stop.signal)).rejects.toMatchObject({ name: "AbortError" });
  });
});

it("writes a result as text", () => {
  expect(resultText({ content: [{ type: "text", text: "a" }, { type: "image", data: "…" }, { type: "resource_link", name: "b", uri: "file:///b" }, { type: "resource", resource: { uri: "c", text: "in c" } }] })).toBe("a\n[A picture that can't be shown here]\nb: file:///b\nin c");
  expect(resultText({ content: [], structuredContent: { a: 1 } })).toBe('{"a":1}');
});
it("refuses a tool whose headers break the rules", () => {
  const at = (schema: unknown) => headersOf({ type: "object", properties: { a: schema } });
  expect(at({ type: "object", properties: { b: { type: "integer", "x-mcp-header": "B" } } })).toEqual([{ header: "B", path: ["a", "b"] }]);
  expect(at({ type: "number", "x-mcp-header": "B" })).toBeUndefined();
  expect(at({ type: "array", items: { type: "string", "x-mcp-header": "B" } })).toBeUndefined();
  expect(at({ type: "string", "x-mcp-header": "B\r\nEvil" })).toBeUndefined();
  expect(at({ type: "object", properties: { default: { type: "string" } } })).toEqual([]);
});
it("writes headers so that they arrive", () => {
  expect([inHeader("a b"), inHeader(" a"), inHeader("=?base64?YQ==?=")]).toEqual(["a b", "=?base64?IGE=?=", "=?base64?PT9iYXNlNjQ/WVE9PT89?="]);
});
it("takes an address as people write it", () => {
  expect([mcpAddress("mcp.example/mcp?key=1#x"), mcpAddress("localhost:8000/mcp"), mcpAddress("https://a.example/v1/mcp")]).toEqual(["https://mcp.example/mcp?key=1", "http://localhost:8000/mcp", "https://a.example/v1/mcp"]);
  expect(["", "ftp://a", "a b", "https://me:pw@a.example"].map(mcpAddress)).toEqual([undefined, undefined, undefined, undefined]);
});
it("gives tools names that models may call", () => {
  expect(toolName("Kumbu² Notes", "sh", new Set())).toBe("kumbu2_notes_sh");
  expect(toolName("日本", "find.it", new Set(["server_find_it"]))).toBe("server_find_it_2");
  expect(toolName("a", "b".repeat(90), new Set())).toHaveLength(64);
});
