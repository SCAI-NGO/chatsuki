// SPDX-License-Identifier: AGPL-3.0-or-later
import { isLevel, type Level, type Send } from "./effort.ts";
import { ask, isOllama, type Server, ServerError } from "./server.ts";

/** A tool the model wants used. */
export interface Call {
  id: string;
  name: string;
  /** What the model wrote; it may be anything. */
  input: Record<string, unknown>;
}

export type Turn =
  | { role: "system"; text: string }
  | { role: "user"; text: string; /** Base64, without a data: prefix. */ pictures?: { type: string; data: string }[] }
  | { role: "assistant"; text: string; thinking?: string; calls?: Call[]; /** What `chat` gave as "sealed" with these calls. */ sealed?: unknown[] }
  | { role: "tool"; text: string; call: Pick<Call, "id" | "name"> };

export interface Tool {
  name: string;
  description: string;
  /** JSON Schema. */
  input: Record<string, unknown>;
}

/** Where a model's thinking arrives. "tags": in the text between <think> and </think>. "open": likewise, but begun before the text. */
export type Trace = "field" | "tags" | "open" | "none";

export interface Request {
  turns: readonly Turn[];
  send?: Send;
  trace?: Trace;
  tools?: readonly Tool[];
  temperature?: number;
  /** Tokens to answer with at most. */
  most?: number;
  /** Tokens to ask Ollama to make room for; else what it gives by itself. */
  room?: number | null;
  signal?: AbortSignal;
}

export type Part =
  | { type: "thinking"; text: string }
  | { type: "text"; text: string }
  | { type: "call"; call: Call }
  /** The model's thinking as its maker signed or encrypted it. Some go on after a tool only if they get it back as it was. */
  | { type: "sealed"; sealed: unknown[] }
  /** What the service made of the effort it was asked for, where it says so. It comes first. */
  | { type: "effort"; effort: "none" | Level }
  | { type: "usage"; input: number; output: number }
  /** "length": cut off by a limit. */
  | { type: "end"; why: "done" | "length" };

const object = (v: unknown): Record<string, unknown> => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const parsed = (json: string): Record<string, unknown> => {
  try {
    return object(JSON.parse(json));
  } catch {
    return {};
  }
};

function ollamaBody(model: string, r: Request): Record<string, unknown> {
  const messages = r.turns.map((t) => {
    if (t.role === "tool") return { role: "tool", tool_name: t.call.name, tool_call_id: t.call.id, content: t.text };
    if (t.role === "assistant")
      return { role: "assistant", content: t.text, ...(t.thinking && { thinking: t.thinking }), ...(t.calls?.length && { tool_calls: t.calls.map((c) => ({ id: c.id, function: { name: c.name, arguments: c.input } })) }) };
    return { role: t.role, content: t.text, ...(t.role === "user" && t.pictures?.length && { images: t.pictures.map((p) => p.data) }) };
  });
  const options = { ...(r.temperature !== undefined && { temperature: r.temperature }), ...(r.most && { num_predict: r.most }), ...(r.room && { num_ctx: r.room }) };
  return { model, messages, stream: true, ...(Object.keys(options).length && { options }) };
}

function openAiBody(model: string, r: Request): Record<string, unknown> {
  const messages = r.turns.map((t) => {
    if (t.role === "tool") return { role: "tool", tool_call_id: t.call.id, content: t.text };
    if (t.role === "assistant")
      return { role: "assistant", content: t.text, ...(t.sealed?.length && { reasoning_details: t.sealed }), ...(t.calls?.length && { tool_calls: t.calls.map((c) => ({ id: c.id, type: "function", function: { name: c.name, arguments: JSON.stringify(c.input) } })) }) };
    if (t.role === "user" && t.pictures?.length)
      return { role: "user", content: [{ type: "text", text: t.text }, ...t.pictures.map((p) => ({ type: "image_url", image_url: { url: `data:${p.type};base64,${p.data}` } }))] };
    return { role: t.role, content: t.text };
  });
  return { model, messages, stream: true, stream_options: { include_usage: true }, ...(r.temperature !== undefined && { temperature: r.temperature }), ...(r.most && { max_tokens: r.most }) };
}

