// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { startEngine } from "../src/engine.ts";
import { asInput } from "../src/model.ts";
import type { Answer, Request } from "../src/protocol.ts";

/** A worker that answers as told; its messages arrive later, as a real one's do. */
class FakeWorker extends EventTarget {
  ended = false;
  constructor(private answer: (r: Request) => Answer | undefined) {
    super();
  }
  postMessage(request: Request) {
    const data = this.answer(request);
    if (data) queueMicrotask(() => this.dispatchEvent(new MessageEvent("message", { data })));
  }
  terminate() {
    this.ended = true;
  }
}
const start = (fake: FakeWorker) => startEngine({ worker: fake as unknown as Worker });
const started = ({ id }: Request): Answer => ({ id, type: "started", threads: 4 });

describe("the engine", () => {
  it("starts, embeds, and gives each request its own answer", async () => {
    const engine = await start(new FakeWorker((r) => (r.type === "start" ? started(r) : { id: r.id, type: "vectors", vectors: r.texts.map((t) => Float32Array.of(t.length)) })));
    expect(engine.threads).toBe(4);
    const [a, b] = await Promise.all([engine.embed(["tea"], "query"), engine.embed(["coffee", "x"], "document")]);
    expect(a).toEqual([Float32Array.of(3)]);
    expect(b).toEqual([Float32Array.of(6), Float32Array.of(1)]);
    expect(await engine.embed([], "document")).toEqual([]);
  });

  it("fails a request without ending", async () => {
    const engine = await start(new FakeWorker((r) => (r.type === "start" ? started(r) : { id: r.id, type: "failed", message: "Too long" })));
    await expect(engine.embed(["x"], "query")).rejects.toThrow("Too long");
    await expect(engine.embed(["y"], "query")).rejects.toThrow("Too long");
  });

  it("ends the worker when the model doesn't load", async () => {
    const worker = new FakeWorker(({ id }) => ({ id, type: "failed", message: "404" }));
    await expect(start(worker)).rejects.toThrow("404");
    expect(worker.ended).toBe(true);
  });

  it("fails what is waiting, and everything after, once closed", async () => {
    const worker = new FakeWorker((r) => (r.type === "start" ? started(r) : undefined));
    const stop = new AbortController();
    const engine = await startEngine({ worker: worker as unknown as Worker, signal: stop.signal });
    const waiting = engine.embed(["x"], "query");
    stop.abort();
    await expect(waiting).rejects.toThrow("closed");
    await expect(engine.embed(["x"], "query")).rejects.toThrow("closed");
    expect(worker.ended).toBe(true);
  });
});

it("ends the worker when it is closed while the model loads", async () => {
  const worker = new FakeWorker(() => undefined);
  const stop = new AbortController();
  const starting = startEngine({ worker: worker as unknown as Worker, signal: stop.signal });
  stop.abort();
  await expect(starting).rejects.toThrow("closed");
  expect(worker.ended).toBe(true);
});

it("marks a question for the model and leaves a document as it is", () => {
  expect(asInput("What is tea?", "query")).toBe("query: What is tea?");
  expect(asInput("Tea is a drink.", "document")).toBe("Tea is a drink.");
});
