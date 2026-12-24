// SPDX-License-Identifier: AGPL-3.0-or-later
import { indexDocument, search, startEngine } from "../src/index.ts";

const dot = (a: Float32Array, b: Float32Array) => a.reduce((n, x, i) => n + x * b[i]!, 0);

/** The model card's example, and a search across languages. */
async function smoke() {
  const begun = performance.now();
  const engine = await startEngine({ worker: new Worker(new URL("../src/worker.ts", import.meta.url), { type: "module" }) });
  const loaded = performance.now();
  const [query] = await engine.embed(["what is snowflake?"], "query");
  const [cloud, tacos] = await engine.embed(["The Data Cloud!", "Mexico City of Course!"], "document");
  const notes = [
    { title: "cats", text: "# Katzen\n\nDie Katze schläft auf dem warmen Fensterbrett." },
    { title: "money", text: "# Quarter\n\nRevenue exceeded every forecast this year." },
  ];
  const indexed = await Promise.all(notes.map(async (n) => [n, (await indexDocument(engine, n))!] as const));
  const hits = await search(engine, "Where does the cat sleep?", indexed, 2);
  // How near a question is to the note that answers it, and to the others: what the app's threshold is taken from.
  const pairs: [question: string, title: string, note: string][] = [
    ["When did the ships arrive?", "Arrivals", "Three vessels came into the harbour on Tuesday morning."],
    ["how long does the bread need", "Kitchen", "Bake the sourdough for forty minutes and let it cool on a rack."],
    ["Wer pflegt den Leuchtturm?", "People", "The keeper trims the lamp every evening and writes the log."],
    ["rules of magic", "Spells", "Nobody can enchant an object twice. Whoever tries loses their voice for a week."],
    ["What did the doctor say about sleep?", "Appointment", "She advised no screens after ten and a cooler bedroom."],
    ["holiday plans", "Summer", "Zwei Wochen mit dem Zug durch Norwegen, danach ein paar Tage am Meer."],
    ["why is the build slow", "Pipeline", "Most of the time goes into installing packages, as nothing is cached between runs."],
    ["Geschenkideen", "Birthdays", "A telescope for the twins, a cookbook for the neighbour."],
  ];
  const among = await Promise.all(pairs.map(async ([, title, text]) => [{ title, text }, (await indexDocument(engine, { title, text }))!] as const));
  const right: number[] = [];
  const wrong: number[] = [];
  let firsts = 0;
  for (const [question, title] of pairs) {
    const all = await search(engine, question, among, among.length, -1);
    if (all[0]!.document.title === title) firsts++;
    for (const h of all) (h.document.title === title ? right : wrong).push(Math.round(h.score * 1000) / 1000);
  }
  const sorted = (a: number[]) => a.sort((x, y) => x - y);
  return { firsts, right: sorted(right), wrong: sorted(wrong), threads: engine.threads, size: query!.length, cloud: dot(query!, cloud!), tacos: dot(query!, tacos!), first: hits[0]!.document.title, loadedIn: Math.round(loaded - begun), workedFor: Math.round(performance.now() - loaded) };
}

Object.assign(window, { smoke: smoke() });
