// SPDX-License-Identifier: AGPL-3.0-or-later
import { Blob as NodeBlob } from "node:buffer";
import { inflateSync } from "node:zlib";
import { vi } from "vitest";

export interface Asked {
  model: string;
  think?: unknown;
  messages: { role: string; content: string; tool_calls?: unknown[]; images?: string[] }[];
  options?: Record<string, unknown>;
  tools?: { function: { name: string } }[];
}
interface Called {
  name: string;
  arguments: Record<string, unknown>;
}
type Reply = string | { thinking?: string; text?: string; calls?: Called[]; status?: number; error?: string; hold?: Promise<void>; broken?: boolean };

/** The colour the check's picture has all over, which a model that sees can name. */
function colourOf(picture: string): string {
  const png = Buffer.from(picture, "base64");
  const at = png.indexOf("IDAT");
  const [, r, g, b] = inflateSync(png.subarray(at + 4, at + 4 + png.readUInt32BE(at - 4)));
  const names: Record<string, string> = { "220,20,20": "red", "20,160,40": "green", "20,40,220": "blue", "250,220,20": "yellow", "0,0,0": "black", "250,130,10": "orange" };
  return names[`${r},${g},${b}`]!;
}

/** An Ollama at localhost:11434 with models that can switch their thinking off, one if nothing else is said; `reply` says what they answer. */
export function fakeOllama(reply: (asked: Asked) => Reply = () => "Hello!", { tools = false, models = ["tiny"], sees = [] as string[] } = {}): Asked[] {
  const asked: Asked[] = [];
  // The check makes a picture of its own, for which jsdom's lacks a stream.
  if (sees.length > 0) vi.stubGlobal("Blob", NodeBlob);
  vi.stubGlobal("fetch", async (to: string, init: RequestInit = {}) => {
    const path = new URL(to).pathname;
    const body = init.body ? (JSON.parse(init.body as string) as Asked & { _debug_render_only?: boolean }) : undefined;
    if (path === "/v1/models") return Response.json({ data: models.map((id) => ({ id })) });
    if (path === "/api/version") return Response.json({ version: "1" });
    if (path === "/api/ps") return Response.json({ models: [] });
    if (path === "/api/tags") return Response.json({ models: models.map((name) => ({ name })) });
    if (path === "/api/show") return Response.json({ capabilities: ["completion", ...(tools ? ["tools"] : []), ...(sees.includes(body!.model) ? ["vision"] : [])], thinking: { values: [false, true], default: true }, model_info: { "a.context_length": 32768 }, serving_context_length: 32768 });
    if (path !== "/api/chat" || !body) return new Response("", { status: 404 });
    if (body._debug_render_only) return Response.json({ _debug_info: { rendered_template: body.think === false ? "no" : "yes" } });
    // What the check asks: the weather by its tool, and anything after it.
    const checks = body.tools?.[0]?.function.name === "get_weather";
    const last = body.messages.at(-1)!;
    const looks = last.content.startsWith("What colour is this image?");
    if (!checks && !looks) asked.push(body);
    const said = looks ? colourOf(last.images![0]!) : checks ? (last.role === "user" ? { calls: [{ name: "get_weather", arguments: { city: /in (\w+) right/.exec(last.content)?.[1] } }] } : "It is 42.") : reply(body);
    const { thinking = "", text = "", calls, status, error, hold, broken } = typeof said === "string" ? { text: said } : said;
    if (status) return Response.json({ error }, { status });
    const line = (o: unknown) => new TextEncoder().encode(`${JSON.stringify(o)}\n`);
    return new Response(
      new ReadableStream({
        async start(c) {
          const stop = () => c.error(new DOMException("Aborted", "AbortError"));
          init.signal?.addEventListener("abort", stop);
          if (thinking) c.enqueue(line({ message: { thinking } }));
          if (text) c.enqueue(line({ message: { content: text } }));
          if (calls) c.enqueue(line({ message: { tool_calls: calls.map((made) => ({ function: made })) } }));
          await hold;
          if (init.signal?.aborted) return;
          init.signal?.removeEventListener("abort", stop);
          if (!broken) c.enqueue(line({ message: { content: "" }, done: true, done_reason: "stop", prompt_eval_count: 100, eval_count: 20 }));
          c.close();
        },
      }),
    );
  });
  return asked;
}
