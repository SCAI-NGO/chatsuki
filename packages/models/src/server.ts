// SPDX-License-Identifier: AGPL-3.0-or-later
import { isLevel, type Level } from "./effort.ts";
import type { Named } from "./levels.ts";
import { serviceAt, serviceIds, services } from "./services.ts";

export const kinds = ["ollama", "llamacpp", "vllm", "openai", ...serviceIds] as const;
/** What runs there. "openai": something else that speaks as OpenAI's servers do. */
export type Kind = (typeof kinds)[number];

/** Whether it speaks Ollama's own language. */
export const isOllama = (kind: Kind): boolean => kind === "ollama" || kind === "ollamacloud";

export interface Server {
  /** Without a slash or "/v1" at its end. */
  address: string;
  kind: Kind;
  /** Empty: it asks for none. */
  key: string;
  /** OpenRouter only: nothing but providers that keep no prompts and answers. */
  keepsNothing?: boolean;
  /**
   * Makes the calls: the browser's own, or one that goes another way. Required, so that nobody takes the browser's by
   * forgetting to say. If it knows why a call can't be made, it throws a ServerError; anything else means that nothing
   * came back.
   */
  fetch: typeof fetch;
}
/** What is needed to ask it anything. */
type Asked = Omit<Server, "kind">;

/** Why a server gave no answer that can be used. */
export type Trouble =
  /** Nothing came back: it is off, the address is wrong, or it doesn't let this page in. A browser doesn't say which. */
  | "unreachable"
  /** It wants a key, or another one. */
  | "key"
  /** What answers there is no model server. */
  | "stranger"
  /** Too much asked of it at the moment. */
  | "busy"
  /** It answered with an error; `detail` is its own words. */
  | "refused"
  /** Who was to make the call isn't there: the computer at home is off, or no longer connected. */
  | "away"
  /** Who was to make the call may not call this address yet; `detail` is the address. */
  | "forbidden"
  /** Who was to make the call takes only addresses with https. */
  | "plain";

export class ServerError extends Error {
  override name = "ServerError";
  readonly trouble: Trouble;
  readonly status: number;
  readonly detail: string;
  /** In how many seconds to ask again, if it said so. */
  readonly wait: number | undefined;

  constructor(trouble: Trouble, status = 0, detail = "", wait?: number) {
    super(`${trouble} ${status || ""} ${detail}`.trim());
    this.trouble = trouble;
    this.status = status;
    this.detail = detail;
    this.wait = wait;
  }
}

const isHome = (host: string) =>
  /^(localhost|127\.\d+\.\d+\.\d+|\[::1\]|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|\[f[cd][0-9a-f]*:.*\])$/.test(host) || /\.(local|lan|home|internal|home\.arpa)$/.test(host) || !/[.:]/.test(host);

