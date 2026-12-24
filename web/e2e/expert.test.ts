// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect } from "@playwright/test";
import { connect, field, kept, make, test } from "./base";

test("a persona asks the expert, who hears only the question", async ({ page, models }) => {
  await make(page, "Marisol");
  await expect(page.getByRole("switch", { name: "Ask the expert" })).toBeDisabled();
  await connect(page, models);
  await page.goto("/settings/tools");
  await page.getByRole("button", { name: "Choose the expert" }).click();
  await page.getByRole("radio", { name: /tiny-moon/ }).click();
  await page.getByRole("switch", { name: "Marisol" }).click();
  await kept(page, "/settings/tools", (p) => p.getByRole("switch", { name: "Marisol", checked: true }));
  await page.goto("/chats/new");
  const question = "Is every finite division ring commutative?";
  models.use("ask_expert", { question });
  models.slow(400);
  await field(page).fill("My sister wonders about rings");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("tiny-moon is answering")).toBeVisible();
  await page.getByRole("button", { name: "Asked the expert tiny-moon" }).click();
  await expect(page.getByText(question, { exact: true })).toBeVisible();
  await expect(page.locator("li strong", { hasText: "barnacle" })).toBeVisible();
  const heard = models.asked.find((a) => a.messages.at(-1)!.content === question)!;
  expect(heard.messages.map((m) => m.role)).toEqual(["system", "user"]);
  expect(JSON.stringify(heard)).not.toMatch(/sister|Marisol/);
  if (process.env.SHOTS) {
    await expect(page.getByRole("button", { name: "Answer again" })).toBeVisible({ timeout: 15_000 });
    await page.screenshot({ path: `${process.env.SHOTS}/chat-${page.viewportSize()!.width}.png` });
    await page.goto("/settings/tools");
    await page.getByRole("heading", { name: "Ask an expert" }).scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${process.env.SHOTS}/settings-${page.viewportSize()!.width}.png` });
  }
});
