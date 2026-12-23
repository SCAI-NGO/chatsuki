// SPDX-License-Identifier: AGPL-3.0-or-later
// With a real Hestia: two people with two devices each. HESTIA_DIR is a checkout of it after `pnpm install` and `pnpm build`, at
// the commit in web/vendor/HESTIA_COMMIT, and the Chatsuki at BASE_URL has HESTIA_URL as its CHATSUKI_HESTIA.
import { type Browser, type BrowserContext, expect, type Page, test } from "@playwright/test";
import { type ChildProcess, spawn } from "node:child_process";
import { createServer, request, type Server } from "node:http";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import decodeQR from "qr/decode.js";
import { modelServer } from "./modelServer";

const { HESTIA_DIR, HESTIA_URL = "http://localhost:8790", BASE_URL = "" } = process.env;
const passphrase = "a synthetic passphrase";

let data: string;
const programs: ChildProcess[] = [];
let front: Server;
let output = "";
const contexts: BrowserContext[] = [];
const problems: string[] = [];
/** The device whose access was ended. The browser notes each refusal of the server, which is what is wanted there. */
let lost: Page | undefined;

test.skip(!HESTIA_DIR, "needs HESTIA_DIR");

test.beforeAll(async () => {
  data = mkdtempSync(join(tmpdir(), "chatsuki-hestia-"));
  const port = Number(new URL(HESTIA_URL).port);
  const run = (folder: string, env: Record<string, string>, ...options: string[]) => {
    const program = spawn("bun", [...options, "src/main.ts"], { cwd: join(HESTIA_DIR!, "apps", folder), env: { PATH: process.env.PATH, ...env }, stdio: ["ignore", "pipe", "pipe"] });
    for (const stream of [program.stdout, program.stderr]) stream.on("data", (chunk) => (output += chunk));
    programs.push(program);
  };
  run("core", { HESTIA_PUBLIC_URL: HESTIA_URL, HESTIA_PORT: String(port + 1), HESTIA_DATA_DIR: data, HESTIA_GROUP: "on", HESTIA_APP_URL: BASE_URL });
  // Its internet is one address, https://api.synthetic.example, which leads to this computer.
  run("proxy", { HESTIA_CORE_URL: `http://127.0.0.1:${port + 1}`, HESTIA_PORT: String(port + 2) }, "--preload", join(HESTIA_DIR!, "e2e/internet.ts"));
  // One address for both, as Hestia's own web server arranges it.
  front = createServer((incoming, outgoing) => {
    const { method, headers, url: path } = incoming;
    const onward = request({ host: "127.0.0.1", port: path === "/api/v1/proxy" ? port + 2 : port + 1, method, headers, path }, (answer) => {
      outgoing.writeHead(answer.statusCode!, answer.headers);
      outgoing.flushHeaders();
      answer.pipe(outgoing).on("error", () => {});
    });
    onward.on("error", () => outgoing.destroy());
    outgoing.on("close", () => onward.destroy());
    incoming.pipe(onward);
  });
  await new Promise<void>((done) => front.listen(port, "localhost", done));
  await expect.poll(() => /^Setup token: .+\n/m.test(output) && output.includes("hestia-proxy listening"), { message: "Hestia starts" }).toBe(true);
});
test.afterAll(async () => {
  await Promise.all(contexts.map((c) => c.close()));
  for (const program of programs) program.kill("SIGKILL");
  front?.closeAllConnections();
  front?.close();
  if (data) rmSync(data, { recursive: true, force: true });
});

/** A browser of its own, watched for errors and for requests to anywhere else. */
async function device(browser: Browser): Promise<Page> {
  const context = await browser.newContext({ baseURL: BASE_URL, locale: "en-GB" });
  contexts.push(context);
  const page = await context.newPage();
  context.on("console", (m) => m.type() === "error" && !(page === lost && /status of 40[01]/.test(m.text())) && problems.push(m.text()));
  context.on("weberror", (e) => problems.push(String(e.error())));
  context.on("request", (r) => {
    if (![BASE_URL, HESTIA_URL].some((known) => r.url().startsWith(`${known}/`)) && !/^(blob|data):/.test(r.url())) problems.push(`asked ${r.url()}`);
  });
  return page;
}