/** An address as it was typed or pasted, made whole. Undefined: it is none. */
export function tidyAddress(typed: string): string | undefined {
  const text = typed.trim();
  if (!text || /\s/.test(text)) return undefined;
  try {
    let url: URL;
    if (/^https?:\/\//i.test(text)) url = new URL(text);
    else if (/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) return undefined;
    else {
      url = new URL(`https://${text}`);
      if (isHome(url.hostname)) url = new URL(`http://${text}`);
    }
    // A name and password in an address would go wherever the address is shown.
    if (url.username || url.password) return undefined;
    // However somebody names a known service, its address is one.
    const service = serviceAt(url.href);
    if (service) return services[service].address;
    // People paste what their server's manual calls the endpoint.
    const path = url.pathname.replace(/\/+$/, "").replace(/\/(v1(\/.*)?|api\/(chat|tags|generate|version))$/, "");
    return url.origin + path;
  } catch {
    return undefined;
  }
}

export type AddressSpace = "loopback" | "local";
/** Where a browser asks the user before a page may go there. */
export function addressSpace(address: string): AddressSpace | undefined {
  const { hostname } = new URL(address);
  if (/^(localhost|127\..*|\[::1\])$/.test(hostname)) return "loopback";
  return isHome(hostname) ? "local" : undefined;
}

const says = (body: string): string => {
  try {
    const { error, message, detail } = JSON.parse(body) as { error?: string | { message?: string }; message?: string; detail?: unknown };
    const said = typeof error === "string" ? error : (error?.message ?? message ?? detail);
    return typeof said === "string" ? said : body;
  } catch {
    // A web page is no message.
    return /^\s*</.test(body) ? "" : body;
  }
};

/** Asks a server; an answer that is an error is thrown. */
export async function ask(server: Asked, path: string, body?: unknown, signal?: AbortSignal): Promise<Response> {
  let response: Response;
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (server.key) headers.Authorization = `Bearer ${server.key}`;
  try {
    const space = new URL(server.address).protocol === "http:" ? addressSpace(server.address) : undefined;
    const options: RequestInit & { targetAddressSpace?: AddressSpace } = {
      method: body === undefined ? "GET" : "POST",
      headers,
      signal,
      credentials: "omit",
      redirect: "error",
      referrerPolicy: "no-referrer",
      cache: "no-store",
      ...(body !== undefined && { body: JSON.stringify(body) }),
      // Lets a page that came over https ask a plain http address at home, where the browser knows how (Chromium).
      ...(space && { targetAddressSpace: space }),
    };
    response = await server.fetch(server.address + path, options);
  } catch (e) {
    if (signal?.aborted || e instanceof ServerError) throw e;
    throw new ServerError("unreachable");
  }
  if (response.ok) return response;
  const page = await response.text().catch(() => "");
  const detail = says(page).slice(0, 500);
  const { status } = response;
  const after = Number(response.headers.get("retry-after") ?? Number.NaN);
  // The services say 403 where the key is right, but the plan or a rule of theirs forbids it.
  const service = serviceAt(server.address);
  // And they put a web page in the way of whoever asks a lot in a short time.
  const held = service && status === 403 && /^\s*</.test(page);
  const trouble = status === 401 || (status === 403 && !service) ? "key" : status === 429 || status === 503 || held ? "busy" : "refused";
  throw new ServerError(trouble, status, detail, after >= 0 ? after : undefined);
}

/** What a server answers, if it is JSON. Some answer every path they don't know with a web page and "200 OK". */
export async function askJson(server: Asked, path: string, body?: unknown, signal?: AbortSignal): Promise<Record<string, unknown>> {
  const response = await ask(server, path, body, signal);
  let said: unknown;
  try {
    said = await response.json();
  } catch (e) {
    if (signal?.aborted) throw e;
    throw new ServerError("stranger", response.status);
  }
  if (typeof said !== "object" || said === null) throw new ServerError("stranger", response.status);
  return said as Record<string, unknown>;
}

const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((x) => typeof x === "object" && x !== null) : []);
const text = (v: unknown): string => (typeof v === "string" ? v : "");
const count = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null);

/** Finds out what runs at an address. */
export async function recognise(at: Asked, signal?: AbortSignal): Promise<Server> {
  const service = serviceAt(at.address);
  if (service) {
    // Their lists are open to everybody, so they wouldn't notice.
    if (!at.key) throw new ServerError("key");
    // This one says whether the key is right. The others are asked for what belongs to the key.
    if (service === "ollamacloud") await askJson(at, "/api/balance", undefined, signal);
    if (service === "nano-gpt") await askJson(at, "/v1/usage", undefined, signal);
    return { ...at, kind: service };
  }
  // All of them know this list, and two sign it.
  const listed = await askJson(at, "/v1/models", undefined, signal).catch((e: unknown) => {
    if (e instanceof ServerError && (e.trouble === "stranger" || e.status === 404)) return undefined;
    throw e;
  });
  const owners = list(listed?.data).map((m) => m.owned_by);
  if (owners.includes("llamacpp")) return { ...at, kind: "llamacpp" };
  if (owners.includes("vllm")) return { ...at, kind: "vllm" };
  const ollama = await askJson(at, "/api/version", undefined, signal).then((v) => typeof v.version === "string", (e: unknown) => {
    if (signal?.aborted) throw e;
    return false;
  });
  if (ollama) return { ...at, kind: "ollama" };
  if (Array.isArray(listed?.data)) return { ...at, kind: "openai" };
  throw new ServerError("stranger");
}

