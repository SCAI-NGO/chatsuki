// SPDX-License-Identifier: AGPL-3.0-or-later
// A client for MCP servers over Streamable HTTP, as far as their tools go. It speaks the version of July 2026, which
// knows no sessions, and falls back to the older ones that begin with "initialize".
import { addressSpace, ServerError } from "@chatsuki/models";

export const newest = "2026-07-28";
/** The one asked for where a server wants to be greeted first; it may answer with an older one. */
const greeted = "2025-11-25";
const app = { name: "chatsuki", title: "Chatsuki", version: "0.1.0" };

export interface McpAccess {
  /** Whole, with its path and query. */
  address: string;
  /** Sent as a bearer token; empty: none. */
  key: string;
  /** Makes the calls; see `Server` in @chatsuki/models. */
  fetch: typeof fetch;
}

/** A tool as its server describes it. */
export interface McpTool {
  name: string;
  /** For people. */
  title: string;
  description: string;
  /** JSON Schema. */
  input: Record<string, unknown>;
  /** The server says that it only looks and changes nothing. It is a claim. */
  reads: boolean;
}
export interface McpAbout {
  /** What the server calls itself; may be empty. */
  name: string;
  /** What it tells models about itself; may be empty. */
  instructions: string;
  tools: McpTool[];
}

/** The server wants somebody to sign in, or another key. `challenge` is its WWW-Authenticate header. */
export class SignInNeeded extends ServerError {
  override name = "SignInNeeded";
  readonly challenge: string;
  constructor(status: number, challenge: string) {
    super("key", status);
    this.challenge = challenge;
  }
}
/** The server points to another address. That is never followed: the user named this one. */
export class Moved extends ServerError {
  override name = "Moved";
  constructor() {
    super("refused");
  }
}

interface Reply {
  id?: unknown;
  result?: Record<string, unknown>;
  error?: { code?: unknown; message?: unknown };
}
/** An answer that is an error in the protocol's own words. */
class Refusal extends ServerError {
  readonly code: number;
  constructor(status: number, error: NonNullable<Reply["error"]>) {
    super("refused", status, typeof error.message === "string" ? error.message.slice(0, 500) : "");
    this.code = typeof error.code === "number" ? error.code : 0;
  }
}

const record = (v: unknown): Record<string, unknown> => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const text = (v: unknown): string => (typeof v === "string" ? v : "");
const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((x) => typeof x === "object" && x !== null) : []);

