// SPDX-License-Identifier: AGPL-3.0-or-later
// By hand, never in CI: what the package finds out about real models. node live/run.ts <address> [model ...]
import { answer, offers, probe, recognise, tidyAddress } from "../src/index.ts";

const [typed = "", ...wanted] = process.argv.slice(2);
const address = tidyAddress(typed);
if (!address) throw new Error("Usage: node live/run.ts <address> [model ...], with a key in MODELS_KEY");
const { MODELS_KEY: key = "" } = process.env;
const server = await recognise({ address, key, fetch });
console.log(server.address, server.kind, await offers(server));
for (const model of wanted) {
  const began = Date.now();
  let asked = 0;
  const profile = await probe(server, model, { step: () => asked++ });
  console.log(`\n${model}: ${asked} questions, ${Math.round((Date.now() - began) / 1000)} s\n${JSON.stringify(profile, null, 1)}`);
  const said = await answer(server, model, { turns: [{ role: "system", text: "You are a cook." }, { role: "user", text: "Greet me in five words." }], send: profile.sends.default, trace: profile.trace, room: profile.context.room });
  console.log(said);
}