/** What only OpenRouter knows. */
const openRouterOnly = (server: Server, model: string): Record<string, unknown> => ({
  ...(server.keepsNothing && { provider: { zdr: true } }),
  // Anthropic's models read a long chat from the beginning, at full price, unless they are told to remember it.
  ...(/^~?anthropic\//.test(model) && { cache_control: { type: "ephemeral" } }),
});

/** A piece of sealed thinking comes in pieces, too. The whole has to be as it was, in its order. */
function join(sealed: Record<string, unknown>[], piece: Record<string, unknown>): void {
  const last = sealed.at(-1);
  if (!last || last.type !== piece.type || last.index !== piece.index || typeof piece.index !== "number") {
    sealed.push({ ...piece });
    return;
  }
  for (const [key, value] of Object.entries(piece)) {
    if (["text", "summary", "data"].includes(key) && typeof value === "string" && typeof last[key] === "string") last[key] += value;
    else if (value !== null && value !== undefined) last[key] = value;
  }
}

/** The lines of an answer, as they come. */
async function* linesOf(response: Response): AsyncGenerator<string> {
  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
  let rest = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      rest += value;
      const lines = rest.split("\n");
      rest = lines.pop()!;
      for (const line of lines) if (line.trim()) yield line.trim();
    }
    if (rest.trim()) yield rest.trim();
  } finally {
    // Whoever stops listening also stops the model.
    await reader.cancel().catch(() => {});
  }
}

const whyOf = (reason: unknown) => (reason === "length" ? "length" : "done");
/** An error in the middle of an answer that began well. */
const broken = (error: unknown) => new ServerError("refused", 200, String(typeof error === "string" ? error : (object(error).message ?? "")).slice(0, 500));
const cutOff = () => new ServerError("unreachable");

async function* ollamaParts(response: Response): AsyncGenerator<Part> {
  let calls = 0;
  for await (const line of linesOf(response)) {
    const said = parsed(line);
    if (said.error) throw broken(said.error);
    const message = object(said.message);
    if (typeof message.thinking === "string" && message.thinking) yield { type: "thinking", text: message.thinking };
    if (typeof message.content === "string" && message.content) yield { type: "text", text: message.content };
    for (const c of Array.isArray(message.tool_calls) ? message.tool_calls : []) {
      const made = object(object(c).function);
      yield { type: "call", call: { id: String(object(c).id || `call_${++calls}`), name: String(made.name ?? ""), input: typeof made.arguments === "string" ? parsed(made.arguments) : object(made.arguments) } };
    }
    if (said.done === true) {
      if (typeof said.eval_count === "number") yield { type: "usage", input: Number(said.prompt_eval_count ?? 0), output: said.eval_count };
      yield { type: "end", why: whyOf(said.done_reason) };
      return;
    }
  }
  throw cutOff();
}

async function* openAiParts(response: Response): AsyncGenerator<Part> {
  // A call comes in pieces, each naming its place; only the first has its name.
  const calls = new Map<number, { id: string; name: string; json: string }>();
  const sealed: Record<string, unknown>[] = [];
  let end: Part | undefined;
  for await (const line of linesOf(response)) {
    if (!line.startsWith("data:")) continue;
    const data = line.slice(5).trim();
    if (data === "[DONE]") break;
    const said = parsed(data);
    if (said.error) throw broken(said.error);
    const usage = object(said.usage);
    const choice = object(Array.isArray(said.choices) ? said.choices[0] : undefined);
    const delta = object(choice.delta);
    // vLLM renamed the one to the other.
    const thinking = delta.reasoning || delta.reasoning_content;
    if (typeof thinking === "string" && thinking) yield { type: "thinking", text: thinking };
    if (typeof delta.content === "string" && delta.content) yield { type: "text", text: delta.content };
    for (const d of Array.isArray(delta.reasoning_details) ? delta.reasoning_details : []) join(sealed, object(d));
    for (const c of Array.isArray(delta.tool_calls) ? delta.tool_calls : []) {
      const piece = object(c);
      const made = object(piece.function);
      const at = typeof piece.index === "number" ? piece.index : calls.size;
      const call = calls.get(at) ?? { id: "", name: "", json: "" };
      if (typeof piece.id === "string" && piece.id) call.id = piece.id;
      if (typeof made.name === "string") call.name += made.name;
      if (typeof made.arguments === "string") call.json += made.arguments;
      calls.set(at, call);
    }
    if (choice.finish_reason) end = { type: "end", why: whyOf(choice.finish_reason) };
    // Some count along; the last number is the whole.
    if (typeof usage.completion_tokens === "number") yield { type: "usage", input: Number(usage.prompt_tokens ?? 0), output: usage.completion_tokens };
  }
  if (!end) throw cutOff();
  if (calls.size > 0 && sealed.length > 0) yield { type: "sealed", sealed };
  let n = 0;
  for (const { id, name, json } of calls.values()) yield { type: "call", call: { id: id || `call_${++n}`, name, input: parsed(json) } };
  yield end;
}