/** The answer to a question, from JSON or from a stream of events that may hold other things before it. */
async function replyTo(id: number, response: Response): Promise<Reply> {
  const kind = (response.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
  if (kind !== "text/event-stream") {
    const said: unknown = await response.json();
    // Old servers may answer with a list.
    return (Array.isArray(said) ? said.find((r: Reply) => r?.id === id) : said) as Reply;
  }
  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
  try {
    let waiting = "";
    let data: string[] = [];
    for (;;) {
      const { value, done } = await reader.read();
      const lines = (waiting + (done ? "\n\n" : value)).split(/\r\n|\r(?!$)|\n/);
      waiting = lines.pop()!;
      for (const line of lines) {
        if (line.startsWith("data:")) data.push(line.slice(line[5] === " " ? 6 : 5));
        else if (line === "" && data.length > 0) {
          const event = data.join("\n");
          data = [];
          try {
            const said = JSON.parse(event) as Reply;
            if (said?.id === id) return said;
          } catch {
            // Not ours to read.
          }
        }
      }
      if (done) throw new ServerError("stranger", response.status);
    }
  } finally {
    void reader.cancel().catch(() => {});
  }
}

/** A header's value; what a header can't hold is written in Base64, as the protocol says. */
export const inHeader = (value: string): string => (/^[\x21-\x7e]([\x20-\x7e]*[\x21-\x7e])?$/.test(value) && !/^=\?base64\?.*\?=$/.test(value) ? value : `=?base64?${btoa(String.fromCharCode(...new TextEncoder().encode(value)))}?=`);

/** Which of a tool's inputs are to be repeated in a header, by path. Undefined: the tool breaks the rules for that and isn't used. */
export function headersOf(input: Record<string, unknown>): { header: string; path: string[] }[] | undefined {
  const found: { header: string; path: string[] }[] = [];
  let fine = true;
  const walk = (schema: Record<string, unknown>, path: string[], reachable: boolean) => {
    if ("x-mcp-header" in schema) {
      const header = schema["x-mcp-header"];
      const taken = found.some((f) => f.header.toLowerCase() === String(header).toLowerCase());
      if (!reachable || path.length === 0 || typeof header !== "string" || !/^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/.test(header) || taken || !["string", "integer", "boolean"].includes(schema.type as string)) fine = false;
      else found.push({ header, path });
    }
    for (const [key, value] of Object.entries(schema)) {
      if (key === "properties") for (const [name, inner] of Object.entries(record(value))) walk(record(inner), [...path, name], reachable);
      else for (const inner of Array.isArray(value) ? value : [value]) if (typeof inner === "object" && inner !== null && key !== "default" && key !== "enum" && key !== "const" && key !== "examples") walk(record(inner), path, false);
    }
  };
  walk(input, [], true);
  return fine ? found : undefined;
}

/** What a tool gave, as a model can read it. */
export function resultText(result: Record<string, unknown>): string {
  const parts = list(result.content).map((c) => {
    if (c.type === "text") return text(c.text);
    if (c.type === "resource_link") return `${text(c.title) || text(c.name)}: ${text(c.uri)}`;
    if (c.type === "resource") return text(record(c.resource).text) || `[A file: ${text(record(c.resource).uri)}]`;
    return `[${c.type === "image" ? "A picture" : c.type === "audio" ? "A recording" : "Something"} that can't be shown here]`;
  });
  const said = parts.filter(Boolean).join("\n");
  return said || (result.structuredContent === undefined ? "" : JSON.stringify(result.structuredContent));
}

const quick = 20_000;
/** Some tools take their time. */
const patient = 120_000;
/** A server that never stops listing is no reason to never stop asking. */
const mostPages = 20;

/** One server, for one visit. It remembers how the server wants to be spoken to. */
export class McpClient {
  readonly #access: () => McpAccess | Promise<McpAccess>;
  #way: { modern: true } | { modern: false; version: string; session: string | null; about: Record<string, unknown> } | undefined;
  #count = 0;

  /** `access` is asked for with each call, since a key may change between two. */
  constructor(access: () => McpAccess | Promise<McpAccess>) {
    this.#access = access;
  }

  async #post(body: object, headers: Record<string, string>, signal: AbortSignal | undefined, ms: number): Promise<{ response: Response; signal: AbortSignal; late: AbortSignal }> {
    const late = AbortSignal.timeout(ms);
    const both = signal ? AbortSignal.any([signal, late]) : late;
    const { address, key, fetch } = await this.#access();
    const space = address.startsWith("http:") ? addressSpace(address) : undefined;
    let response: Response;
    try {
      response = await fetch(address, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", ...(key && { Authorization: `Bearer ${key}` }), ...headers },
        body: JSON.stringify(body),
        signal: both,
        credentials: "omit",
        // Not "error", which looks like a server that is off.
        redirect: "manual",
        referrerPolicy: "no-referrer",
        cache: "no-store",
        ...(space && { targetAddressSpace: space }),
      } as RequestInit);
    } catch (e) {
      if (signal?.aborted || e instanceof ServerError) throw e;
      throw new ServerError("unreachable");
    }
    if (response.type === "opaqueredirect" || (response.status >= 300 && response.status < 400)) throw new Moved();
    return { response, signal: both, late };
  }

  /** Asks, and gives the result. */
  async #ask(method: string, params: Record<string, unknown>, headers: Record<string, string>, signal: AbortSignal | undefined, ms: number): Promise<{ result: Record<string, unknown>; response: Response }> {
    const id = ++this.#count;
    const { response, late } = await this.#post({ jsonrpc: "2.0", id, method, params }, headers, signal, ms);
    const { status } = response;
    const challenge = response.headers.get("www-authenticate") ?? "";
    if (status === 401 || (status === 403 && /insufficient_scope/.test(challenge))) {
      void response.body?.cancel().catch(() => {});
      throw new SignInNeeded(status, challenge);
    }
    let reply: Reply;
    try {
      reply = await replyTo(id, response);
    } catch (e) {
      if (signal?.aborted) throw signal.reason;
      if (late.aborted) throw new ServerError("unreachable");
      if (!response.ok) throw new ServerError(status === 403 ? "key" : status === 429 || status === 503 ? "busy" : "refused", status);
      throw e instanceof ServerError ? e : new ServerError("stranger", status);
    }
    if (reply?.error) throw new Refusal(status, reply.error);
    if (!response.ok) throw new ServerError(status === 403 ? "key" : status === 429 || status === 503 ? "busy" : "refused", status);
    if (typeof reply?.result !== "object" || reply.result === null) throw new ServerError("stranger", status);
    return { result: reply.result, response };
  }

  #modern(method: string, params: Record<string, unknown>, headers: Record<string, string>, signal: AbortSignal | undefined, ms: number) {
    const name = text(params.name);
    return this.#ask(
      method,
      { ...params, _meta: { "io.modelcontextprotocol/protocolVersion": newest, "io.modelcontextprotocol/clientInfo": app, "io.modelcontextprotocol/clientCapabilities": {} } },
      { "MCP-Protocol-Version": newest, "Mcp-Method": method, ...(name && { "Mcp-Name": inHeader(name) }), ...headers },
      signal,
      ms,
    );
  }

  async #greet(signal?: AbortSignal): Promise<void> {
    const { result, response } = await this.#ask("initialize", { protocolVersion: greeted, capabilities: {}, clientInfo: app }, {}, signal, quick);
    const way = { modern: false as const, version: text(result.protocolVersion) || greeted, session: response.headers.get("mcp-session-id"), about: result };
    const { response: heard } = await this.#post({ jsonrpc: "2.0", method: "notifications/initialized" }, this.#old(way), signal, quick);
    void heard.body?.cancel().catch(() => {});
    this.#way = way;
  }
  #old = ({ version, session }: { version: string; session: string | null }): Record<string, string> => ({ "MCP-Protocol-Version": version, ...(session && { "Mcp-Session-Id": session }) });

  async #call(method: string, params: Record<string, unknown>, { headers = {}, signal, ms = quick }: { headers?: Record<string, string>; signal?: AbortSignal; ms?: number } = {}): Promise<Record<string, unknown>> {
    if (!this.#way) {
      if (method !== "tools/list") {
        // Which of the two it is comes out with a question that changes nothing.
        await this.#call("tools/list", {}, { signal });
        return this.#call(method, params, { headers, signal, ms });
      }
      try {
        const { result } = await this.#modern(method, params, headers, signal, ms);
        this.#way = { modern: true };
        return result;
      } catch (e) {
        // An old server refuses in many ways, and one that a page asks itself may not even let the new headers in.
        if (signal?.aborted || e instanceof SignInNeeded || e instanceof Moved || (e instanceof ServerError && ["away", "forbidden", "plain", "busy"].includes(e.trouble))) throw e;
        await this.#greet(signal);
      }
    }
    const way = this.#way!;
    if (way.modern) return (await this.#modern(method, params, headers, signal, ms)).result;
    try {
      return (await this.#ask(method, params, this.#old(way), signal, ms)).result;
    } catch (e) {
      // It has forgotten us; asked anew once.
      if (!(e instanceof ServerError && e.status === 404 && way.session)) throw e;
      await this.#greet(signal);
      return (await this.#ask(method, params, this.#old(this.#way as typeof way), signal, ms)).result;
    }
  }

  /** What the server is and what it offers. */
  async about(signal?: AbortSignal): Promise<McpAbout> {
    this.#way = undefined;
    const tools: McpTool[] = [];
    let cursor = "";
    for (let page = 0; page < mostPages; page++) {
      const result = await this.#call("tools/list", cursor ? { cursor } : {}, { signal });
      if (!Array.isArray(result.tools)) throw new ServerError("stranger");
      for (const t of list(result.tools)) {
        const input = record(t.inputSchema);
        const name = text(t.name);
        const hints = record(t.annotations);
        if (name && headersOf(input) && !tools.some((k) => k.name === name)) tools.push({ name, title: text(t.title) || text(hints.title) || name, description: text(t.description), input: { type: "object", ...input }, reads: hints.readOnlyHint === true });
      }
      cursor = text(result.nextCursor);
      if (!cursor) break;
    }
    const way = this.#way as unknown as { modern: boolean; about?: Record<string, unknown> };
    const said = way.modern ? await this.#call("server/discover", {}, { signal }).catch(() => ({})) : way.about!;
    const meta = record(record(said)._meta);
    const info = record(record(said).serverInfo ?? meta["io.modelcontextprotocol/serverInfo"]);
    return { name: text(info.title) || text(info.name), instructions: text(record(said).instructions), tools };
  }

  /** Uses a tool. `ok` false: the server says that it didn't work. */
  async use(tool: Pick<McpTool, "name" | "input">, input: Record<string, unknown>, signal?: AbortSignal): Promise<{ text: string; ok: boolean }> {
    const headers: Record<string, string> = {};
    for (const { header, path } of headersOf(tool.input) ?? []) {
      const value = path.reduce<unknown>((at, key) => record(at)[key], input);
      if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") headers[`Mcp-Param-${header}`] = inHeader(String(value));
    }
    const result = await this.#call("tools/call", { name: tool.name, arguments: input }, { headers, signal, ms: patient });
    if (result.resultType === "input_required") return { text: "The server wants to ask the user something before it goes on. Chatsuki can't pass that on yet.", ok: false };
    return { text: resultText(result), ok: result.isError !== true };
  }
}

/** The address of an MCP server as it was typed, made whole. Undefined: it is none. */
export function mcpAddress(typed: string): string | undefined {
  const said = typed.trim();
  if (!said || /\s/.test(said) || (/^[a-z][a-z0-9+.-]*:\/\//i.test(said) && !/^https?:\/\//i.test(said))) return undefined;
  try {
    let url = new URL(/^https?:\/\//i.test(said) ? said : `https://${said}`);
    if (!/^https?:\/\//i.test(said) && addressSpace(url.href)) url = new URL(`http://${said}`);
    if (url.username || url.password) return undefined;
    url.hash = "";
    return url.href;
  } catch {
    return undefined;
  }
}

/** A name a model may call, of what stands before it and the tool's own: letters, digits, "_" and "-", 64 at most, none twice. */
export function toolName(server: string, tool: string, taken: ReadonlySet<string>): string {
  const tidy = (s: string) => s.normalize("NFKD").replace(/[^a-zA-Z0-9_-]+/g, "_").replace(/^_+|_+$/g, "");
  const bare = `${tidy(server).toLowerCase().slice(0, 20) || "server"}_${tidy(tool)}`.slice(0, 64);
  for (let n = 1; ; n++) {
    const name = n === 1 ? bare : `${bare.slice(0, 60)}_${n}`;
    if (!taken.has(name)) return name;
  }
}
