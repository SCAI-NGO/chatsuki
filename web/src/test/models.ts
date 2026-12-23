// SPDX-License-Identifier: AGPL-3.0-or-later
import { vi } from "vitest";

export interface Asked {
  model: string;
  think?: unknown;
  messages: { role: string; content: string }[];
  options?: Record<string, unknown>;
  tools?: unknown[];
}
type Reply = string | { thinking?: string; text?: string; status?: number; error?: string; hold?: Promise<void>; broken?: boolean };

/** An Ollama at localhost:11434 with one model that can switch its thinking off; `reply` says what it answers. */
export function fakeOllama(reply: (asked: Asked) => Reply = () => "Hello!"): Asked[] {
  const asked: Asked[] = [];
  vi.stubGlobal("fetch", async (to: string, init: RequestInit = {}) => {
    const path = new URL(to).pathname;
    const body = init.body ? (JSON.parse(init.body as string) as Asked & { _debug_render_only?: boolean }) : undefined;
    if (path === "/v1/models") return Response.json({ data: [{ id: "tiny" }] });
    if (path === "/api/version") return Response.json({ version: "1" });
    if (path === "/api/ps") return Response.json({ models: [] });
    if (path === "/api/tags") return Response.json({ models: [{ name: "tiny" }] });
    if (path === "/api/show") return Response.json({ capabilities: ["completion"], thinking: { values: [false, true], default: true }, model_info: { "a.context_length": 32768 }, serving_context_length: 32768 });
    if (path !== "/api/chat" || !body) return new Response("", { status: 404 });
    if (body._debug_render_only) return Response.json({ _debug_info: { rendered_template: body.think === false ? "no" : "yes" } });
    asked.push(body);
    const said = reply(body);
    const { thinking = "", text = "", status, error, hold, broken } = typeof said === "string" ? { text: said } : said;
    if (status) return Response.json({ error }, { status });
    const line = (o: unknown) => new TextEncoder().encode(`${JSON.stringify(o)}\n`);
    return new Response(
      new ReadableStream({
        async start(c) {
          const stop = () => c.error(new DOMException("Aborted", "AbortError"));
          init.signal?.addEventListener("abort", stop);
          if (thinking) c.enqueue(line({ message: { thinking } }));
          if (text) c.enqueue(line({ message: { content: text } }));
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