/** A model a server offers. */
export interface Offer {
  id: string;
  /** Runs somewhere else and may cost money, though the server is one's own (Ollama's cloud models). */
  elsewhere: boolean;
  /** What people call it, if the service says so. */
  name?: string;
  /** In tokens, if the list says so. */
  context?: number;
  /** In US dollars for a million tokens, if the list says so. */
  price?: { input: number; output: number };
  /** Whether it takes pictures, if the list says so. */
  pictures?: boolean;
}

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x) => typeof x === "string") : []);
const object = (v: unknown): Record<string, unknown> => (typeof v === "object" && v !== null ? (v as Record<string, unknown>) : {});

/** What OpenRouter offers whoever has this key: what their settings there shut out isn't in it. */
async function openRouterOffers(server: Server, signal?: AbortSignal): Promise<Offer[]> {
  const [mine, silent] = await Promise.all([
    askJson(server, "/v1/models/user", undefined, signal),
    server.keepsNothing ? askJson(server, "/v1/models?zdr=true", undefined, signal) : undefined,
  ]);
  const allowed = silent && new Set(list(silent.data).map((m) => m.id));
  const perMillion = (v: unknown) => (typeof v === "string" && v.trim() ? Math.round(Number(v) * 1e12) / 1e6 : Number.NaN);
  return list(mine.data)
    .filter((m) => text(m.id) && (!allowed || allowed.has(m.id)))
    .filter((m) => !Array.isArray(object(m.architecture).output_modalities) || strings(object(m.architecture).output_modalities).includes("text"))
    // "…:batch" is cheaper, but answers hours later and at another path.
    .filter((m) => !Array.isArray(m.endpoints) || m.endpoints.includes("/api/v1/chat/completions"))
    .map((m) => {
      const [input, output] = [perMillion(object(m.pricing).prompt), perMillion(object(m.pricing).completion)];
      const context = count(m.context_length);
      const takes = object(m.architecture).input_modalities;
      // Below zero: it only passes on to another one, whose price it is.
      return { id: text(m.id), elsewhere: false, ...(text(m.name) && { name: text(m.name) }), ...(context && { context }), ...(input >= 0 && output >= 0 && { price: { input, output } }), ...(Array.isArray(takes) && { pictures: takes.includes("image") }) };
    });
}

/** nano-gpt's list with all it knows; without the question it has only names. */
const nanoGptList = async (server: Server, signal?: AbortSignal) => list((await askJson(server, "/v1/models?detailed=true", undefined, signal)).data).filter((m) => text(m.id));

async function nanoGptOffers(server: Server, signal?: AbortSignal): Promise<Offer[]> {
  return (await nanoGptList(server, signal)).map((m) => {
    const { prompt: input, completion: output, unit } = object(m.pricing);
    const context = count(m.context_length);
    const { vision } = object(m.capabilities);
    const priced = typeof input === "number" && typeof output === "number" && unit === "per_million_tokens";
    return { id: text(m.id), elsewhere: false, ...(text(m.name) && { name: text(m.name) }), ...(context && { context }), ...(priced && { price: { input, output } }), ...(typeof vision === "boolean" && { pictures: vision }) };
  });
}

/** What TensorX says about its models, by their name. It is more than the list has. */
async function tensorxInfo(server: Server, signal?: AbortSignal): Promise<Map<string, Record<string, unknown>>> {
  const { data } = await askJson(server, "/v1/model/info", undefined, signal);
  return new Map(list(data).map((m) => [text(m.model_name), object(m.model_info)]));
}

