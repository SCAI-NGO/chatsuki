// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, type Page } from "@playwright/test";
import { connect, field, make, test } from "./base";

/** A photo of 3000 by 2000 pixels, with what a camera writes into it. */
async function photo(page: Page, name = "pier.jpg") {
  const bytes = Buffer.from(
    await page.evaluate(async () => {
      const canvas = new OffscreenCanvas(3000, 2000);
      const c = canvas.getContext("2d")!;
      const sky = c.createLinearGradient(0, 0, 0, 2000);
      for (const [at, colour] of [[0, "#1d2b53"], [0.6, "#d97757"], [0.62, "#20445c"], [1, "#0b1c2c"]] as const) sky.addColorStop(at, colour);
      c.fillStyle = sky;
      c.fillRect(0, 0, 3000, 2000);
      c.fillStyle = "#f5efe0";
      c.fillRect(2000, 500, 160, 800);
      c.beginPath();
      c.arc(2080, 460, 130, 0, 7);
      c.fill();
      const blob = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.95 });
      const read = new Uint8Array(await blob.arrayBuffer());
      return [...read];
    }),
  );
  const camera = Buffer.from("Exif\0\0Taken in Fogmoor");
  const length = Buffer.from([0xff, 0xe1, 0, camera.length + 2]);
  return { name, mimeType: "image/jpeg", buffer: Buffer.concat([bytes.subarray(0, 2), length, camera, bytes.subarray(2)]) };
}
const add = async (page: Page, ...files: Awaited<ReturnType<typeof photo>>[]) => {
  await page.getByRole("button", { name: "Add a picture, a file or a note" }).click();
  await page.getByTestId("attach-picture").setInputFiles(files);
};

test("a model that sees gets a picture, smaller and without what the camera wrote", async ({ page, models }) => {
  models.sees("tiny-moon");
  await make(page, "Marisol");
  await connect(page, models);
  await page.goto("/chats/new");
  await add(page, await photo(page), await photo(page, "boat.jpg"), { name: "broken.png", mimeType: "image/png", buffer: Buffer.from("no picture") });
  await expect(page.getByRole("alert")).toHaveText("This browser can't open broken.png. JPEG and PNG always work.");
  await page.getByRole("button", { name: "Remove boat.jpg" }).click();
  // Not sent yet, and still there.
  await page.waitForTimeout(1300);
  await page.reload();
  const small = page.getByRole("button", { name: "pier.jpg", exact: true });
  await expect(small.locator("img")).toHaveJSProperty("naturalWidth", 1568);
  await expect(page.getByRole("button", { name: "boat.jpg", exact: true })).toHaveCount(0);
  await field(page).fill("Where is this?");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("The barnacle keeper says: Where is this?")).toBeVisible();
  const asked = models.asked.find((a) => a.messages.at(-1)!.content.includes("Where is this?"))!.messages.at(-1)!;
  expect(asked.content).toContain("Picture: pier.jpg");
  const sent = Buffer.from(asked.images![0]!, "base64");
  expect(sent.subarray(0, 3)).toEqual(Buffer.from([0xff, 0xd8, 0xff]));
  expect(sent.length).toBeLessThan(700_000);
  expect(sent.includes("Fogmoor")).toBe(false);

  await page.reload();
  await small.click();
  const large = page.getByRole("figure");
  await expect(large.getByRole("img", { name: "pier.jpg" })).toHaveJSProperty("naturalHeight", 1045);
  await expect(large.getByRole("img")).toBeInViewport();
  const saving = page.waitForEvent("download");
  await large.getByRole("button", { name: "Save picture" }).click();
  expect((await saving).suggestedFilename()).toBe("pier.jpg");
  await large.getByRole("button", { name: "Smaller" }).click();
  await expect(large).toHaveCount(0);
});

test("another model describes pictures for one that can't see", async ({ page, models }) => {
  await make(page, "Marisol");
  await connect(page, models);
  models.sees("tiny-eyes");
  await page.goto("/settings/models");
  await page.getByRole("button", { name: "Check it" }).click();
  await expect(page.getByRole("button", { name: "Check again" })).toBeVisible();
  await page.goto("/chats/new");
  await expect(field(page)).toBeEnabled();
  // Pasted, as a screenshot is.
  const { buffer } = await photo(page);
  await field(page).evaluate((box, bytes) => {
    const data = new DataTransfer();
    data.items.add(new File([new Uint8Array(bytes)], "screenshot.jpg", { type: "image/jpeg" }));
    box.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  }, [...buffer]);
  await expect(page.getByText("tiny-moon can't see pictures and only learns that there is one.")).toBeVisible();
  await page.getByRole("button", { name: "Choose a model for that" }).click();
  await expect(page.getByRole("radio", { name: /tiny-moon/ })).toBeDisabled();
  await page.getByRole("radio", { name: /tiny-eyes/ }).click();
  await expect(page.getByText("tiny-moon can't see pictures. tiny-eyes describes them for it.")).toBeVisible();
  await field(page).fill("Where is this?");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("The barnacle keeper says: Where is this?")).toBeVisible();
  const { messages } = models.asked.find((a) => a.model === "tiny-moon" && a.messages.at(-1)!.content.includes("Where is this?"))!;
  expect(messages.at(-1)!.content).toContain("```\nA lighthouse at dusk.\n```");
  expect(messages.at(-1)!.images).toBeUndefined();
  await page.reload();
  await page.getByRole("button", { name: "screenshot.jpg" }).click();
  await expect(page.getByText("As tiny-eyes described it:")).toBeVisible();
  await expect(page.getByRole("figure").getByText("A lighthouse at dusk.")).toBeVisible();
  await page.goto("/settings/models");
  await expect(page.getByRole("heading", { name: "Describing pictures" })).toBeVisible();
  await expect(page.getByText("tiny-eyes", { exact: true }).last()).toBeVisible();
});
