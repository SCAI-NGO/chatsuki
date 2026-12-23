// SPDX-License-Identifier: AGPL-3.0-or-later
import { indexDocument, search, startEngine } from "../src/index.ts";

const dot = (a: Float32Array, b: Float32Array) => a.reduce((n, x, i) => n + x * b[i]!, 0);

/** The model card's example, and a search across languages. */
async function smoke() {
  const begun = performance.now();
  const engine = await startEngine();
  const loaded = performance.now();
  const [query] = await engine.embed(["what is snowflake?"], "query");
  const [cloud, tacos] = await engine.embed(["The Data Cloud!", "Mexico City of Course!"], "document");
  const notes = [
    ["cats", await indexDocument(engine, "# Katzen\n\nDie Katze schläft auf dem warmen Fensterbrett.")],
    ["money", await indexDocument(engine, "# Quarter\n\nRevenue exceeded every forecast this year.")],
  ] as const;
  const hits = await search(engine, "Where does the cat sleep?", notes, 2);
  engine.close();
  return { threads: engine.threads, size: query!.length, cloud: dot(query!, cloud!), tacos: dot(query!, tacos!), first: hits[0]!.document, loadedIn: Math.round(loaded - begun), workedFor: Math.round(performance.now() - loaded) };
}

Object.assign(window, { smoke: smoke() });
