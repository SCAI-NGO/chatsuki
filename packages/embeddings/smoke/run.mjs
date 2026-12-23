// SPDX-License-Identifier: AGPL-3.0-or-later
// The engine with the real model in Chromium: `pnpm fetch-model` first, then `pnpm smoke`. In CI only when
// the engine changes (embeddings.yml), for the model's 310 MB. The numbers are the model card's (0.327 and 0.070), which rounding to 8 bits moves a little.
// CHROMIUM names another Chromium than the one Playwright installed.
import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
import { availableParallelism } from "node:os";
import { build, defaultClientConditions, preview } from "vite";

const headers = { "Cross-Origin-Opener-Policy": "same-origin", "Cross-Origin-Embedder-Policy": "require-corp" };
const config = {
  root: import.meta.dirname,
  publicDir: "../public",
  configFile: false,
  logLevel: "warn",
  worker: { format: "es" },
  // The runtime without a second WebAssembly file (27 MB) that worker.ts doesn't use.
  resolve: { conditions: ["onnxruntime-web-use-extern-wasm", ...defaultClientConditions] },
  build: { outDir: "../dist/smoke", emptyOutDir: true, chunkSizeWarningLimit: 2000 },
  preview: { headers, port: 4183 },
};
// Built, not served as it is: the worker and the runtime's files are found differently in a build.
await build(config);
const server = await preview(config);
const origin = server.resolvedUrls.local[0];
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
// Uncompressed: the preview server would pack the 310 MB anew each time, which takes longer than all the rest.
const page = await browser.newPage({ extraHTTPHeaders: { "Accept-Encoding": "identity" } });
const elsewhere = [];
page.on("request", (r) => r.url().startsWith(origin) || /^(blob|data):/.test(r.url()) || elsewhere.push(r.url()));
page.on("console", (m) => console.log("page:", m.text()));
try {
  await page.goto(`${origin}`);
  await page.waitForFunction(() => "smoke" in window);
  const result = await page.evaluate(() => window.smoke);
  console.log(result);
  assert.deepEqual(elsewhere, [], "asked another origin");
  assert.equal(result.size, 768);
  // Half the processor's cores: a small CI machine has only two.
  assert.equal(result.threads, Math.min(4, Math.ceil(availableParallelism() / 2)), "runs on several threads where there are cores for them");
  assert.ok(Math.abs(result.cloud - 0.327) < 0.05 && Math.abs(result.tacos - 0.07) < 0.05, "scores as the model card says");
  assert.equal(result.first, "cats");
} finally {
  await browser.close();
  await server.close();
}