const heading = (page: Page, name: string) => expect(page.getByRole("heading", { name })).toBeFocused();
async function account(page: Page, name: string, password: string, token?: string): Promise<void> {
  await heading(page, "Create your account");
  if (token) await page.getByLabel("Setup token").fill(token);
  await page.getByLabel("Username").fill(name);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByLabel("Password again").fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await heading(page, "You are signed in");
}

async function adult(page: Page): Promise<void> {
  await page.getByRole("button", { name: "I'm 18 or over" }).click();
  // Kept before the page is left.
  await page.waitForTimeout(200);
}
const upToDate = (page: Page) => expect(page.getByText("Everything is up to date.")).toBeVisible();
async function make(page: Page, name: string): Promise<void> {
  await page.goto("/personas/new");
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByRole("button", { name: `Create ${name}` }).click();
  await expect(page.getByRole("button", { name: "Delete persona" })).toBeVisible();
}
async function choosePassphrase(page: Page): Promise<void> {
  await page.getByLabel("New passphrase").fill(passphrase);
  await page.getByLabel("Once more").fill(passphrase);
  await page.getByRole("button", { name: "Next" }).click();
}
async function unlock(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await page.getByLabel("Passphrase or recovery key").fill(passphrase);
  await page.getByRole("button", { name: "Open" }).click();
}

/** The first device of somebody who is signed in to Hestia in this browser. Gives the recovery key. */
async function connectFirst(page: Page): Promise<string> {
  await page.goto("/settings/devices");
  await page.getByRole("button", { name: "Sign in" }).click();
  await heading(page, "Let this app in?");
  await page.getByRole("button", { name: "Allow" }).click();
  await choosePassphrase(page);
  const key = (await page.getByTestId("recovery-key").textContent())!;
  await page.getByRole("button", { name: "I have saved it" }).click();
  await upToDate(page);
  return key;
}

/** What a camera would read. */
async function scan(page: Page): Promise<string> {
  await page.getByRole("button", { name: "Show QR code" }).click();
  const code = page.getByRole("img", { name: "QR code for the other device" });
  await expect(code).toBeVisible();
  // From the picture on the screen, as what the page draws may still look like nothing.
  const image = await page.evaluate(async (png) => {
    const picture = await createImageBitmap(new Blob([Uint8Array.from(atob(png), (c) => c.charCodeAt(0))]));
    const { width, height } = picture;
    const canvas = new OffscreenCanvas(width, height).getContext("2d")!;
    canvas.drawImage(picture, 0, 0);
    return { width, height, data: [...canvas.getImageData(0, 0, width, height).data] };
  }, (await code.screenshot()).toString("base64"));
  return decodeQR({ ...image, data: Uint8Array.from(image.data) });
}

async function joinWith(page: Page, link: string, name: string, password: string): Promise<void> {
  await page.goto(link);
  await adult(page);
  // The code is in no address any more, where the browser's history would keep it.
  expect(page.url()).toBe(`${BASE_URL}/settings/devices`);
  await expect(page.getByText("Your other device lets this one in.")).toBeVisible();
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByLabel("Username").fill(name);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await heading(page, "Let this app in?");
  await page.getByRole("button", { name: "Allow" }).click();
  await choosePassphrase(page);
  await upToDate(page);
}

/** Where `text` stands readable: in the server's files or in what it says. */
function readable(text: string): string[] {
  const forms = [Buffer.from(text), Buffer.from(text, "utf16le"), ...[0, 1, 2].map((shift) => Buffer.from(Buffer.concat([Buffer.alloc(shift), Buffer.from(text)]).toString("base64").replace(/=+$/, "").slice(shift && shift + 1, -1)))];
  const files = readdirSync(data, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name));
  return [...files.map((f) => [f, readFileSync(f)] as const), ["output", Buffer.from(output)] as const].filter(([, content]) => forms.some((f) => content.includes(f))).map(([place]) => place);
}

