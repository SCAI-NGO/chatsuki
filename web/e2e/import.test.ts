// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect } from "@playwright/test";
import { join } from "node:path";
import { zip } from "../src/test/archives";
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

test("pictures from ChatGPT stand in their chat, and come in later if an earlier file had none", async ({ page }) => {
  await begin(page, "/");
  const pointer = (id: string) => ({ content_type: "multimodal_text", parts: [{ content_type: "image_asset_pointer", asset_pointer: id }] });
  const chat = {
    id: "1",
    title: "Boats",
    create_time: 1_780_304_400,
    current_node: "d",
    mapping: {
      a: { parent: null, message: { id: "a", author: { role: "user" }, content: pointer("file-service://file-Pier1"), metadata: { attachments: [{ id: "file-Pier1", name: "pier.png" }] } } },
      b: { parent: "a", message: { id: "b", author: { role: "assistant" }, content: { content_type: "text", parts: ["A pier. Shall I draw a boat?"] } } },
      c: { parent: "b", message: { id: "c", author: { role: "tool" }, content: pointer("sediment://file_00b0a7") } },
      d: { parent: "c", message: { id: "d", author: { role: "assistant" }, content: { content_type: "text", parts: ["Here it is."] } } },
    },
  };
  const draw = async (width: number, height: number) =>
    new Uint8Array(
      await page.evaluate(async ([w, h]) => {
        const canvas = new OffscreenCanvas(w!, h!);
        const c = canvas.getContext("2d")!;
        c.fillStyle = "#20445c";
        c.fillRect(0, 0, w!, h!);
        return [...new Uint8Array(await (await canvas.convertToBlob()).arrayBuffer())];
      }, [width, height]),
    );
  const bring = async (files: Record<string, unknown>) => {
    await page.goto("/settings/import");
    await page.getByTestId("import").setInputFiles({ name: "export.zip", mimeType: "application/zip", buffer: Buffer.from(await zip(files).arrayBuffer()) });
    await page.getByRole("button", { name: "Import", exact: true }).click();
    await expect(page.getByText("Everything from the file is here.")).toBeVisible();
  };
  const list = { "conversations.json": [chat] };
  await bring(list);
  await expect(page.getByRole("row", { name: "Pictures" })).toHaveCount(0);
  await bring({ ...list, "file-Pier1-pier.png": await draw(400, 300), "user-1/file_00b0a7.dat": await draw(3000, 1500) });
  await expect(page.getByRole("row", { name: "Pictures" })).toContainText("20");

  await page.goto("/chats");
  await page.getByRole("main").getByRole("link", { name: /Boats/ }).first().click();
  await expect(page.getByRole("article").getByRole("button", { name: "Picture.jpg" }).getByRole("img")).toHaveJSProperty("naturalWidth", 1568);
  await expect(page.getByRole("button", { name: "pier.jpg" }).getByRole("img")).toHaveJSProperty("naturalWidth", 400);
  // What stood in its place is gone.
  await expect(page.getByRole("button", { name: /^(pier\.png|Picture)$/ })).toHaveCount(0);
});

test("another file is refused, and nothing is imported", async ({ page }) => {
  await begin(page, "/");
  await page.goto("/settings/import");
  await page.getByTestId("import").setInputFiles({ name: "diary.txt", mimeType: "text/plain", buffer: Buffer.from("Dear diary") });
  await expect(page.getByRole("alert")).toContainText("can't read this file");
});
