// SPDX-License-Identifier: AGPL-3.0-or-later
import { chromium, expect, type Page } from "@playwright/test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { begin, connect, connected, field, kept, make, test } from "./base";
import { modelServer } from "./modelServer";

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

test("the browser writes nothing readable to its own files either: history, sessions, saved forms", async ({ baseURL, locale, models }, info) => {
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
  await writeNote(page, "Bergamot", "Cardamom in the attic");
  await connect(page, models);
  await page.goto("/chats/new");
  await field(page).fill("Elderflower ahoy");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByRole("heading", { name: "Lamps by the sea" })).toBeVisible();
  await field(page).fill("Gooseberries never sent");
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
  for (const word of ["Zebulonia", "Quillworts", "Marmalade", "Tangerine", "Persimmon", "Fogmoor", "Bergamot", "Cardamom", "Elderflower", "Lamps by", "barnacle", "Foghorns", "Gooseberries", "tiny-moon"]) expect(holding(word), word).toEqual([]);
});

test("a chat: written, answered, named, found and still there after a reload", async ({ page, models }, info) => {
  await make(page, "Marisol");
  // Without a model the chat says what to do, in its place.
  await page.getByRole("link", { name: "Chat", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Connect a model first" })).toBeVisible();
  connected.add(models.address);
  await page.getByLabel("Address").fill(models.address);
  await page.getByRole("button", { name: "Connect" }).click();
  models.slow(150);
  await field(page).fill("Which lamp?");
  if (info.project.name === "phone") await page.getByRole("button", { name: "Send" }).click();
  else await field(page).press("Enter");
  // It appears word by word, and can be stopped as long as it does.
  await expect(page.getByRole("button", { name: "Stop" })).toBeVisible();
  await expect(page.getByText("The barnacle keeper says: Which lamp?")).toBeVisible();
  await expect(page.locator("strong", { hasText: "barnacle" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Lamps by the sea" })).toBeVisible();
  expect(models.asked[0]!.messages[1]!.content).toMatch(/^<sent>.*<\/sent>\nWhich lamp\?$/);
  await expect(page).toHaveURL(/\/chats\/[\w-]{36}$/);
  await page.getByRole("button", { name: "Thoughts" }).click();
  await expect(page.getByText("Foghorns")).toBeVisible();
  // The model was checked meanwhile.
  await page.getByRole("button", { name: /^Model: tiny-moon/ }).click();
  await page.getByText("Off", { exact: true }).click();
  await page.getByRole("button", { name: /^Model: tiny-moon/ }).click();
  await page.reload();
  models.slow(0);
  await field(page).fill("And the other?");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("The barnacle keeper says: And the other?")).toBeVisible();
  expect(models.asked.at(-1)).toMatchObject({ think: false });
  await page.goto("/chats");
  await expect(page.getByRole("main").getByRole("link", { name: /Lamps by the sea/ })).toBeVisible();
  await page.goto("/search");
  await page.getByRole("combobox", { name: "Search" }).fill("other? keeper");
  await page.getByRole("option", { name: /Lamps by the sea/ }).click();
  await expect(page.getByText("The barnacle keeper says: And the other?")).toBeInViewport();
});

const ask = async (page: Page, words: string) => {
  await field(page).fill(words);
  await page.getByRole("button", { name: "Send" }).click();
};

test("files and notes go along with a message", async ({ page, models }) => {
  await make(page, "Marisol");
  await connect(page, models);
  await writeNote(page, "Harbour", "The pier is green.");
  await page.goto("/chats/new");
  await page.getByRole("button", { name: "Add a file or a note" }).click();
  await page.getByTestId("attach").setInputFiles([{ name: "lamps.csv", mimeType: "text/csv", buffer: Buffer.from("lamp,oil\nred,3") }, { name: "portrait.png", mimeType: "image/png", buffer: readFileSync(join(import.meta.dirname, "portrait.png")) }]);
  await expect(page.getByRole("alert")).toHaveText("portrait.png isn't text. Only text can be added so far.");
  await page.getByRole("button", { name: "Add a file or a note" }).click();
  await page.getByRole("button", { name: /^Harbour/ }).click();
  await expect(page.getByRole("alert")).toHaveCount(0);
  // Not sent yet, and still there.
  await page.waitForTimeout(1300);
  await page.reload();
  await expect(page.getByRole("button", { name: "Harbour.md", exact: true })).toBeVisible();
  await ask(page, "What is in them?");
  await expect(page.getByText("The barnacle keeper says: What is in them?")).toBeVisible();
  const sent = models.asked.find((a) => a.messages.at(-1)!.content.includes("What is in them?"))!.messages.at(-1)!.content;
  expect(sent).toContain("Attachment: lamps.csv\n```\nlamp,oil\nred,3\n```");
  expect(sent).toContain("The pier is green.");
  await page.getByRole("button", { name: "lamps.csv", exact: true }).click();
  await expect(page.getByText("red,3")).toBeVisible();
});

test("code has colours and becomes a file, formulas are drawn", async ({ page, models }) => {
  await make(page, "Marisol");
  await connect(page, models);
  await page.goto("/chats/new");
  models.say(["Look:", "", "```python", "def lamp(n):", '    return "red" * n', "```", "", "It costs $5 or $6.", "", "$$\\sqrt{x^2 + \\vec{y}} = \\begin{pmatrix} 1 & 2 \\\\ 3 & 4 \\end{pmatrix}$$", "", "And \\(\\frac{a}{b}\\), but \\(\\nonsense{\\)."].join("\n"));
  await ask(page, "Show me");
  await expect(page.locator(".hljs-keyword").first()).toHaveText("def");
  const colour = (at: string) => page.locator(at).first().evaluate((e) => getComputedStyle(e).color);
  expect(await colour(".hljs-keyword")).not.toBe(await colour(".code-block code"));
  await expect(page.locator(".katex-display .katex")).toBeVisible();
  await expect(page.locator(".katex")).toHaveCount(2);
  // The formula's parts are where they belong: the numerator above the denominator.
  const [a, b] = await Promise.all(["a", "b"].map((l) => page.locator(".katex-html .mfrac .mathnormal", { hasText: l }).boundingBox()));
  expect(a!.y).toBeLessThan(b!.y - 4);
  await expect(page.getByText("It costs $5 or $6.")).toBeVisible();
  const saving = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save as a file" }).click();
  const file = await saving;
  expect(file.suggestedFilename()).toMatch(/\.py$/);
  expect(readFileSync(await file.path(), "utf8")).toContain('return "red" * n');
});

test("a message is marked, found again, taken along and written down", async ({ page, models }) => {
  await make(page, "Marisol");
  await connect(page, models);
  await writeNote(page, "Harbour", "Green.");
  await page.goto("/chats/new");
  for (const words of ["One", "Two", "Three"]) {
    await ask(page, words);
    await expect(page.getByText(`The barnacle keeper says: ${words}`)).toBeVisible();
  }
  const first = page.getByRole("article").filter({ hasText: "says: One" });
  await first.getByRole("button", { name: "Bookmark", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Lamps by the sea" })).toBeVisible();
  await page.waitForTimeout(200);
  await page.goto("/chats");
  await page.getByRole("link", { name: "Bookmarks" }).click();
  await page.getByRole("button", { name: /^Rename: The barnacle/ }).click();
  await page.keyboard.type("Of lamps");
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: /^Of lamps/ }).click();
  await expect(first).toBeInViewport();
  // From the chat's own list as well, and what the user wrote.
  await page.getByRole("button", { name: /^Lamps by the sea/ }).click();
  await expect(page.getByRole("button", { name: /^Of lamps/ })).toBeVisible();
  await page.getByRole("button", { name: /^What you wrote/ }).click();
  await page.getByRole("button", { name: /^Three/ }).click();
  await expect(page.getByText("says: Three")).toBeInViewport();
  await first.getByRole("button", { name: "More" }).click();
  await first.getByRole("button", { name: "Save as a note" }).click();
  await first.getByRole("button", { name: "Fogmoor" }).click();
  await expect(first.getByRole("link", { name: /^Saved in Fogmoor/ })).toBeVisible();
  await first.getByRole("button", { name: "New chat from here" }).click();
  await expect(page.getByRole("heading", { name: "Lamps by the sea (2)" })).toBeVisible();
  await expect(page.getByText("says: Two")).toHaveCount(0);
  await ask(page, "Four");
  await expect(page.getByText("says: Four")).toBeVisible();
  await page.getByRole("button", { name: /^Lamps by the sea \(2\)/ }).click();
  const saving = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save as Markdown" }).click();
  const file = await saving;
  expect(file.suggestedFilename()).toMatch(/^lamps-by-the-sea-2-\d{4}-\d\d-\d\d\.md$/);
  expect(readFileSync(await file.path(), "utf8")).toMatch(/One[\s\S]*Four/);
});

test("another answer and another question stand beside the first", async ({ page, models }) => {
  await make(page, "Marisol");
  await connect(page, models);
  await page.goto("/chats/new");
  await field(page).fill("One");
  await page.getByRole("button", { name: "Send" }).click();
  await page.getByRole("button", { name: "Answer again" }).click();
  await expect(page.getByText("2 of 2")).toBeVisible();
  await page.getByRole("button", { name: "Edit message" }).click();
  await page.getByRole("textbox", { name: "Edit message" }).fill("Two");
  await page.getByRole("button", { name: "Send" }).first().click();
  await expect(page.getByText("The barnacle keeper says: Two")).toBeVisible();
  await page.getByRole("button", { name: "Version before" }).click();
  await expect(page.getByText("The barnacle keeper says: One")).toBeVisible();
});

test("a persona looks up and writes notes, and what it wrote can be undone", async ({ page, models }) => {
  await make(page, "Marisol");
  await connect(page, models);
  await writeNote(page, "Harbour", "The pier burnt down.");
  await page.goto("/chats/new");
  await page.getByRole("button", { name: /New chat/ }).last().click();
  const vaults = page.getByRole("group", { name: /^Access: / });
  await vaults.getByText("Read and write", { exact: true }).click();
  await page.getByRole("button", { name: /New chat/ }).last().click();
  await field(page).fill("What of the pier?");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("Searched for “pier”")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("link", { name: "Added to Harbour" })).toBeVisible();
  await expect(page.getByText(/^The barnacle keeper says: Changed/)).toBeVisible();
  await page.reload();
  await page.getByRole("link", { name: "Added to Harbour" }).click();
  await expect(page.getByText("Rebuilt in autumn.")).toBeVisible();
  await page.goBack();
  await page.getByRole("button", { name: "Undo: Added to Harbour" }).click();
  await expect(page.getByRole("button", { name: /^Undo/ })).toHaveCount(0);
  await page.getByRole("link", { name: "Added to Harbour" }).click();
  await expect(page.getByText("The pier burnt down.")).toBeVisible();
  await expect(page.getByText("Rebuilt in autumn.")).toHaveCount(0);
});

test("a note comes into a chat by itself when its phrase comes up", async ({ page, models }) => {
  await make(page, "Marisol");
  await connect(page, models);
  await writeNote(page, "Lamplighter", "He counts the lamps twice.");
  await page.getByRole("button", { name: "About this note" }).click();
  await page.getByLabel("Trigger phrases").fill("lamplighter");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Remove lamplighter" })).toBeVisible();
  await saved(page);
  await page.goto("/chats/new");
  await page.getByRole("button", { name: /New chat/ }).last().click();
  await page.getByRole("group", { name: /^Access: / }).getByText("Read", { exact: true }).click();
  await page.getByRole("button", { name: /New chat/ }).last().click();
  await field(page).fill("Who is the Lamplighter?");
  await page.getByRole("button", { name: "Send" }).click();
  await page.getByRole("button", { name: "Fogmoor/Lamplighter.md" }).click();
  await expect(page.getByText("Came along by itself because of “lamplighter”.")).toBeVisible();
  await expect(page.getByText("He counts the lamps twice.")).toBeVisible();
  await expect.poll(() => models.asked.some((a) => a.messages.at(-1)!.content.includes("He counts the lamps twice."))).toBe(true);
  await page.getByRole("link", { name: "Open the note" }).click();
  await expect(page.getByRole("heading", { name: "Lamplighter" })).toBeVisible();
});

// With the model itself, as the image has it: in CI the real one of 310 MB.
test("notes are found by what they mean, by hand and by a persona", async ({ page, models }) => {
  test.skip(!process.env.BASE_URL, "only the image has the model");
  test.setTimeout(240_000);
  await make(page, "Marisol");
  await connect(page, models);
  await writeNote(page, "Arrivals", "Three vessels came into the harbour on Tuesday morning.");
  // The vault's own page: /vaults/<vault>/<note> without the note.
  await page.goto(new URL("./", page.url()).pathname.slice(0, -1));
  await writeNoteHere(page, "Kitchen", "Bake the sourdough for forty minutes and let it cool on a rack.");
  const question = "When did the ships arrive?";
  await page.goto("/search");
  const box = page.getByRole("combobox", { name: "Search" });
  await box.fill(question);
  await expect(page.getByRole("option")).toHaveCount(0);
  await page.getByRole("link", { name: "Find notes by meaning, too" }).click();
  await expect(page.getByText(/about 310 MB/)).toBeVisible();
  await page.getByRole("switch", { name: "Find notes by meaning" }).click();
  await expect(page.getByText("Ready. All notes are read.")).toBeVisible({ timeout: 180_000 });
  // From here on the browser has the model itself, and the notes' vectors are kept.
  await page.goto("/search");
  await box.fill(question);
  const near = page.getByRole("option", { name: /Arrivals/ });
  await expect(near).toContainText("Three vessels", { timeout: 60_000 });
  await expect(page.getByRole("option", { name: /Kitchen/ })).toHaveCount(0);
  await near.click();
  await expect(page.getByRole("heading", { name: "Arrivals", level: 1 })).toBeVisible();

  await page.goto("/chats/new");
  await page.getByRole("button", { name: /New chat/ }).last().click();
  await page.getByRole("group", { name: /^Access: / }).first().getByText("Read", { exact: true }).click();
  await page.getByRole("button", { name: /New chat/ }).last().click();
  // The first answer comes after the model was checked, which asks it things of its own.
  await field(page).fill("Hello");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText(/^The barnacle keeper says: /)).toBeVisible({ timeout: 60_000 });
  models.use("search_notes", { words: question });
  await field(page).fill("Any news from the harbour?");
  await page.getByRole("button", { name: "Send" }).click();
  await expect.poll(() => models.asked.some((a) => a.messages.at(-1)!.role === "tool" && a.messages.at(-1)!.content.includes("Arrivals.md: Three vessels")), { timeout: 60_000 }).toBe(true);
});

test("a server that lets no web page in is told how to", async ({ page }) => {
  const shut = await modelServer({ lets: false });
  await begin(page, "/settings/models");
  // The browser itself writes such a refusal to the console.
  page.removeAllListeners("console");
  connected.add(shut.address);
  await page.getByLabel("Address").fill(shut.address);
  await page.getByRole("button", { name: "Connect" }).click();
  await expect(page.getByRole("alert")).toContainText(`OLLAMA_ORIGINS=${new URL(page.url()).origin}`);
  shut.close();
});

test("a service: connected by its key, a model found among many, checked after a tap", async ({ page }) => {
  connected.add("openrouter.ai");
  const asked: { reasoning?: { effort?: string; enabled?: boolean }; provider?: unknown; messages: { content: string }[] }[] = [];
  const names = ["Harbour", "Lantern", "Tide", "Foghorn", "Anchor", "Buoy", "Reef"];
  const data = Array.from({ length: 42 }, (_, n) => ({
    id: `maker/${names[n % 7]!.toLowerCase()}-${n + 1}`,
    name: `Maker: ${names[n % 7]} ${n + 1}`,
    context_length: 262_144,
    architecture: { input_modalities: ["text"], output_modalities: ["text"] },
    pricing: n === 3 ? { prompt: "0", completion: "0" } : { prompt: "0.00000028", completion: "0.0000011" },
    supported_parameters: ["reasoning"],
    reasoning: { mandatory: false, supported_efforts: ["high", "low"], default_effort: "low" },
  }));
  await page.route("https://openrouter.ai/**", async (route) => {
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (!route.request().url().endsWith("/chat/completions")) return route.fulfill({ json: { data }, headers });
    const body = route.request().postDataJSON();
    asked.push(body);
    const delta = { ...(body.reasoning?.enabled !== false && { reasoning: "Foghorns, then." }), content: "A lamp for every ship." };
    return route.fulfill({ body: `: OPENROUTER PROCESSING\n\ndata: ${JSON.stringify({ choices: [{ delta, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`, headers: { ...headers, "content-type": "text/event-stream" } });
  });
  await make(page, "Marisol");
  await page.getByRole("link", { name: "Chat", exact: true }).click();
  await page.getByText("OpenRouter", { exact: true }).click();
  await page.getByLabel("Key", { exact: true }).fill("sk-or-made-up");
  await page.getByRole("button", { name: "Connect" }).click();
  await page.getByRole("searchbox", { name: "Find a model" }).fill("lantern 16");
  await page.getByRole("radio", { name: /Lantern 16/ }).click();
  await ask(page, "Which lamp?");
  await expect(page.getByText("A lamp for every ship.")).toBeVisible();
  // It costs money, so nothing was asked but this.
  expect(asked.filter((a) => a.reasoning)).toEqual([]);
  expect(asked[0]!.provider).toEqual({ zdr: true });
  await page.goto("/settings/models");
  await expect(page.getByText(/about 20K tokens.*about \$0\.018/i)).toBeVisible();
  await page.getByRole("button", { name: "Check it" }).click();
  await expect(page.getByRole("button", { name: "Check again" })).toBeVisible();
  expect(asked.some((a) => a.reasoning?.enabled === false)).toBe(true);
  await page.goto("/chats");
  await page.getByRole("main").getByRole("link", { name: /Marisol/ }).first().click();
  await page.getByRole("button", { name: /^Model: / }).click();
  await page.getByText("High", { exact: true }).click();
  await page.getByRole("button", { name: /^Model: / }).click();
  await ask(page, "And now?");
  await expect(page.getByText("A lamp for every ship.")).toHaveCount(2);
  // Not the last request: that may be the one for the chat's title already, which thinks as little as it can.
  expect(asked.find((a) => JSON.stringify(a.messages.at(-1)).includes("And now?"))!.reasoning).toEqual({ effort: "high" });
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
  for (const path of [new URL(page.url()).pathname, "/personas", "/personas/new", "/chats", "/chats/new", "/chats/bookmarks", "/vaults", "/search", "/settings", "/settings/models", "/settings/voice", "/settings/tools", "/settings/appearance", "/settings/search", "/settings/privacy", "/settings/backup", "/settings/about"]) {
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

/** "Saved" goes again after a moment; `expect` looks too seldom to be sure to see it. */
const saved = (page: Page) => page.getByText("Saved", { exact: true }).waitFor();

/** A vault with one note in it, open to write in. */
async function writeNote(page: Page, title: string, text: string): Promise<void> {
  await page.goto("/vaults");
  await page.getByRole("button", { name: "New vault" }).click();
  await page.getByLabel("Name", { exact: true }).fill("Fogmoor");
  await page.getByRole("button", { name: "Create" }).click();
  await writeNoteHere(page, title, text);
}
async function writeNoteHere(page: Page, title: string, text: string): Promise<void> {
  await page.getByRole("button", { name: "New note" }).first().click();
  await expect(page.getByLabel("Title")).toBeFocused();
  await page.keyboard.type(title);
  await page.getByRole("textbox", { name: "Text" }).click();
  await page.keyboard.type(text, { delay: 20 });
  await saved(page);
}

test("a note is written, read, found and given to a persona", async ({ page }, info) => {
  await make(page, "Ilse");
  await writeNote(page, "Piers", "# The third pier\n\n- burnt down\nin spring");
  const source = page.getByRole("textbox", { name: "Text" });
  // The list went on by itself, and the bar's bold is one step of the undo.
  await expect(source).toContainText("- in spring");
  await page.keyboard.press("Shift+Home");
  await page.getByRole("button", { name: "Bold" }).click();
  await expect(source).toContainText("**in spring**");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(source).not.toContainText("**");
  await page.getByRole("button", { name: "Redo" }).click();
  // CodeMirror's own styles are there, in spite of the server's policy.
  await expect(page.locator(".cm-scroller")).toHaveCSS("display", "flex");
  await page.getByRole("button", { name: "Read" }).click();
  await expect(page.getByRole("heading", { name: "The third pier" })).toBeVisible();
  await expect(page.getByRole("listitem").filter({ hasText: "in spring" }).locator("strong")).toBeVisible();
  await saved(page);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Piers", level: 1 })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

  await page.goto("/search");
  await page.getByRole("combobox", { name: "Search" }).fill("burnt");
  await page.getByRole("option", { name: /Piers/ }).click();
  await expect(page.getByRole("heading", { name: "The third pier" })).toBeVisible();

  if (info.project.name === "phone") {
    await page.getByRole("link", { name: "Back", exact: true }).click();
    await page.goto("/personas");
    await page.getByRole("main").getByText("Ilse").click();
  } else await page.getByRole("link", { name: "Ilse" }).click();
  const access = page.getByRole("group", { name: "Access: Fogmoor" });
  await access.getByText("Read", { exact: true }).click();
  await saved(page);
  await page.reload();
  await expect(access.getByRole("radio", { name: "Read", exact: true })).toBeChecked();
});

test("a note open in two tabs is the same in both", async ({ page, context }) => {
  await begin(page, "/vaults");
  await writeNote(page, "Piers", "one");
  const other = await context.newPage();
  await other.goto(new URL(page.url()).pathname);
  await other.getByRole("button", { name: "Write" }).click();
  await page.keyboard.type(" two");
  await expect(other.getByRole("textbox", { name: "Text" })).toHaveText("one two");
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

/** A device that has passkeys with the PRF extension, and somebody who allows whatever it asks. */
async function withPasskeys(page: Page, hasPrf = true) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  const { authenticatorId } = await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: { protocol: "ctap2", ctap2Version: "ctap2_1", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf },
  });
  return { allow: (isUserVerified: boolean) => cdp.send("WebAuthn.setUserVerified", { authenticatorId, isUserVerified }) };
}

test("a passkey opens the app, until the lock changes and again once it is confirmed", async ({ page }) => {
  const { allow } = await withPasskeys(page);
  await make(page, "Zebulonia");
  await page.goto("/settings/privacy");
  // Without a lock it can't be had, and the page says why.
  await expect(page.getByRole("button", { name: "Add a passkey" })).toBeDisabled();
  await expect(page.getByText("Set up a lock first.")).toBeVisible();
  await lock(page, "four grey herons");
  await page.getByRole("button", { name: "Add a passkey" }).click();
  await page.getByLabel("Current passphrase").fill("four grey hens");
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByRole("alert")).toHaveText("This is not the passphrase.");
  await page.getByLabel("Current passphrase").fill("four grey herons");
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Create passkey" }).click();
  await expect(page.getByText(/^Passkey from /)).toBeVisible();

  const locked = page.getByRole("heading", { name: "Chatsuki is locked" });
  const inside = page.getByRole("main").getByText("Zebulonia");
  await page.goto("/personas");
  await expect(locked).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await page.getByRole("button", { name: "Open with passkey" }).click();
  await expect(inside).toBeVisible();
  await page.reload();
  await open(page, "four grey herons");
  await expect(inside).toBeVisible();

  // Another passphrase: confirmed later, it opens nothing until then.
  await page.goto("/settings/privacy");
  await page.getByRole("button", { name: "Open with passkey" }).click();
  await page.getByRole("button", { name: "Change passphrase" }).click();
  await page.getByLabel("Current passphrase").fill("four grey herons");
  await page.getByLabel("New passphrase").fill("two red foxes");
  await page.getByLabel("Once more").fill("two red foxes");
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "I have saved it" }).click();
  await page.getByRole("button", { name: "Later" }).click();
  await expect(page.getByText("Opens nothing until you confirm it, because the lock has changed.")).toBeVisible();
  await page.reload();
  await expect(locked).toBeVisible();
  await expect(page.getByRole("button", { name: "Open with passkey" })).toHaveCount(0);
  await expect(page.getByText(/works again once you confirm it/)).toBeVisible();
  await open(page, "two red foxes");
  await page.getByRole("button", { name: "Confirm passkey" }).click();
  await page.getByLabel("Current passphrase").fill("two red foxes");
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Confirm passkey" }).click();
  await expect(page.getByText(/Opens nothing until/)).toHaveCount(0);
  await page.reload();
  await page.getByRole("button", { name: "Open with passkey" }).click();
  await expect(page.getByText(/^Passkey from /)).toBeVisible();

  // Whoever has the device but isn't its owner gets nothing. (The pretended device takes nobody after that.)
  await page.reload();
  await allow(false);
  await page.getByRole("button", { name: "Open with passkey" }).click();
  await expect(page.getByRole("alert")).toHaveText("The passkey gave no answer. Please try again.");
  await open(page, "two red foxes");

  await page.getByRole("button", { name: /^Remove: Passkey from/ }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Remove", exact: true }).click();
  await expect(page.getByText(/^Passkey from /)).toHaveCount(0);
  await page.reload();
  await expect(locked).toBeVisible();
  await expect(page.getByRole("button", { name: "Open with passkey" })).toHaveCount(0);
});

test("a passkey that can't protect data is refused", async ({ page }) => {
  await withPasskeys(page, false);
  await begin(page, "/settings/privacy");
  await lock(page, "four grey herons");
  await page.getByRole("button", { name: "Add a passkey" }).click();
  await page.getByLabel("Current passphrase").fill("four grey herons");
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Create passkey" }).click();
  await expect(page.getByRole("alert")).toContainText("This passkey can't protect encrypted data.");
  await expect(page.getByText(/^Passkey from /)).toHaveCount(0);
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
  if (!(await page.getByRole("link", { name: /^Settings/ }).isVisible())) await page.getByRole("link", { name: "Back", exact: true }).click();
  await page.getByRole("link", { name: /^Settings/ }).click();
  await page.getByRole("button", { name: "Lock now" }).click();
  await expect(page.getByRole("heading", { name: "Chatsuki is locked" })).toBeVisible();
  await page.goto("/personas/new");
  await open(page, "four grey herons");
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue("Mar");
});

test("what was deleted comes back from the trash with all that belongs to it", async ({ page, models }) => {
  await make(page, "Marek");
  const marek = page.url();
  await connect(page, models);
  await page.goto(marek);
  await page.getByRole("link", { name: "Chat", exact: true }).click();
  await field(page).fill("Which pier?");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByRole("heading", { name: "Lamps by the sea" })).toBeVisible();
  await kept(page, "/chats", (p) => p.getByRole("main").getByRole("link", { name: /Lamps by the sea/ }));
  await page.goto(marek);
  await page.getByRole("button", { name: "Delete persona" }).click();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Personas", level: 1 })).toBeVisible();
  await kept(page, "/settings/trash", (p) => p.getByRole("button", { name: "Bring back: Marek" }));
  await page.goto("/chats");
  await expect(page.getByText("Lamps by the sea")).toHaveCount(0);
  await page.goto("/settings/trash");
  await page.getByRole("button", { name: "Bring back: Marek" }).click();
  await expect(page.getByText("The trash is empty.")).toBeVisible();
  await kept(page, "/chats", (p) => p.getByRole("main").getByRole("link", { name: /Lamps by the sea/ }));
});

test("a backup brings everything back after it was all deleted", async ({ page, models }) => {
  await begin(page, "/personas/new");
  await page.getByLabel("Name", { exact: true }).fill("Marek");
  await page.getByTestId("portrait").setInputFiles(join(import.meta.dirname, "portrait.png"));
  await expect(page.getByRole("img", { name: "Portrait of Marek" })).toBeVisible();
  await page.getByRole("button", { name: "Create Marek" }).click();
  await expect(page.getByRole("button", { name: "Delete persona" })).toBeVisible();
  const marek = page.url();
  await connect(page, models);
  await page.goto(marek);
  await page.getByRole("link", { name: "Chat", exact: true }).click();
  await field(page).fill("Which pier?");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByRole("heading", { name: "Lamps by the sea" })).toBeVisible();
  await kept(page, "/chats", (p) => p.getByRole("main").getByRole("link", { name: /Lamps by the sea/ }));
  await writeNote(page, "Piers", "burnt down");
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
  await page.goto("/search");
  await page.getByRole("combobox", { name: "Search" }).fill("burnt");
  await expect(page.getByRole("option", { name: /Piers/ })).toBeVisible();
  // The chat, and the connection to go on with it.
  await page.goto("/chats");
  await page.getByRole("main").getByRole("link", { name: /Lamps by the sea/ }).click();
  await expect(page.getByText("The barnacle keeper says: Which pier?")).toBeVisible();
  await field(page).fill("And now?");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("The barnacle keeper says: And now?")).toBeVisible();
});

