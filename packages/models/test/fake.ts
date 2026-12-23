// SPDX-License-Identifier: AGPL-3.0-or-later
import { vi } from "vitest";
import type { Server } from "../src/index.ts";

// Whatever the code under test sent; each test looks into it.
type Body = Record<string, any>;
export type Answers = Record<string, (body: Body, url: URL) => unknown>;

export const lines = (...all: unknown[]) => new Response(all.map((l) => JSON.stringify(l)).join("\n"), { headers: { "content-type": "application/x-ndjson" } });
export const events = (...all: unknown[]) => new Response([...all.map((l) => `data: ${JSON.stringify(l)}\n\n`), "data: [DONE]\n\n"].join(""), { headers: { "content-type": "text/event-stream" } });
export const error = (status: number, detail: string) => new Response(JSON.stringify({ error: detail }), { status });
/** A body that arrives in the given pieces. */
export const pieces = (...all: string[]) =>
  new Response(new ReadableStream({ start: (c) => (all.forEach((p) => c.enqueue(new TextEncoder().encode(p))), c.close()) }));

/** A server that answers the given paths, and any other as `other` says. Gives what was asked of it. */
export function serve(answers: Answers, other = () => new Response("not found", { status: 404 })) {
  const asked: { path: string; body: Body; headers: Record<string, string> }[] = [];
  vi.stubGlobal("fetch", async (to: string, init: RequestInit = {}) => {
    const url = new URL(to);
    const body = init.body ? JSON.parse(init.body as string) : {};
    asked.push({ path: url.pathname, body, headers: init.headers as Record<string, string> });
    init.signal?.throwIfAborted();
    const made = answers[url.pathname]?.(body, url);
    if (made === undefined) return other();
    return made instanceof Response ? made : Response.json(made);
  });
  return asked;
}

export const at = (kind: Server["kind"], key = ""): Server => ({ address: "http://models.test", kind, key, fetch: (to, init) => fetch(to, init) });
