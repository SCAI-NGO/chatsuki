// SPDX-License-Identifier: AGPL-3.0-or-later
import { chromium, expect, type Page, test as base } from "@playwright/test";
import { readdirSync, readFileSync } from "node:fs";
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

/** To an address of a Chatsuki nobody has used yet, past its first page. */
async function begin(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await page.getByRole("button", { name: "I'm 18 or over" }).click();
  await expect(page.getByRole("heading", { name: "Welcome to Chatsuki" })).toHaveCount(0);
  // Kept before the page is left.
  await page.waitForTimeout(200);
}

async function make(page: Page, name: string): Promise<void> {
  await begin(page, "/personas/new");
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByRole("button", { name: `Create ${name}` }).click();
  await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();
}

test("a persona is there again after a reload, with its portrait", async ({ page }) => {
  await begin(page, "/");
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

test("the browser writes nothing readable to its own files either: history, sessions, saved forms", async ({ baseURL, locale }, info) => {
  test.skip(info.project.name !== "desktop", "the files are the same");
  const profile = info.outputPath("profile");
  // The browser itself: Playwright's light one keeps no history.
  const context = await chromium.launchPersistentContext(profile, { baseURL, locale, ...(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM, args: ["--headless=new"] } : { channel: "chromium" }) });
  const page = context.pages()[0]!;
  await make(page, "Zebulonia");
  await page.getByLabel("What for").fill("Quillworts");
  await page.getByLabel("Instructions", { exact: true }).fill("Marmalade at midnight");
  await page.goto("/settings/you");
  await page.getByLabel("About me").fill("Tangerine groves");
  await page.goto("/settings/privacy");
  await page.getByRole("button", { name: "Set up a lock" }).click();
  await page.getByRole("button", { name: "Show what is typed" }).first().click();
  await page.getByLabel("New passphrase").fill("Persimmon hill");
  // The session is written every few seconds.
  await page.waitForTimeout(3000);
  await page.goto("/settings/about");
  await context.close();
  const files = readdirSync(profile, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name));
  const holding = (word: string) => files.filter((f) => [Buffer.from(word), Buffer.from(word, "utf16le")].some((w) => readFileSync(f).includes(w))).map((f) => f.slice(profile.length));
  // That it did write its history, so that finding nothing means something.
  expect(holding("/settings/you").join()).toMatch(/History.*Session/);
  for (const word of ["Zebulonia", "Quillworts", "Marmalade", "Tangerine", "Persimmon"]) expect(holding(word), word).toEqual([]);
});

test("two tabs show the same", async ({ page, context }) => {
  await make(page, "Ren");
  const other = await context.newPage();
  await other.goto("/personas");
  await page.getByLabel("Name", { exact: true }).fill("Rena");
  await expect(other.getByRole("main").getByText("Rena")).toBeVisible();
});

test("colours and language apply at once and stay", async ({ page }) => {
  await begin(page, "/settings/appearance");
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
  for (const path of [new URL(page.url()).pathname, "/personas", "/personas/new", "/chats", "/search", "/settings", "/settings/appearance", "/settings/privacy", "/settings/backup", "/settings/about"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), path).toBeLessThanOrEqual(0);
  }
});

test("from the first page to somebody ready-made, and back by the search", async ({ page }, info) => {
  await begin(page, "/");
  await page.getByRole("button", { name: /^Ilse/ }).click();
  await expect(page.getByRole("img", { name: "Portrait of Ilse" })).toHaveJSProperty("naturalWidth", 480);
  await page.getByRole("button", { name: "Create Ilse" }).click();
  await expect(page.getByRole("button", { name: "Delete persona" })).toBeVisible();
  const field = page.getByRole("combobox", { name: "Search" });
  if (info.project.name === "phone") {
    await page.getByRole("link", { name: "Back", exact: true }).click();
    await page.getByRole("link", { name: "Search" }).click();
    await field.fill("adverbs");
    await page.getByRole("option", { name: /Ilse/ }).click();
    await expect(page.getByRole("heading", { name: "Ilse", level: 1 })).toBeVisible();
    // Where it came from, not the gallery.
    await page.getByRole("link", { name: "Back", exact: true }).click();
    await expect(field).toBeVisible();
  } else {
    await page.goto("/settings/you");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.keyboard.press("Control+p");
    await expect(field).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(field).toHaveCount(0);
    await page.getByRole("button", { name: "Search" }).click();
    await field.fill("adverbs");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { name: "Ilse", level: 1 })).toBeVisible();
  }
});

/** Sets a lock and gives the recovery key. */
async function lock(page: Page, passphrase: string): Promise<string> {
  await page.goto("/settings/privacy");
  await page.getByRole("button", { name: "Set up a lock" }).click();
  await page.getByLabel("New passphrase").fill(passphrase);
  await page.getByLabel("Once more").fill(passphrase);
  await page.getByRole("button", { name: "Next" }).click();
  const key = await page.getByTestId("recovery-key").innerText();
  await page.getByRole("button", { name: "I have saved it" }).click();
  await expect(page.getByRole("button", { name: "Remove lock" })).toBeVisible();
  return key;
}

