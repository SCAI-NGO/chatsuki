// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect } from "@playwright/test";
import { connect, field, make, test } from "./base";

const party = "You did it! [sfx:emoji-shower 🔥🦊]\n\nTell me everything.";

test("emojis fall over the chat once, and only where they may", async ({ page, models }) => {
  await make(page, "Marek");
  const marek = page.url();
  await connect(page, models);
  await page.goto(marek);
  await page.getByRole("link", { name: "Chat", exact: true }).click();
  const ask = async (text: string) => {
    models.say(party);
    await field(page).fill(text);
    await page.getByRole("button", { name: "Send" }).click();
  };
  const drops = page.locator(".shower > *");
  await ask("I passed!");
  await expect(drops).toHaveCount(40);
  await expect(page.getByText("You did it! 🔥🦊")).toBeVisible();
  expect(models.asked[0]!.messages[0]!.content).toContain("[sfx:emoji-shower");
  // They move, and what lies below them can be tapped.
  const place = () => drops.first().evaluate((d) => d.getBoundingClientRect().top);
  const before = await place();
  await expect.poll(place).not.toBe(before);
  if (process.env.SHOT) {
    await page.waitForTimeout(2200);
    await page.screenshot({ path: `${process.env.SHOT}-${test.info().project.name}.png` });
  }
  await page.getByRole("button", { name: "Thoughts" }).last().click();
  await expect(page.getByText("Foghorns")).toBeVisible();
  await expect(drops).toHaveCount(0, { timeout: 15_000 });

  const chat = page.url();
  await page.reload();
  await expect(page.getByText("You did it! 🔥🦊")).toBeVisible();
  await expect(drops).toHaveCount(0);

  // Without motion: a few that come and go.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await ask("And again!");
  await expect(drops).toHaveCount(4);
  await expect.poll(() => drops.first().evaluate((d) => Number(getComputedStyle(d).opacity))).toBeGreaterThan(0.3);
  await expect(drops).toHaveCount(0, { timeout: 15_000 });

  await page.goto("/settings/appearance");
  await page.getByRole("switch", { name: "Emoji showers" }).click();
  await page.goto(chat);
  await ask("Once more");
  await expect(page.getByText("You did it! 🔥🦊")).toHaveCount(3);
  await expect(drops).toHaveCount(0);
  expect(models.asked.at(-1)!.messages[0]!.content).not.toContain("[sfx:emoji-shower");
});
