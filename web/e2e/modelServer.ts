// SPDX-License-Identifier: AGPL-3.0-or-later
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { inflateSync } from "node:zlib";

/** The colour the check's picture has all over. */
function colourOf(picture: string): string {
  const png = Buffer.from(picture, "base64");
  const at = png.indexOf("IDAT");
  const [, r, g, b] = inflateSync(png.subarray(at + 4, at + 4 + png.readUInt32BE(at - 4)));
  const names: Record<string, string> = { "220,20,20": "red", "20,160,40": "green", "20,40,220": "blue", "250,220,20": "yellow", "0,0,0": "black", "250,130,10": "orange" };
  return names[`${r},${g},${b}`]!;
}

/** An Ollama with one model, at a real address of its own: only so do a browser's rules about other addresses apply. */
export async function modelServer({ lets = true }: { /** Whether it lets web pages in. */ lets?: boolean } = {}) {
  const asked: { model: string; messages: { role: string; content: string; images?: string[] }[]; tools?: { function: { name: string } }[] }[] = [];
  const models = ["tiny-moon"];
  const seeing = new Set<string>();
  let visits = 0;
  let pause = 0;
  let next: string | undefined;
  let use: { name: string; input: Record<string, string> } | undefined;
  const server = createServer(async (request, response) => {
    visits++;
    if (lets) for (const h of ["origin", "headers", "methods"]) response.setHeader(`Access-Control-Allow-${h[0]!.toUpperCase()}${h.slice(1)}`, "*");
    if (request.method === "OPTIONS") return void response.writeHead(204).end();
    let text = "";
    try {
      for await (const piece of request) text += piece;
    } catch {
      // Whoever asked has gone, for example because the page was left.
      return;
    }
    const body = text ? JSON.parse(text) : {};
    const answers: Record<string, unknown> = {
      "/v1/models": { data: models.map((id) => ({ id })) },
      "/api/version": { version: "1" },
      "/api/ps": { models: [] },
      "/api/tags": { models: models.map((name) => ({ name })) },
      "/api/show": { capabilities: ["completion", "tools", ...(seeing.has(body.model) ? ["vision"] : [])], thinking: { values: [false, true], default: true }, model_info: { "a.context_length": 32768 }, serving_context_length: 32768 },
      ...(body._debug_render_only && { "/api/chat": { _debug_info: { rendered_template: String(body.think) } } }),
    };
    const answer = answers[request.url!];
    if (answer) return void response.setHeader("content-type", "application/json").end(JSON.stringify(answer));
    const last = body.messages.at(-1);
    const call = (name: string, input: Record<string, string>) => void response.end(JSON.stringify({ message: { tool_calls: [{ function: { name, arguments: input } }] }, done: true, done_reason: "stop" }));
    // What the check asks.
    if (body.tools?.[0].function.name === "get_weather") {
      if (last.role === "user") return call("get_weather", { city: /in (\w+) right/.exec(last.content)![1]! });
      return void response.end(JSON.stringify({ message: { content: "It is 42." }, done: true, done_reason: "stop" }));
    }
    // What a memory asks.
    if (last.content.startsWith("Extract now")) return void response.end(JSON.stringify({ message: { content: '[{"content": "Keeps hens", "category": "fact", "is_correction": false}]' }, done: true, done_reason: "stop" }));
    if (last.content.startsWith("Output only the new memory")) return void response.end(JSON.stringify({ message: { content: "Keeps hens by the sea." }, done: true, done_reason: "stop" }));
    if (last.content.startsWith("What colour is this image?")) return void response.end(JSON.stringify({ message: { content: colourOf(last.images[0]) }, done: true, done_reason: "stop" }));
    asked.push(body);
    if (body.messages[0].content.startsWith("Please describe this image")) return void response.end(JSON.stringify({ message: { content: "A lighthouse at dusk." }, done: true, done_reason: "stop" }));
    if (use && last.role === "user" && body.tools?.some((t: { function: { name: string } }) => t.function.name === use!.name)) {
      const { name, input } = use;
      use = undefined;
      return call(name, input);
    }
    if (body.tools?.some((t: { function: { name: string } }) => t.function.name === "search_notes") && last.role === "user") return call("search_notes", { words: "pier" });
    if (body.tools?.some((t: { function: { name: string } }) => t.function.name === "append_to_note") && last.role === "tool" && last.content.includes("Harbour.md:")) return call("append_to_note", { vault: "Fogmoor", path: "Harbour.md", text: "Rebuilt in autumn." });
    const said = last.content as string;
    const words = said.startsWith("Generate a short") ? ["Lamps", " by the sea"] : next !== undefined ? next.split(/(?<=\n)/) : ["The **barnacle**", " keeper", " says: ", said.split("\n").at(-1)!];
    if (!said.startsWith("Generate a short")) next = undefined;
    if (body.think !== false) response.write(`${JSON.stringify({ message: { thinking: "Foghorns" } })}\n`);
    for (const word of words) {
      response.write(`${JSON.stringify({ message: { content: word } })}\n`);
      if (pause) await new Promise((r) => setTimeout(r, pause));
    }
    response.end(JSON.stringify({ message: { content: "" }, done: true, done_reason: "stop", prompt_eval_count: 900, eval_count: 100 }));
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  return {
    address: `localhost:${(server.address() as AddressInfo).port}`,
    asked,
    visits: () => visits,
    /** This one sees pictures, and is there from now on if it wasn't. */
    sees: (model: string) => {
      if (!models.includes(model)) models.push(model);
      seeing.add(model);
    },
    /** Waits so long after each word. */
    slow: (ms: number) => void (pause = ms),
    /** Answers with this once, line by line. */
    say: (text: string) => void (next = text),
    /** Uses this tool the next time somebody writes. */
    use: (name: string, input: Record<string, string>) => void (use = { name, input }),
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}
export type ModelServer = Awaited<ReturnType<typeof modelServer>>;
