// SPDX-License-Identifier: AGPL-3.0-or-later
import { env, type FeatureExtractionPipeline, pipeline } from "@huggingface/transformers";
import runtimeScript from "onnxruntime-web/ort-wasm-simd-threaded.mjs?url";
import runtimeWasm from "onnxruntime-web/ort-wasm-simd-threaded.wasm?url";
import { asInput, modelId } from "./model.ts";
import type { Answer, Request } from "./protocol.ts";

// The model comes from the app's own origin and nowhere else.
env.allowRemoteModels = false;
env.allowLocalModels = true;
// So does the runtime: left alone, transformers.js loads its script and its WebAssembly from a CDN, which would be
// both somebody else's code in the app and a note to a third party.
const wasm = env.backends.onnx.wasm!;
wasm.wasmPaths = { mjs: new URL(runtimeScript, import.meta.url).href, wasm: new URL(runtimeWasm, import.meta.url).href };
env.useWasmCache = false;

/** Several threads need SharedArrayBuffer, which a page has only when isolated (COOP and COEP). Four are enough: more gain little and take the machine. */
wasm.numThreads = self.crossOriginIsolated ? Math.min(4, Math.ceil(navigator.hardwareConcurrency / 2)) : 1;

const say = (answer: Answer, transfer: Transferable[] = []) => self.postMessage(answer, { transfer });

let model: FeatureExtractionPipeline | undefined;

async function start({ id, modelPath }: Request & { type: "start" }): Promise<void> {
  env.localModelPath = modelPath;
  model = await pipeline("feature-extraction", modelId, {
    device: "wasm",
    dtype: "int8",
    progress_callback: (p) => {
      if (p.status === "progress") say({ id, type: "loading", file: p.file, share: p.progress / 100 });
    },
  });
  say({ id, type: "started", threads: wasm.numThreads! });
}

async function embed({ id, texts, kind }: Request & { type: "embed" }): Promise<void> {
  if (!model) throw new Error("The model hasn't been loaded.");
  const output = await model(texts.map((t) => asInput(t, kind)), { pooling: "cls", normalize: true });
  const all = output.data as Float32Array;
  const size = all.length / texts.length;
  const vectors = texts.map((_, i) => all.slice(i * size, (i + 1) * size) as Float32Array<ArrayBuffer>);
  say({ id, type: "vectors", vectors }, vectors.map((v) => v.buffer));
}

// One after the other: the runtime can't work on two at once.
let turn: Promise<void> = Promise.resolve();
self.addEventListener("message", ({ data }: MessageEvent<Request>) => {
  turn = turn
    .then(() => (data.type === "start" ? start(data) : embed(data)))
    .catch((e: unknown) => say({ id: data.id, type: "failed", message: e instanceof Error ? e.message : String(e) }));
});
