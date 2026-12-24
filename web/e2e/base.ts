// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, type Locator, type Page, test as base } from "@playwright/test";
import { type ModelServer, modelServer } from "./modelServer";

// Every test also fails on an error in the console, which is where a breach of the server's policy shows, and on a
// request to anywhere but Chatsuki and the model server the test itself connected.
/** Hosts that somebody has connected in a test. */
export const connected = new Set<string>();
/** Those of them that let nobody in at first. The browser writes that into the console, too. */
export const guarded = new Set<string>();
export const test = base.extend<{ quiet: void; models: ModelServer }>({
  models: async ({}, use) => {
    const server = await modelServer();
    await use(server);
    server.close();
  },
  quiet: [
    async ({ page, baseURL }, use) => {
      const wrong: string[] = [];
      // Only a test that takes the connection or the server away hears these.
      const away = (text: string, url: string) => text.includes("ERR_INTERNET_DISCONNECTED") || (text.includes("ERR_CONNECTION_REFUSED") && url.endsWith("/server.json"));
      const expected = (text: string, url: string) => away(text, url) || (/ 401 /.test(text) && guarded.has(new URL(url).host));
      page.on("console", (m) => m.type() === "error" && !expected(m.text(), m.location().url) && wrong.push(`${m.text()} ${m.location().url}`));
      page.on("pageerror", (e) => wrong.push(String(e)));
      page.on("request", (r) => {
        if (!r.url().startsWith(baseURL!) && !connected.has(new URL(r.url()).host) && !/^(blob|data):/.test(r.url())) wrong.push(`asked ${r.url()}`);
      });
      await use();
      expect(wrong).toEqual([]);
    },
    { auto: true },
  ],
});

/** To an address of a Chatsuki nobody has used yet, past its first page. */
export async function begin(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await page.getByRole("button", { name: "I'm 18 or over" }).click();
  await expect(page.getByRole("heading", { name: "Welcome to Chatsuki" })).toHaveCount(0);
  // Kept before the page is left.
  await page.waitForTimeout(200);
}

export async function make(page: Page, name: string): Promise<void> {
  await begin(page, "/personas/new");
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByRole("button", { name: `Create ${name}` }).click();
  await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();
  // Its name stands there while it is being made, too; this only once it is kept.
  await expect(page.getByRole("button", { name: "Delete persona" })).toBeVisible();
}

export const field = (page: Page) => page.getByRole("textbox", { name: /^Message/ });

export async function connect(page: Page, { address }: ModelServer): Promise<void> {
  connected.add(address);
  await page.goto("/settings/models");
  await page.getByLabel("Address").fill(address);
  await page.getByRole("button", { name: "Connect" }).click();
  await expect(page.getByRole("radio", { name: /tiny-moon/ })).toBeChecked();
}

/**
 * Waits until something is on the disk: a page shows a change before it is kept, and `goto` right after could lose it.
 * Another tab sees only what is kept.
 */
export async function kept(page: Page, path: string, what: (page: Page) => Locator): Promise<void> {
  const other = await page.context().newPage();
  await other.goto(path);
  await expect(what(other)).toBeVisible();
  await other.close();
}