test("an answer that was coming and what was being typed outlast the lock", async ({ page, models }) => {
  await make(page, "Marisol");
  await connect(page, models);
  await lock(page, "four grey herons");
  await page.goto("/chats/new");
  await open(page, "four grey herons");
  models.slow(3000);
  await field(page).fill("One");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("barnacle", { exact: true })).toBeVisible();
  await field(page).fill("Half a tho");
  if (!(await page.getByRole("link", { name: "Settings" }).isVisible())) await page.getByRole("link", { name: "Back", exact: true }).click();
  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByRole("button", { name: "Lock now" }).click();
  await expect(page.getByRole("heading", { name: "Chatsuki is locked" })).toBeVisible();
  await expect(page.getByText("barnacle")).toHaveCount(0);
  await page.goto("/chats");
  await open(page, "four grey herons");
  await page.getByRole("main").getByRole("link", { name: /One/ }).click();
  await expect(page.getByText("barnacle", { exact: true })).toBeVisible();
  await expect(field(page)).toHaveValue("Half a tho");
});

test("chats with an adult persona go out of sight with it", async ({ page, models }) => {
  await make(page, "Marisol");
  await page.getByRole("switch", { name: "Adult persona" }).click();
  await saved(page);
  await connect(page, models);
  await page.goto("/chats/new");
  await field(page).fill("One");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByRole("heading", { name: "Lamps by the sea" })).toBeVisible();
  await page.getByRole("button", { name: "Bookmark", exact: true }).last().click();
  await page.waitForTimeout(200);
  const chat = page.url();
  await page.goto("/settings/privacy");
  await page.getByRole("switch", { name: "Hide private things" }).click();
  for (const path of ["/chats", chat, "/chats/new", "/chats/bookmarks"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    await expect(page.getByText(/Lamps|Marisol|barnacle/), path).toHaveCount(0);
  }
  await page.goto("/search");
  await page.getByRole("combobox", { name: "Search" }).fill("barnacle");
  await expect(page.getByRole("option", { name: /Lamps/ })).toHaveCount(0);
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
  expect((await request.get("/")).headers()["content-security-policy"]).toContain("frame-src 'self';");
  for (const frame of ["page", "diagram"]) {
    const policy = (await request.get(`/frames/${frame}.html`)).headers()["content-security-policy"];
    expect(policy).toContain("sandbox allow-scripts; default-src 'none';");
    expect(policy).not.toContain("connect-src");
  }
  expect((await request.get("/")).headers()["permissions-policy"]).toContain("microphone=(self)");
  expect((await request.get("/assets/none.js")).status()).toBe(404);
  expect((await request.get("/model/none.json")).status()).toBe(404);
  expect((await request.get("/.well-known/security.txt")).ok()).toBe(true);
});