async function tensorxOffers(server: Server, signal?: AbortSignal): Promise<Offer[]> {
  const [{ data }, info] = await Promise.all([
    askJson(server, "/v1/models", undefined, signal),
    tensorxInfo(server, signal).catch((e: unknown) => {
      if (signal?.aborted) throw e;
      return new Map<string, Record<string, unknown>>();
    }),
  ]);
  const seen = new Set<string>();
  return list(data).flatMap((m) => {
    const id = text(m.id);
    const { mode, max_input_tokens: most, supports_vision: sees } = info.get(id) ?? {};
    // It once had the same model twice, in small and in capital letters.
    if (!id || seen.has(id.toLowerCase()) || (typeof mode === "string" && mode !== "chat")) return [];
    seen.add(id.toLowerCase());
    const context = count(most);
    return [{ id, elsewhere: false, ...(context && { context }), ...(typeof sees === "boolean" && { pictures: sees }) }];
  });
}

/** The models to chat with. */
export async function offers(server: Server, signal?: AbortSignal): Promise<Offer[]> {
  if (server.kind === "openrouter") return openRouterOffers(server, signal);
  if (server.kind === "nano-gpt") return nanoGptOffers(server, signal);
  if (server.kind === "tensorx") return tensorxOffers(server, signal);
  if (!isOllama(server.kind)) {
    const { data } = await askJson(server, "/v1/models", undefined, signal);
    return list(data).map((m) => ({ id: text(m.id), elsewhere: false })).filter((m) => m.id);
  }
  const { models } = await askJson(server, "/api/tags", undefined, signal);
  // The cloud says at once what each can do.
  const all = list(models).filter((m) => !Array.isArray(m.capabilities) || m.capabilities.includes("completion")).map((m) => ({ id: text(m.name), elsewhere: server.kind === "ollama" && Boolean(m.remote_host), ...(Array.isArray(m.capabilities) && { pictures: m.capabilities.includes("vision") }) })).filter((m) => m.id);
  // Each question would go over the network.
  if (server.kind === "ollamacloud") return all;
  // The list doesn't say which ones only make vectors. Asking about a model doesn't load it.
  const chats = await Promise.all(all.map((m) => about(server, m.id, signal).then((a) => a.chats, () => true)));
  return all.filter((_, n) => chats[n]);
}

/** What a server says about a model by itself. It is a claim: tools and pictures are tried out before they count. */
export interface About {
  /** False only where the server says that it can't. */
  chats: boolean;
  /** Undefined: it doesn't say. */
  thinks?: boolean;
  thinking?: Named & { off: boolean };
  /** False only where the server says so. */
  tools: boolean;
  pictures: boolean;
  /** Tokens: what the model could read at most, and what the server gives it. */
  context: { model: number | null; served: number | null };
  /** Changes with the model or its template. */
  mark: string;
}

/** What a level does can change with the version. */
const versionOf = (server: Server, path: string, signal?: AbortSignal) => askJson(server, path, undefined, signal).then((v) => text(v.version), () => "");

const nothing: About = { chats: true, tools: true, pictures: true, context: { model: null, served: null }, mark: "" };