/** Takes the thinking out of a text that has it between tags. */
async function* withoutTags(parts: AsyncIterable<Part>, open: boolean): AsyncGenerator<Part> {
  // Only the very beginning can be thinking: further on, "<think>" is something the model writes about.
  let state: "start" | "thinking" | "text" = open ? "thinking" : "start";
  let held = "";
  let told = false;
  for await (const part of parts) {
    if (part.type !== "text" || state === "text") {
      if (part.type === "end" && held) {
        yield { type: state === "thinking" ? "thinking" : "text", text: held };
        held = "";
      }
      yield part;
      continue;
    }
    held += part.text;
    if (state === "start") {
      const begun = held.trimStart();
      if (begun.startsWith("<think>")) {
        state = "thinking";
        held = begun.slice("<think>".length);
      } else if (begun && !"<think>".startsWith(begun)) {
        state = "text";
        yield { type: "text", text: held };
        held = "";
      }
    }
    if (state !== "thinking") continue;
    // A template may have begun the thinking and the model repeats the tag.
    if (open && !told) held = held.replace(/^\s*<think>/, "");
    const at = held.indexOf("</think>");
    if (at >= 0) {
      if (at > 0) yield { type: "thinking", text: held.slice(0, at) };
      state = "text";
      const rest = held.slice(at + "</think>".length).trimStart();
      held = "";
      if (rest) yield { type: "text", text: rest };
      continue;
    }
    // The end may be the first letters of the closing tag.
    let keep = 0;
    for (let n = 1; n < "</think>".length; n++) if (held.endsWith("</think>".slice(0, n))) keep = n;
    if (held.length > keep) {
      yield { type: "thinking", text: held.slice(0, held.length - keep) };
      held = held.slice(held.length - keep);
      told = true;
    }
  }
}

/** Some services refuse a field for some of their models and name it. An answer without it is better than none. */
async function askTolerantly(server: Server, path: string, body: Record<string, unknown>, signal?: AbortSignal): Promise<Response> {
  const left = { ...body };
  for (;;) {
    try {
      return await ask(server, path, left, signal);
    } catch (e) {
      if (!(e instanceof ServerError) || e.status !== 400) throw e;
      if ("max_tokens" in left && e.detail.includes("max_completion_tokens")) left.max_completion_tokens = left.max_tokens;
      const field = ["max_tokens", "temperature", "stream_options"].find((f) => f in left && e.detail.includes(f));
      if (!field) throw e;
      delete left[field];
    }
  }
}

/** Asks a model and gives its answer piece by piece. To stop it, abort the signal or stop listening. */
export async function* chat(server: Server, model: string, request: Request): AsyncGenerator<Part> {
  const native = isOllama(server.kind);
  const tools = request.tools?.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.input } }));
  const body = { ...(native ? ollamaBody : openAiBody)(model, request), ...(tools?.length && { tools }), ...(server.kind === "openrouter" && openRouterOnly(server, model)), ...request.send };
  const response = await askTolerantly(server, native ? "/api/chat" : "/v1/chat/completions", body, request.signal);
  if (!response.body || /text\/html/.test(response.headers.get("content-type") ?? "")) throw new ServerError("stranger", response.status);
  const effort = response.headers.get("x-nanogpt-effective-reasoning-effort");
  if (effort === "none" || isLevel(effort)) yield { type: "effort", effort };
  const parts = native ? ollamaParts(response) : openAiParts(response);
  try {
    let begun = true;
    for await (const part of withoutTags(parts, request.trace === "open")) {
      // Many begin with empty lines.
      if (part.type === "text" && begun) {
        const text = part.text.trimStart();
        if (!text) continue;
        begun = false;
        yield { type: "text", text };
      } else yield part;
    }
  } catch (e) {
    // The connection broke in the middle.
    if (e instanceof ServerError || request.signal?.aborted) throw e;
    throw new ServerError("unreachable");
  }
}

export interface Answer {
  thinking: string;
  text: string;
  calls: Call[];
  sealed?: unknown[];
  effort?: "none" | Level;
  usage: { input: number; output: number } | null;
  end: "done" | "length";
}

/** The whole answer at once. */
export async function answer(server: Server, model: string, request: Request): Promise<Answer> {
  const whole: Answer = { thinking: "", text: "", calls: [], usage: null, end: "done" };
  for await (const part of chat(server, model, request)) {
    if (part.type === "thinking" || part.type === "text") whole[part.type] += part.text;
    else if (part.type === "call") whole.calls.push(part.call);
    else if (part.type === "sealed") whole.sealed = part.sealed;
    else if (part.type === "effort") whole.effort = part.effort;
    else if (part.type === "usage") whole.usage = { input: part.input, output: part.output };
    else whole.end = part.why;
  }
  return whole;
}
