// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Embedder } from "./bundle.ts";
import type { Answer, Request } from "./protocol.ts";

export interface Engine extends Embedder {
  /** Threads the model runs on; 1 where the page isn't cross-origin isolated, which is several times slower. */
  threads: number;
}

export interface EngineOptions {
  /** Where `scripts/fetch-model.mjs` put the model, on the app's own origin. */
  modelPath?: string;
  /** Ends the worker, also while it still loads, and frees the model's memory; what is still being embedded fails. */
  signal?: AbortSignal;
  onLoading?: (file: string, share: number) => void;
  /** One that runs worker.ts; whoever bundles the app makes it. */
  worker: Worker;
}

type Waiting = { resolve: (answer: Answer) => void; reject: (error: Error) => void };

/** Loads the model in a worker (about 310 MB the first time, then from the browser's cache). */
export async function startEngine({ modelPath = "/model/", onLoading, worker, signal }: EngineOptions): Promise<Engine> {
  const waiting = new Map<number, Waiting>();
  let last = 0;
  let ended: Error | undefined;

  const end = (error: Error) => {
    ended ??= error;
    waiting.forEach((w) => w.reject(error));
    waiting.clear();
    worker.terminate();
  };
  signal?.addEventListener("abort", () => end(new Error("The embedding engine was closed.")), { once: true });
  worker.addEventListener("error", (e) => end(new Error(`The embedding worker failed: ${e.message}`)));
  worker.addEventListener("message", ({ data }: MessageEvent<Answer>) => {
    if (data.type === "loading") return onLoading?.(data.file, data.share);
    const w = waiting.get(data.id);
    waiting.delete(data.id);
    if (data.type === "failed") w?.reject(new Error(data.message));
    else w?.resolve(data);
  });

  const ask = (request: { type: "start"; modelPath: string } | Omit<Request & { type: "embed" }, "id">) =>
    new Promise<Answer>((resolve, reject) => {
      if (ended) return reject(ended);
      const id = ++last;
      waiting.set(id, { resolve, reject });
      worker.postMessage({ ...request, id });
    });

  let threads = 1;
  try {
    const started = await ask({ type: "start", modelPath });
    if (started.type === "started") threads = started.threads;
  } catch (e) {
    end(e as Error);
    throw e;
  }
  return {
    threads,
    async embed(texts, kind) {
      if (texts.length === 0) return [];
      const answer = await ask({ type: "embed", texts, kind });
      return answer.type === "vectors" ? answer.vectors : [];
    },
  };
}