async function open(page: Page, typed: string): Promise<void> {
  await page.getByLabel("Passphrase or recovery key").fill(typed);
  await page.getByRole("button", { name: "Open", exact: true }).click();
}

test("the lock keeps everybody out who has neither passphrase nor recovery key", async ({ page, context }) => {
  await make(page, "Zebulonia");
  const other = await context.newPage();
  await other.goto("/personas");
  const worker = page.waitForResponse(/kdfWorker-/);
  const key = await lock(page, "four grey herons");
  // This script alone may compile WebAssembly, and it reaches nothing.
  if (process.env.BASE_URL) expect((await worker).headers()["content-security-policy"]).toMatch(/^default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; base/);
  // The other tab locks with it.
  await expect(other.getByRole("heading", { name: "Chatsuki is locked" })).toBeVisible();
  await other.close();
  await page.goto("/personas");
  await expect(page.getByRole("heading", { name: "Chatsuki is locked" })).toBeVisible();
  await expect(page.getByText("Zebulonia")).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await open(page, "four grey hens");
  await expect(page.getByRole("alert")).toHaveText("This doesn't open it. Check for typing mistakes.");
  await open(page, "four grey herons");
  await expect(page.getByRole("main").getByText("Zebulonia")).toBeVisible();

  // Who comes in by the recovery key chooses a new passphrase, and the used key is done with.
  await page.reload();
  await open(page, key);
  await expect(page.getByRole("heading", { name: "Choose a new passphrase" })).toBeVisible();
  await page.getByLabel("New passphrase").fill("two red foxes");
  await page.getByLabel("Once more").fill("two red foxes");
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "I have saved it" }).click();
  await expect(page.getByRole("main").getByText("Zebulonia")).toBeVisible();
  await page.reload();
  await open(page, key);
  await expect(page.getByRole("alert")).toBeVisible();
  await open(page, "two red foxes");
  await expect(page.getByRole("main").getByText("Zebulonia")).toBeVisible();
});

test("locking by hand keeps the persona that was being made", async ({ page }, info) => {
  await begin(page, "/personas");
  await lock(page, "four grey herons");
  if (info.project.name === "phone") {
    await page.getByRole("link", { name: "Back", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Settings", level: 1 })).toBeVisible();
    await page.getByRole("link", { name: "Back", exact: true }).click();
  }
  await page.getByRole("link", { name: "New persona" }).first().click();
  await page.getByLabel("Name", { exact: true }).fill("Mar");
  if (!(await page.getByRole("link", { name: "Settings" }).isVisible())) await page.getByRole("link", { name: "Back", exact: true }).click();
  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByRole("button", { name: "Lock now" }).click();
  await expect(page.getByRole("heading", { name: "Chatsuki is locked" })).toBeVisible();
  await page.goto("/personas/new");
  await open(page, "four grey herons");
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue("Mar");
});

test("a backup brings everything back after it was all deleted", async ({ page }) => {
  await begin(page, "/personas/new");
  await page.getByLabel("Name", { exact: true }).fill("Marek");
  await page.getByTestId("portrait").setInputFiles(join(import.meta.dirname, "portrait.png"));
  await expect(page.getByRole("img", { name: "Portrait of Marek" })).toBeVisible();
  await page.getByRole("button", { name: "Create Marek" }).click();
  await expect(page.getByRole("button", { name: "Delete persona" })).toBeVisible();
  await page.goto("/settings/backup");
  await page.getByRole("button", { name: "Save backup" }).click();
  await page.getByLabel("New passphrase").fill("six blue doors");
  await page.getByLabel("Once more").fill("six blue doors");
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Save backup" }).click()]);
  expect(file.suggestedFilename()).toMatch(/^chatsuki-\d{4}-\d\d-\d\d\.chatsuki$/);
  await expect(page.getByText(/Last backup:/)).toBeVisible();
  const path = await file.path();

  await page.goto("/settings/privacy");
  await page.getByRole("button", { name: "Delete everything" }).click();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await page.getByRole("button", { name: "I already use Chatsuki" }).click();
  await page.getByTestId("backup").setInputFiles(join(import.meta.dirname, "portrait.png"));
  await open(page, "six blue doors");
  await expect(page.getByRole("alert")).toContainText("not a whole backup");
  await page.getByTestId("backup").setInputFiles(path);
  await open(page, "six blue doors");
  await page.getByRole("button", { name: "Restore", exact: true }).click();
  await page.getByRole("main").getByText("Marek").click();
  await expect(page.getByRole("img", { name: "Portrait of Marek" })).toHaveJSProperty("naturalWidth", 819);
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
  expect((await request.get("/")).headers()["content-security-policy"]).not.toContain("wasm");
  expect((await request.get("/assets/none.js")).status()).toBe(404);
  expect((await request.get("/.well-known/security.txt")).ok()).toBe(true);
});
