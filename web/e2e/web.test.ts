// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect } from "@playwright/test";
import { connect, connected, field, kept, make, test } from "./base";

test("a persona that may searches the web, and shows what it found", async ({ page, models }) => {
  connected.add("ollama.com");
  const asked: string[] = [];
  await page.route("https://ollama.com/**", async (route) => {
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    asked.push(route.request().postDataJSON().query);
    return route.fulfill({ headers, json: { results: [{ title: "The pier", url: "https://example.org/pier", content: "Rebuilt in autumn." }] } });
  });
  await make(page, "Marisol");
  // Before anything searches, its page says what to do.
  await expect(page.getByRole("switch", { name: "Search the web and read pages" })).toBeDisabled();
  await page.getByRole("link", { name: "Go to Tools" }).click();
  await page.getByRole("button", { name: "Connect: Ollama Cloud" }).click();
  await page.getByLabel("Key", { exact: true }).fill("made-up");
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(page.getByText("Connected", { exact: true })).toBeVisible();
  await page.getByRole("switch", { name: "Marisol" }).click();
  await kept(page, "/settings/tools", (p) => p.getByRole("switch", { name: "Marisol", checked: true }));
  await connect(page, models);
  await page.goto("/chats/new");
  models.use("search_web", { query: "lighthouse pier" });
  await field(page).fill("What of the pier?");
  await page.getByRole("button", { name: "Send" }).click();
  await page.getByRole("button", { name: "Searched the web for “lighthouse pier”" }).click();
  await expect(page.getByText("https://example.org/pier")).toBeVisible();
  expect(asked).toEqual(["weather", "lighthouse pier"]);
});