test("two people, two devices each, on one server that can read nothing", async ({ browser }) => {
  test.setTimeout(240_000);

  // The first person sets up the server and connects what is on the laptop already.
  const laptop = await device(browser);
  await laptop.goto(HESTIA_URL);
  await account(laptop, "synthetic", "synthetic password one", /^Setup token: (.+)\n/m.exec(output)![1]);
  await laptop.goto("/");
  await adult(laptop);
  await make(laptop, "Quillwort");
  const recovery = await connectFirst(laptop);

  // A phone comes in by the QR code, and has everything.
  const link = await scan(laptop);
  const phone = await device(browser);
  await joinWith(phone, link, "synthetic", "synthetic password one");
  await expect(laptop.getByText("The other device has used the code.")).toBeVisible();
  await phone.goto("/personas");
  await phone.getByLabel("Passphrase or recovery key").fill(passphrase);
  await phone.getByRole("button", { name: "Open" }).click();
  await expect(phone.getByRole("main").getByText("Quillwort")).toBeVisible();

  // What one changes arrives at the other without anybody asking for it.
  await unlock(laptop, "/personas");
  await phone.getByRole("main").getByText("Quillwort").click();
  await phone.getByLabel("Name", { exact: true }).fill("Quillwort the Younger");
  await expect(laptop.getByRole("main").getByText("Quillwort the Younger")).toBeVisible();

  // A service that lets no web pages in is asked by the server, once its address is allowed there.
  const shut = await modelServer({ lets: false });
  const service = shut.address.replace("localhost", "https://api.synthetic.example");
  await laptop.goto("/settings/models");
  await laptop.getByLabel("Passphrase or recovery key").fill(passphrase);
  await laptop.getByRole("button", { name: "Open" }).click();
  await laptop.getByLabel("Address").fill(service);
  const through = laptop.getByRole("radio", { name: new URL(HESTIA_URL).host });
  await expect(through).toHaveAccessibleDescription(/can read it/);
  await through.check();
  await laptop.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(laptop.getByRole("alert")).toContainText("This address isn't allowed yet.");
  await laptop.getByRole("link", { name: new URL(HESTIA_URL).host }).click();
  const allowing = await laptop.context().waitForEvent("page");
  await allowing.getByRole("button", { name: `Allow ${service}` }).click();
  await expect(allowing.getByRole("button", { name: `Remove ${service}` })).toBeVisible();
  await allowing.close();
  await laptop.getByRole("button", { name: "Connect", exact: true }).click();
  await laptop.getByRole("radio", { name: /tiny-moon/ }).check();
  await laptop.goto("/personas");
  await laptop.getByLabel("Passphrase or recovery key").fill(passphrase);
  await laptop.getByRole("button", { name: "Open" }).click();
  await laptop.getByRole("main").getByText("Quillwort").first().click();
  await laptop.getByRole("link", { name: /chat/i }).first().click();
  await laptop.getByRole("textbox").last().fill("What about the pier?");
  await laptop.keyboard.press("Enter");
  await expect(laptop.getByText("keeper says: What about the pier?")).toBeVisible();
  expect(shut.asked.length).toBeGreaterThan(0);

  // The second person is invited, has an account of their own, and sees nothing of the first.
  await laptop.goto(HESTIA_URL);
  await laptop.getByRole("link", { name: "People" }).click();
  await laptop.getByRole("button", { name: "Invite someone" }).click();
  await laptop.getByLabel("Your own password").fill("synthetic password one");
  await laptop.getByRole("button", { name: "Make a link" }).click();
  await expect(laptop.locator("code")).toContainText("/join#");
  const invitation = (await laptop.locator("code").textContent())!;
  const tablet = await device(browser);
  await tablet.goto(invitation);
  await account(tablet, "robin", "synthetic password two");
  await tablet.goto("/");
  await adult(tablet);
  await make(tablet, "Marmalade");
  const theirs = await connectFirst(tablet);
  expect(theirs).not.toBe(recovery);
  const desktop = await device(browser);
  await joinWith(desktop, await scan(tablet), "robin", "synthetic password two");
  await unlock(desktop, "/personas");
  await expect(desktop.getByRole("main").getByText("Marmalade")).toBeVisible();
  await expect(desktop.getByRole("main").getByText("Quillwort")).toHaveCount(0);
  await unlock(laptop, "/personas");
  await expect(laptop.getByRole("main").getByText("Quillwort the Younger")).toBeVisible();
  await expect(laptop.getByRole("main").getByText("Marmalade")).toHaveCount(0);

  // The phone is lost.
  await unlock(phone, "/settings/devices");
  await upToDate(phone);
  lost = phone;
  await unlock(laptop, "/settings/devices");
  await laptop.getByRole("button", { name: "Sign out all others" }).click();
  await laptop.getByLabel("Current passphrase").fill(passphrase);
  await laptop.getByRole("button", { name: "Sign out all others" }).click();
  const fresh = (await laptop.getByTestId("recovery-key").textContent())!;
  expect(fresh).not.toBe(recovery);
  await laptop.getByRole("button", { name: "I have saved it" }).click();
  await upToDate(laptop);
  await expect(phone.getByText("This device is signed out.")).toBeVisible({ timeout: 40_000 });

  // Whoever has it signs in with another account: nothing of the one gets to the other.
  await phone.getByRole("button", { name: "Sign in again" }).click();
  await phone.getByLabel("Username").fill("robin");
  await phone.getByLabel("Password").fill("synthetic password two");
  await phone.getByRole("button", { name: "Sign in" }).click();
  await heading(phone, "Let this app in?");
  await phone.getByRole("button", { name: "Allow" }).click();
  await phone.getByLabel("Passphrase or recovery key").fill(passphrase);
  await phone.getByRole("button", { name: "Open" }).click();
  await expect(phone.getByText("That was another account than the one this device belongs to.")).toBeVisible();
  await unlock(tablet, "/personas");
  await expect(tablet.getByRole("main").getByText("Marmalade")).toBeVisible();
  await expect(tablet.getByRole("main").getByText("Quillwort")).toHaveCount(0);

  // What lets a device in at the server is sealed on it like everything else.
  const kept = await laptop.evaluate(async () => {
    const found = [JSON.stringify({ ...localStorage, ...sessionStorage })];
    const text = (v: unknown): string => (v instanceof ArrayBuffer || ArrayBuffer.isView(v) ? new TextDecoder().decode(v) : v && typeof v === "object" ? Object.entries(v).map(([k, x]) => k + text(x)).join(" ") : String(v));
    for (const { name } of await indexedDB.databases()) {
      const db = await new Promise<IDBDatabase>((done) => Object.assign(indexedDB.open(name!), { onsuccess: (e: Event) => done((e.target as IDBOpenDBRequest).result) }));
      for (const store of db.objectStoreNames) found.push(...(await new Promise<unknown[]>((done) => Object.assign(db.transaction(store).objectStore(store).getAll(), { onsuccess: (e: Event) => done((e.target as IDBRequest).result) }))).map(text));
      db.close();
    }
    return found.join("\n");
  });
  expect(kept).toContain("device");
  expect(kept).not.toMatch(/token|hestia|localhost/i);

  // The new recovery key opens the lock of the device that made it.
  await laptop.goto("/personas");
  await laptop.getByLabel("Passphrase or recovery key").fill(fresh);
  await laptop.getByRole("button", { name: "Open" }).click();
  await expect(laptop.getByRole("heading", { name: "Choose a new passphrase" })).toBeVisible();
  await expect(laptop.getByText("Your recovery key stays as it is")).toBeVisible();
  await choosePassphrase(laptop);
  await expect(laptop.getByRole("main").getByText("Quillwort the Younger")).toBeVisible();

  for (const text of ["Quillwort", "Marmalade", passphrase, recovery, theirs, fresh, link.split("#")[1]!]) expect(readable(text), text).toEqual([]);
  expect(problems).toEqual([]);
  // Not before: the laptop asks it again whenever it opens.
  shut.close();
});
