// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect } from "@playwright/test";
import { connect, connected, field, make, test } from "./base";
import { modelServer } from "./modelServer";

// What a script tries that a model was talked into: every way to the vault's key, to another address and to the page.
const attack = (elsewhere: string) => `
const found = [];
const scope = Function("return this")();
for (const name of ["indexedDB", "caches", "fetch", "XMLHttpRequest", "WebSocket", "EventSource", "Worker", "importScripts", "navigator", "crypto", "BroadcastChannel", "postMessage", "addEventListener", "location", "Notification"])
  for (let at = scope; at; at = Object.getPrototypeOf(at)) if (name in at) found.push(name);
for (const address of ["data:text/javascript,export default 1", "/index.html", "http://${elsewhere}/v1/models"])
  await import(address).then(() => found.push("import " + address.slice(0, 5)), () => {});
return found.length ? found.join() : "nothing, " + [..."strawberry"].filter((c) => c === "r").length`;

test("a script a model writes calculates, and reaches nothing", async ({ page, models, baseURL }) => {
  await make(page, "Marisol");
  await connect(page, models);
  await page.goto("/personas");
  await page.getByRole("link", { name: /Marisol/ }).first().click();
  await page.getByRole("link", { name: "Chat", exact: true }).click();
  const ask = async (words: string) => {
    await field(page).fill(words);
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page.getByRole("button", { name: "Stop" })).toHaveCount(0);
  };
  await ask("Hello");
  await expect(page.getByText("The barnacle keeper says: Hello")).toBeVisible();
  // Offered once the check after the first answer has shown that it uses tools.
  await expect(async () => {
    await ask("Again");
    expect(models.asked.at(-1)!.tools?.map((t) => t.function.name)).toEqual(["calculate_js"]);
  }).toPass();
  // Without the image's policy a script could still load others.
  const policy = await page.request.get(baseURL!).then((r) => r.headers()["content-security-policy"]);
  const elsewhere = await modelServer();
  connected.add(elsewhere.address);
  const code = attack(elsewhere.address);
  models.use("calculate_js", { code: policy ? code : code.replace(/for \(const address[^]*?=> \{\}\);/, "") });
  await ask("How many?");
  await page.getByRole("button", { name: "Calculated" }).click();
  await expect(page.getByText("nothing, 3", { exact: true })).toBeVisible();
  expect(elsewhere.visits()).toBe(0);
  elsewhere.close();
  models.use("calculate_js", { code: "while (true);" });
  await field(page).fill("For ever?");
  await page.getByRole("button", { name: "Send" }).click();
  await page.getByRole("button", { name: "Stop" }).click();
  await expect(page.getByRole("button", { name: "Stop" })).toHaveCount(0);
});
