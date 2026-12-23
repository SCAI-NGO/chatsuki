// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, type Page, test as base } from "@playwright/test";
import { join } from "node:path";

// Every test also fails on an error in the console, which is where a breach of the server's policy shows, and on a
// request to anywhere but Chatsuki.
const test = base.extend<{ quiet: void }>({
  quiet: [
    async ({ page, baseURL }, use) => {
      const wrong: string[] = [];
      page.on("console", (m) => m.type() === "error" && wrong.push(m.text()));
      page.on("pageerror", (e) => wrong.push(String(e)));
      page.on("request", (r) => {
        if (!r.url().startsWith(baseURL!) && !/^(blob|data):/.test(r.url())) wrong.push(`asked ${r.url()}`);
      });
      await use();
      expect(wrong).toEqual([]);
    },
    { auto: true },
  ],
});

async function make(page: Page, name: string): Promise<void> {
  await page.goto("/personas/new");
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByRole("button", { name: `Create ${name}` }).click();
  await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();
}

test("a persona is there again after a reload, with its portrait", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "New persona" }).first().click();
  await page.getByLabel("Name", { exact: true }).fill("Marek");
  await page.getByTestId("portrait").setInputFiles(join(import.meta.dirname, "portrait.png"));
  await expect(page.getByRole("img", { name: "Portrait of Marek" })).toBeVisible();
  await page.getByRole("button", { name: "Create Marek" }).click();
  // Its own page, whose fields are others than those just filled in.
  await expect(page.getByRole("button", { name: "Delete persona" })).toBeVisible();
  await page.getByLabel("Instructions", { exact: true }).fill("You ask what is in the fridge.");
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Instructions", { exact: true })).toHaveValue("You ask what is in the fridge.");
  const portrait = page.getByRole("img", { name: "Portrait of Marek" });
  await expect(portrait).toHaveJSProperty("naturalWidth", 819);
});

test("nothing readable is kept in the browser", async ({ page }) => {
  await make(page, "Zebulonia");
  const kept = await page.evaluate(async () => {
    const found: string[] = [JSON.stringify({ ...localStorage })];
    for (const { name } of await indexedDB.databases()) {
      const db = await new Promise<IDBDatabase>((done) => {
        const opening = indexedDB.open(name!);
        opening.onsuccess = () => done(opening.result);
      });
      for (const store of db.objectStoreNames) {
        const rows = await new Promise<unknown[]>((done) => {
          const all = db.transaction(store).objectStore(store).getAll();
          all.onsuccess = () => done(all.result);
        });
        const text = (v: unknown): string =>
          v instanceof ArrayBuffer || ArrayBuffer.isView(v) ? new TextDecoder().decode(v) : v && typeof v === "object" ? Object.entries(v).map(([k, x]) => k + text(x)).join(" ") : String(v);
        found.push(...rows.map(text));
      }
      db.close();
    }
    return found;
  });
  expect(kept.length).toBeGreaterThan(2);
  expect(kept.join("\n")).not.toMatch(/Zebulonia|tonality/);
});

test("two tabs show the same", async ({ page, context }) => {
  await make(page, "Ren");
  const other = await context.newPage();
  await other.goto("/personas");
  await page.getByLabel("Name", { exact: true }).fill("Rena");
  await expect(other.getByRole("main").getByText("Rena")).toBeVisible();
});

test("colours and language apply at once and stay", async ({ page }) => {
  await page.goto("/settings/appearance");
  await page.getByLabel("Language").selectOption("ja");
  await expect(page.getByText("昼の色")).toBeVisible();
  await page.getByLabel("言語").selectOption("en");
  await page.getByText("Dark", { exact: true }).click();
  await page.getByRole("group", { name: "Colours at night" }).getByText("Matcha").click();
  await page.reload();
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(19, 23, 18)");
});

test("nothing is wider than the window", async ({ page }) => {
  await make(page, "Maximiliane-Wilhelmina von der Hohenthannerau");
  for (const path of [new URL(page.url()).pathname, "/personas", "/personas/new", "/chats", "/settings", "/settings/appearance", "/settings/privacy", "/settings/about"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), path).toBeLessThanOrEqual(0);
  }
});

test("the server's headers let nothing foreign in", async ({ request }) => {
  test.skip(!process.env.BASE_URL, "only the image sends them");
  for (const path of ["/", "/personas/new", "/favicon.svg"]) {
    const headers = (await request.get(path)).headers();
    expect(headers["content-security-policy"], path).toContain("default-src 'none'");
    expect(headers["cross-origin-opener-policy"], path).toBe("same-origin");
    expect(headers["cross-origin-embedder-policy"], path).toBe("require-corp");
    expect(headers["x-content-type-options"], path).toBe("nosniff");
  }
  expect((await request.get("/assets/none.js")).status()).toBe(404);
  expect((await request.get("/.well-known/security.txt")).ok()).toBe(true);
});
