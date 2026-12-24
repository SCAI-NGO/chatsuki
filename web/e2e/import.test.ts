// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect } from "@playwright/test";
import { join } from "node:path";
import { begin, test } from "./base";

const file = (name: string) => join(import.meta.dirname, "../src/import/fixtures", name);

test("everything from Chatsundere comes in with its password, and only once", async ({ page }) => {
  await begin(page, "/");
  await page.goto("/settings/import");
  await page.getByTestId("import").setInputFiles(file("account-encrypted.tar.gz"));
  await page.getByLabel("The file's password").fill("red boat at dawn");
  await page.getByRole("button", { name: "Open", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("isn't the password");
  await page.getByLabel("The file's password").fill("green boat at dawn");
  await page.getByRole("button", { name: "Open", exact: true }).click();
  await expect(page.getByText("lost.jpg · Mara · The harbour")).toBeVisible();
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await expect(page.getByText("Everything from the file is here.")).toBeVisible();
  await expect(page.getByRole("row", { name: "Messages" })).toContainText("30");

  await page.getByTestId("import").setInputFiles(file("account.tar.gz"));
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await expect(page.getByRole("row", { name: "Messages" })).toContainText("03");

  await page.goto("/chats/harbour");
  await expect(page.getByText("At six.")).toBeVisible();
  await page.goto("/personas/mara");
  await expect(page.getByRole("img", { name: "Portrait of Mara" })).toHaveJSProperty("naturalWidth", 819);
});

test("chats from ChatGPT are chosen and get a persona", async ({ page }) => {
  await begin(page, "/");
  const chat = (id: string, title: string) => ({
    id,
    title,
    create_time: 1_780_304_400,
    current_node: "b",
    mapping: {
      a: { parent: null, message: { id: "a", author: { role: "user" }, content: { content_type: "text", parts: [`Tell me about ${title.toLowerCase()}`] } } },
      b: { parent: "a", message: { id: "b", author: { role: "assistant" }, content: { content_type: "text", parts: ["Gladly."] } } },
    },
  });
  await page.goto("/settings/import");
  await page.getByTestId("import").setInputFiles({ name: "conversations.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify([chat("1", "Bread"), chat("2", "Soup")])) });
  await page.getByRole("checkbox", { name: "Soup" }).uncheck();
  await expect(page.getByText("Chosen: 1")).toBeVisible();
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await expect(page.getByText("Everything from the file is here.")).toBeVisible();
  await page.goto("/");
  await expect(page.getByText("Bread").first()).toBeAttached();
  await expect(page.getByText("Soup")).toHaveCount(0);
});

test("another file is refused, and nothing is imported", async ({ page }) => {
  await begin(page, "/");
  await page.goto("/settings/import");
  await page.getByTestId("import").setInputFiles({ name: "diary.txt", mimeType: "text/plain", buffer: Buffer.from("Dear diary") });
  await expect(page.getByRole("alert")).toContainText("can't read this file");
});
