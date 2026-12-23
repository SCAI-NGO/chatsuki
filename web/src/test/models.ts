// SPDX-License-Identifier: AGPL-3.0-or-later
import { vi } from "vitest";

export interface Asked {
  model: string;
  think?: unknown;
  messages: { role: string; content: string; tool_calls?: unknown[] }[];
  options?: Record<string, unknown>;
  tools?: { function: { name: string } }[];
}
interface Called {
  name: string;
  arguments: Record<string, unknown>;
}
type Reply = string | { thinking?: string; text?: string; calls?: Called[]; status?: number; error?: string; hold?: Promise<void>; broken?: boolean };

/** An Ollama at localhost:11434 with one model that can switch its thinking off; `reply` says what it answers. */
export function fakeOllama(reply: (asked: Asked) => Reply = () => "Hello!", { tools = false } = {}): Asked[] {
  const asked: Asked[] = [];
  vi.stubGlobal("fetch", async (to: string, init: RequestInit = {}) => {
    const path = new URL(to).pathname;
    const body = init.body ? (JSON.parse(init.body as string) as Asked & { _debug_render_only?: boolean }) : undefined;
    if (path === "/v1/models") return Response.json({ data: [{ id: "tiny" }] });
    if (path === "/api/version") return Response.json({ version: "1" });
    if (path === "/api/ps") return Response.json({ models: [] });
    if (path === "/api/tags") return Response.json({ models: [{ name: "tiny" }] });
    if (path === "/api/show") return Response.json({ capabilities: ["completion", ...(tools ? ["tools"] : [])], thinking: { values: [false, true], default: true }, model_info: { "a.context_length": 32768 }, serving_context_length: 32768 });
    if (path !== "/api/chat" || !body) return new Response("", { status: 404 });
    if (body._debug_render_only) return Response.json({ _debug_info: { rendered_template: body.think === false ? "no" : "yes" } });
    // What the check asks: the weather by its tool, and anything after it.
    const checks = body.tools?.[0]?.function.name === "get_weather";
    if (!checks) asked.push(body);
    const last = body.messages.at(-1)!;
    const said = checks ? (last.role === "user" ? { calls: [{ name: "get_weather", arguments: { city: /in (\w+) right/.exec(last.content)?.[1] } }] } : "It is 42.") : reply(body);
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
