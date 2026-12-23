// SPDX-License-Identifier: AGPL-3.0-or-later
// Fetches the embedding model into public/model/ (or the folder given), from one commit and with every file's SHA-256
// checked: what the app serves is what was reviewed. Files already there and right are kept.
// Usage: node scripts/fetch-model.mjs [folder]
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";

const model = "Snowflake/snowflake-arctic-embed-m-v2.0";
const commit = "95c2741480856aa9666782eb4afe11959938017f";
const files = {
  "config.json": "2e0b386e7a826903b06c301f8d4dde2ac6279f7ccd3ea11f3911019a1ee0bc05",
  "tokenizer.json": "f1cc44ad7faaeec47241864835473fd5403f2da94673f3f764a77ebcb0a803ec",
  "tokenizer_config.json": "6f00514620aff01ba8b7291b2394e98daca5be264cb743805232d9ae27494b2a",
  "special_tokens_map.json": "8c785abebea9ae3257b61681b4e6fd8365ceafde980c21970d001e834cf10835",
  "onnx/model_int8.onnx": "03d923bb1850ebdccb068e2f3abd8aa43fe81c50d07d037ef103fe3d0fb78e3b",
};

const target = join(process.argv[2] ? resolve(process.argv[2]) : join(import.meta.dirname, "../public/model"), model);
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

for (const [name, expected] of Object.entries(files)) {
  const path = join(target, name);
  const kept = await readFile(path).catch(() => null);
  if (kept && sha256(kept) === expected) {
    console.log(`${name}: already there`);
    continue;
  }
  const response = await fetch(`https://huggingface.co/${model}/resolve/${commit}/${name}`);
  if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (sha256(bytes) !== expected) throw new Error(`${name}: not the file that was reviewed (SHA-256 ${sha256(bytes)})`);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, bytes);
  console.log(`${name}: ${(bytes.length / 1e6).toFixed(1)} MB`);
}
