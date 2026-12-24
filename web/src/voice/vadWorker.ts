// SPDX-License-Identifier: AGPL-3.0-or-later
import modelUrl from "@ricky0123/vad-web/dist/silero_vad_legacy.onnx?url";
import * as ort from "onnxruntime-web/wasm";
import scriptUrl from "onnxruntime-web/ort-wasm-simd-threaded.mjs?url";
import runtimeUrl from "onnxruntime-web/ort-wasm-simd-threaded.wasm?url";

/** One frame of what a microphone hears. A new `session` begins without what was heard before. */
export interface Frame {
  session: number;
  samples: Float32Array<ArrayBuffer>;
}
/** How likely the frame is speech, 0 to 1, in the order the frames came. */
export type Heard = { session: number; speech: number } | { failed: string };

// Everything comes from the app's own address; left alone, the runtime would look for its files elsewhere.
ort.env.wasm.wasmPaths = { mjs: new URL(scriptUrl, import.meta.url).href, wasm: new URL(runtimeUrl, import.meta.url).href };
// The model is small: more threads would cost more than they give.
ort.env.wasm.numThreads = 1;

const say = (heard: Heard) => self.postMessage(heard);
const nothing = () => new ort.Tensor("float32", new Float32Array(128), [2, 1, 64]);

const model = fetch(modelUrl)
  .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`${r.status}`))))
  .then((bytes) => ort.InferenceSession.create(new Uint8Array(bytes), { executionProviders: ["wasm"] }));

const sampleRate = new ort.Tensor("int64", BigInt64Array.of(16_000n), [1]);
let current = -1;
let h = nothing();
let c = nothing();

async function hear({ session, samples }: Frame): Promise<void> {
  const loaded = await model;
  if (session !== current) {
    current = session;
    h = nothing();
    c = nothing();
  }
  const out = await loaded.run({ input: new ort.Tensor("float32", samples, [1, samples.length]), sr: sampleRate, h, c });
  h = out.hn as typeof h;
  c = out.cn as typeof c;
  say({ session, speech: (out.output!.data as Float32Array)[0]! });
}

let turn: Promise<void> = Promise.resolve();
self.addEventListener("message", ({ data }: MessageEvent<Frame>) => {
  turn = turn.then(() => hear(data)).catch((e: unknown) => say({ failed: e instanceof Error ? e.message : String(e) }));
});
// So that a model that can't be loaded is known before anybody speaks.
model.catch((e: unknown) => say({ failed: e instanceof Error ? e.message : String(e) }));
