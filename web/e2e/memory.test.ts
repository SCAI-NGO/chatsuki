// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect } from "@playwright/test";
import { connect, field, make, test } from "./base";

test("a persona remembers what was said, and it can be read, changed and forgotten", async ({ page, models }) => {
  await make(page, "Marisol");
  await connect(page, models);
  await page.goto("/personas");
  await page.getByRole("link", { name: /Marisol/ }).first().click();
  const persona = page.url();
  // Written from nothing: the first letters come while its note is still being made.
  const text = page.getByLabel("What it remembers");
  await text.click();
  await page.keyboard.type("Lives by the sea.");
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  await page.reload();
  await expect(text).toHaveValue("Lives by the sea.");
  await page.getByRole("link", { name: "Chat", exact: true }).click();
  const ask = async (words: string) => {
    await field(page).fill(words);
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page.getByText(`The barnacle keeper says: ${words}`)).toBeVisible();
    await expect(page.getByRole("button", { name: "Stop" })).toHaveCount(0);
  };
  for (let i = 1; i <= 6; i++) await ask(`Line ${i}`);
  // It is looked through once the answer is there.
  await expect(async () => {
    await ask(`Again ${Math.random()}`);
    expect(models.asked.findLast((a) => !a.messages.at(-1)!.content.startsWith("Generate a short"))!.messages[0]!.content).toContain("- Keeps hens");
  }).toPass();

  await page.goto(persona);
  await expect(page.getByLabel("Something it remembers")).toHaveValue("Keeps hens");
  await page.getByRole("button", { name: "Work in now" }).click();
  await expect(text).toHaveValue("Keeps hens by the sea.");
  await expect(page.getByLabel("Something it remembers")).toHaveCount(0);
  // Letter by letter, as somebody types.
  await text.click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type(" And ducks.");
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  await page.reload();
  await expect(text).toHaveValue("Keeps hens by the sea. And ducks.");
  await page.getByRole("button", { name: "Earlier versions" }).click();
  await expect(page.getByText(/^Lives by the sea\.\s+- Keeps hens$/)).toBeVisible();

  await page.goto("/vaults");
  await expect(page.getByText(/__|Automatic/)).toHaveCount(0);
  await page.goto(persona);
  await page.getByRole("button", { name: "Forget everything" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Forget everything" }).click();
  await expect(text).toHaveValue("");
});
