// SPDX-License-Identifier: AGPL-3.0-or-later
import { type Level, levels, type Send, type Sends } from "./effort.ts";
import { effortsFrom, type Renders } from "./levels.ts";
import { type About, askJson, type Server, ServerError } from "./server.ts";

const hello = [{ role: "user", content: "Hi" }];
/** No level anywhere. */
export const nonsense = "banana" as Level;

/** The fields for an effort, as this kind of server takes them. */
export const sendFor = {
  on: (kind: Server["kind"]): Send => (kind === "ollama" ? { think: true } : { chat_template_kwargs: { enable_thinking: true } }),
  // Templates listen to one or the other.
  off: (kind: Server["kind"]): Send[] => (kind === "ollama" ? [{ think: false }] : [{ chat_template_kwargs: { enable_thinking: false } }, { reasoning_effort: "none" }]),
  level: (kind: Server["kind"], level: Level): Send => (kind === "ollama" ? { think: level } : { chat_template_kwargs: { enable_thinking: true }, reasoning_effort: level }),
};

/**
 * The prompt a server would give the model, without asking the model: a few milliseconds once it is loaded. Null: the
 * server refuses these fields. Undefined: it can't show prompts, or something in between doesn't pass the question on.
 */
export async function render(server: Server, model: string, send: Send, signal?: AbortSignal): Promise<string | null | undefined> {
  try {
    if (server.kind === "ollama") {
      const said = await askJson(server, "/api/chat", { model, messages: hello, stream: false, _debug_render_only: true, ...send }, signal);
      const made = (said._debug_info as { rendered_template?: unknown } | undefined)?.rendered_template;
      return typeof made === "string" ? made : undefined;
    }
    if (server.kind === "llamacpp") {
      const { prompt } = await askJson(server, "/apply-template", { model, messages: hello, ...send }, signal);
      return typeof prompt === "string" ? prompt : undefined;
    }
    if (server.kind === "vllm") {
      const { tokens } = await askJson(server, "/tokenize", { model, messages: hello, add_generation_prompt: true, ...send }, signal);
      if (!Array.isArray(tokens)) return undefined;
      const { prompt } = await askJson(server, "/detokenize", { model, tokens }, signal);
      return typeof prompt === "string" ? prompt : undefined;
    }
    return undefined;
  } catch (e) {
    if (!(e instanceof ServerError)) throw e;
    if (e.trouble === "stranger" || e.status === 404 || e.status === 405) return undefined;
    // A template that raises an error is a 500 at llama.cpp.
    if (e.trouble === "refused") return null;
    throw e;
  }
}

/** The efforts of a model and what to send for each, found by comparing prompts. Undefined: this server shows none. */
export async function effortsByRender(server: Server, model: string, said: About, signal?: AbortSignal): Promise<{ sends: Sends; prompt: string } | undefined> {
  const { kind } = server;
  const make = (send: Send) => render(server, model, send, signal);
  // The first one may have to load the model, so it goes alone.
  const on = await make(sendFor.on(kind));
  if (on === undefined) return undefined;
  let off: { send: Send; prompt: string } | undefined;
  for (const send of sendFor.off(kind)) {
    const prompt = await make(send);
    if (typeof prompt !== "string") continue;
    off ??= { send, prompt };
    if (prompt !== on) {
      off = { send, prompt };
      break;
    }
  }
  const renders: Renders = { on, off: off?.prompt ?? null, nonsense: (await make(sendFor.level(kind, nonsense))) ?? null, named: {} };
  for (const level of levels) renders.named[level] = (await make(sendFor.level(kind, level))) ?? null;

  const usual = said.thinking?.usual;
  const sends: Sends = {};
  for (const effort of effortsFrom(renders, said.thinking)) {
    if (effort === "off") sends.off = off!.send;
    else if (effort !== "default") sends[effort] = sendFor.level(kind, effort);
    else if (on !== null) sends.default = sendFor.on(kind);
    else sends.default = usual ? sendFor.level(kind, usual) : {};
  }
  return { sends, prompt: on ?? "" };
}