export async function about(server: Server, model: string, signal?: AbortSignal): Promise<About> {
  if (isOllama(server.kind)) {
    const said = await askJson(server, "/api/show", { model }, signal);
    const can = Array.isArray(said.capabilities) ? said.capabilities : undefined;
    const thinking = said.thinking as { values?: unknown; default?: unknown } | undefined;
    const values = Array.isArray(thinking?.values) ? (thinking.values as unknown[]) : [];
    const largest = Object.entries((said.model_info as Record<string, unknown>) ?? {}).find(([k]) => k.endsWith(".context_length"))?.[1];
    return {
      chats: can?.includes("completion") ?? true,
      ...(values.length ? { thinks: values.some((v) => v !== false) } : can?.includes("thinking") && { thinks: true }),
      ...(values.length && { thinking: { levels: values.filter(isLevel), off: values.includes(false), ...(isLevel(thinking?.default) && { usual: thinking.default as Level }) } }),
      tools: can?.includes("tools") ?? true,
      pictures: can?.includes("vision") ?? true,
      context: { model: count(largest), served: count(said.serving_context_length) },
      mark: `${text(said.modified_at)} ${server.kind === "ollama" ? await versionOf(server, "/api/version", signal) : ""}`,
    };
  }
  if (server.kind === "llamacpp") {
    const said = await askJson(server, `/props?model=${encodeURIComponent(model)}`, undefined, signal);
    const caps = (said.chat_template_caps ?? {}) as Record<string, unknown>;
    const seen = said.modalities as { vision?: unknown } | undefined;
    const known = Array.isArray(caps.reasoning_effort_levels) ? (caps.reasoning_effort_levels as unknown[]).filter(isLevel) : [];
    const served = count(said.n_ctx) ?? count((said.default_generation_settings as { n_ctx?: unknown } | undefined)?.n_ctx);
    return {
      chats: true,
      ...(known.length && { thinking: { levels: known, off: true } }),
      tools: caps.supports_tools !== false,
      pictures: seen ? seen.vision === true : true,
      context: { model: null, served },
      mark: `${text(said.build_info)} ${text(said.chat_template).length}`,
    };
  }
  if (server.kind === "openrouter") {
    const { data } = await askJson(server, "/v1/models/user", undefined, signal);
    const mine = list(data).find((m) => m.id === model);
    if (!mine) return nothing;
    const takes = Array.isArray(mine.supported_parameters) ? strings(mine.supported_parameters) : undefined;
    const sees = object(mine.architecture).input_modalities;
    const how = mine.reasoning ? object(mine.reasoning) : undefined;
    // Without a list it takes every level, which says nothing about what they do.
    const known = strings(how?.supported_efforts).filter(isLevel);
    const largest = count(mine.context_length);
    return {
      chats: true,
      ...(how || takes ? { thinks: Boolean(how) || takes!.includes("reasoning") } : {}),
      ...(how && { thinking: { levels: known, off: how.mandatory !== true, ...(known.includes(how.default_effort as Level) && { usual: how.default_effort as Level }) } }),
      tools: takes?.includes("tools") ?? true,
      pictures: Array.isArray(sees) ? sees.includes("image") : true,
      context: { model: largest, served: count(object(mine.top_provider).context_length) ?? largest },
      mark: `${text(mine.canonical_slug)} ${JSON.stringify(mine.reasoning ?? null)}`,
    };
  }
  if (server.kind === "nano-gpt") {
    const mine = (await nanoGptList(server, signal)).find((m) => m.id === model);
    if (!mine) return nothing;
    const can = object(mine.capabilities);
    const how = mine.reasoning ? object(mine.reasoning) : undefined;
    const named = strings(how?.supported_efforts);
    const known = named.filter(isLevel);
    const largest = count(mine.context_length);
    return {
      chats: true,
      ...(typeof can.reasoning === "boolean" && { thinks: can.reasoning }),
      ...(how && { thinking: { levels: known, off: how.toggleable === true || named.includes("none"), ...(known.includes(how.default_effort as Level) && { usual: how.default_effort as Level }) } }),
      tools: can.tool_calling !== false,
      pictures: can.vision !== false,
      context: { model: largest, served: largest },
      mark: `${count(mine.created) ?? ""} ${JSON.stringify(mine.reasoning ?? null)}`,
    };
  }
  if (server.kind === "tensorx") {
    const info = (await tensorxInfo(server, signal)).get(model) ?? {};
    const served = count(info.max_input_tokens);
    return {
      chats: true,
      ...(typeof info.supports_reasoning === "boolean" && { thinks: info.supports_reasoning }),
      tools: info.supports_function_calling !== false,
      pictures: info.supports_vision !== false,
      context: { model: served, served },
      mark: text(info.quantization),
    };
  }
  const { data } = await askJson(server, "/v1/models", undefined, signal);
  const mine = list(data).find((m) => m.id === model);
  const served = count(mine?.max_model_len) ?? count(mine?.context_length);
  const mark = server.kind === "vllm" ? `${text(mine?.root)} ${await versionOf(server, "/version", signal)}` : "";
  return { ...nothing, context: { model: served, served }, mark };
}
