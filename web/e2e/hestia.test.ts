// SPDX-License-Identifier: AGPL-3.0-or-later
// With a real Hestia: two people with two devices each, and a computer at home. HESTIA_DIR is a checkout of it after `pnpm install` and `pnpm build`, at
// the commit in web/vendor/HESTIA_COMMIT, and the Chatsuki at BASE_URL has HESTIA_URL as its CHATSUKI_HESTIA.
import { type Browser, type BrowserContext, expect, type Page, test } from "@playwright/test";
import { type ChildProcess, spawn } from "node:child_process";
import { createServer, request, type Server } from "node:http";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { connect, type Socket } from "node:net";
import { join } from "node:path";
import decodeQR from "qr/decode.js";
import { modelServer } from "./modelServer";

const { HESTIA_DIR, HESTIA_URL = "http://localhost:8790", BASE_URL = "" } = process.env;
const passphrase = "a synthetic passphrase";

let data: string;
let atHome: string;
/** The pages of the program at home. */
const pages = `http://localhost:${Number(new URL(HESTIA_URL).port) + 4}`;
const programs: ChildProcess[] = [];
let front: Server;
let output = "";
/** What the server passed on between the app and the program at home. */
const passed: Buffer[] = [];
const lines = new Set<Socket>();
const contexts: BrowserContext[] = [];
const problems: string[] = [];
/** The device whose access was ended. The browser notes each refusal of the server, which is what is wanted there. */
let lost: Page | undefined;

test.skip(!HESTIA_DIR, "needs HESTIA_DIR");

test.beforeAll(async () => {
  data = mkdtempSync(join(tmpdir(), "chatsuki-hestia-"));
  atHome = mkdtempSync(join(tmpdir(), "chatsuki-home-"));
  const port = Number(new URL(HESTIA_URL).port);
  const run = (folder: string, env: Record<string, string>, ...options: string[]) => {
    const program = spawn("bun", [...options, "src/main.ts"], { cwd: join(HESTIA_DIR!, "apps", folder), env: { PATH: process.env.PATH, ...env }, stdio: ["ignore", "pipe", "pipe"] });
    for (const stream of [program.stdout, program.stderr]) stream.on("data", (chunk) => (output += chunk));
    programs.push(program);
  };
  run("core", { HESTIA_PUBLIC_URL: HESTIA_URL, HESTIA_PORT: String(port + 1), HESTIA_DATA_DIR: data, HESTIA_GROUP: "on", HESTIA_APP_URL: BASE_URL });
  // Its internet is one address, https://api.synthetic.example, which leads to this computer.
  run("proxy", { HESTIA_CORE_URL: `http://127.0.0.1:${port + 1}`, HESTIA_PORT: String(port + 2) }, "--preload", join(HESTIA_DIR!, "e2e/internet.ts"));
  run("link", { HESTIA_CORE_URL: `http://127.0.0.1:${port + 1}`, HESTIA_PORT: String(port + 3) });
  run("sidecar", { HESTIA_SIDECAR_DATA: atHome, HESTIA_SIDECAR_HTTP: `127.0.0.1:${port + 4}`, HESTIA_SIDECAR_HTTPS: `127.0.0.1:${port + 5}` }, "--preload", join(HESTIA_DIR!, "e2e/internet.ts"));
  // One address for all of the server, as Hestia's own web server arranges it.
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
  // The lines of the apps and of the program at home.
  front.on("upgrade", (incoming, client: Socket, head) => {
    const relay = connect(port + 3, "127.0.0.1", () => {
      const names = incoming.rawHeaders;
      relay.write(`GET ${incoming.url} HTTP/1.1\r\n${names.flatMap((name, i) => (i % 2 ? [] : [`${name}: ${names[i + 1]}\r\n`])).join("")}\r\n`);
      relay.write(head);
      client.pipe(relay).pipe(client);
    });
    relay.on("data", (chunk: Buffer) => passed.push(chunk));
    for (const [one, other] of [[client, relay], [relay, client]] as const) one.on("error", () => other.destroy()).on("close", () => other.destroy());
    lines.add(client);
  });
  await new Promise<void>((done) => front.listen(port, "localhost", done));
  await expect.poll(() => /^Setup token: .+\n/m.test(output) && ["hestia-proxy listening", "hestia-link listening", "\nSetup code: "].every((said) => output.includes(said)), { message: "Hestia starts" }).toBe(true);
});
test.afterAll(async () => {
  await Promise.all(contexts.map((c) => c.close()));
  for (const program of programs) program.kill("SIGKILL");
  for (const line of lines) line.destroy();
  front?.closeAllConnections();
  front?.close();
  for (const folder of [data, atHome]) if (folder) rmSync(folder, { recursive: true, force: true });
});

/** A browser of its own, watched for errors and for requests to anywhere else. */
async function device(browser: Browser): Promise<Page> {
  const context = await browser.newContext({ baseURL: BASE_URL, locale: "en-GB" });
  contexts.push(context);
  const page = await context.newPage();
  context.on("console", (m) => m.type() === "error" && !(page === lost && /status of 40[01]/.test(m.text())) && problems.push(m.text()));
  context.on("weberror", (e) => problems.push(String(e.error())));
  context.on("request", (r) => {
    if (![BASE_URL, HESTIA_URL, HESTIA_URL.replace("http", "ws")].some((known) => r.url().startsWith(`${known}/`)) && !/^(blob|data):/.test(r.url())) problems.push(`asked ${r.url()}`);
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

/** Opens a chat with Quillwort and waits for the model's answer. */
async function ask(page: Page, question: string): Promise<void> {
  await unlock(page, "/personas");
  await page.getByRole("main").getByText("Quillwort").first().click();
  await page.getByRole("link", { name: "Chat", exact: true }).click();
  // By its name: the persona's own page has fields too, and may still be there.
  await page.getByRole("textbox", { name: /^Message Quillwort/ }).fill(question);
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText(`keeper says: ${question}`)).toBeVisible();
}

/** The program at home, as its pages use it. */
async function atProgram() {
  let cookie = "";
  let pass = "";
  const ask = async (path: string, body?: object) => {
    const answer = await fetch(pages + path, { method: body ? "POST" : "GET", headers: { Origin: pages, Cookie: cookie, "X-Hestia-Home-Pass": pass, "Content-Type": "application/json" }, body: body && JSON.stringify(body) });
    if (!answer.ok) throw new Error(`${path}: ${answer.status} ${await answer.text()}`);
    cookie = answer.headers.get("set-cookie")?.split(";")[0] ?? cookie;
    const text = await answer.text();
    const said = text ? JSON.parse(text) : {};
    pass = said.pass ?? pass;
    return said;
  };
  await ask("/api/setup", { code: /^Setup code: (.+)\n/m.exec(output)![1], password: "synthetic horse at home" });
  return ask;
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
  // Listened for before the click: the new page may be faster than what follows it.
  const [allowing] = await Promise.all([laptop.context().waitForEvent("page"), laptop.getByRole("link", { name: new URL(HESTIA_URL).host }).click()]);
  await allowing.getByRole("button", { name: `Allow ${service}` }).click();
  await expect(allowing.getByRole("button", { name: `Remove ${service}` })).toBeVisible();
  await allowing.close();
  await laptop.getByRole("button", { name: "Connect", exact: true }).click();
  await laptop.getByRole("radio", { name: /tiny-moon/ }).check();
  await ask(laptop, "What about the pier?");
  expect(shut.asked.length).toBeGreaterThan(0);

  // Or a computer at home asks it, and then the server reads nothing of it.
  const program = await atProgram();
  await laptop.goto(HESTIA_URL);
  await laptop.getByRole("button", { name: "Add a home link" }).click();
  await laptop.getByLabel("Name of the computer").fill("Attic");
  await laptop.getByRole("button", { name: "Make a code" }).click();
  await program("/api/home", { code: await laptop.getByText(/^hestia-home:/).innerText() });
  const { code } = await program("/api/links", { name: "Chatsuki", services: [] });
  await unlock(laptop, "/settings/devices");
  await laptop.getByLabel("Code from the program at home").fill("hestia-link:nonsense");
  await laptop.getByRole("button", { name: "Link", exact: true }).click();
  await expect(laptop.getByText("This code doesn't fit.")).toBeVisible();
  await laptop.getByLabel("Code from the program at home").fill(code);
  await laptop.getByRole("button", { name: "Link", exact: true }).click();
  await expect(laptop.getByRole("listitem").filter({ hasText: "Attic" })).toContainText("Ready");
  await unlock(laptop, "/settings/models");
  await laptop.getByRole("button", { name: "Settings of this server" }).click();
  const byAttic = laptop.getByRole("radio", { name: "Attic" });
  await expect(byAttic).toHaveAccessibleDescription(/can't read any of it/);
  await byAttic.click();
  await expect(laptop.getByRole("alert")).toContainText("This address isn't allowed yet.");
  const [wanted] = (await program("/api/overview")).links;
  expect(wanted.targets).toMatchObject([{ origin: service, approved: false }]);
  await program("/api/links/targets/approve", { id: wanted.id, origin: service });
  await byAttic.click();
  await expect(byAttic).toBeChecked();
  const before = shut.asked.length;
  passed.length = 0;
  await ask(laptop, "And what of the lighthouse?");
  expect(shut.asked.length).toBeGreaterThan(before);
  const line = Buffer.concat(passed);
  expect(line.length).toBeGreaterThan(0);
  for (const text of ["lighthouse", "synthetic.example", "/api/chat"]) expect(line.includes(text), text).toBe(false);

  // It also reaches what runs there without https and lets no web pages in, once Chatsuki may use it. No address is typed for it.
  const inner = await modelServer({ lets: false });
  await program("/api/services", { name: "Fogbank", address: `http://${inner.address}`, classes: ["llm::ollama"] });
  const { services: known } = await program("/api/overview");
  await program("/api/links/services", { id: wanted.id, services: known.map((s: { id: string }) => s.id) });
  await unlock(laptop, "/settings/devices");
  await expect(laptop.getByRole("listitem").filter({ hasText: "Attic" })).toContainText("Offers: Fogbank");
  await unlock(laptop, "/settings/models");
  await laptop.getByRole("button", { name: "Connect a server" }).click();
  await laptop.getByText("Fogbank · Attic").click();
  passed.length = 0;
  await laptop.getByRole("button", { name: "Connect", exact: true }).click();
  const model = laptop.getByRole("region", { name: "Fogbank · Attic" }).getByRole("radio", { name: /tiny-moon/ });
  await model.click();
  await expect(model).toBeChecked();
  const outside = shut.asked.length;
  await ask(laptop, "Who lit the brazier?");
  expect(inner.asked.length).toBeGreaterThan(0);
  expect(shut.asked.length).toBe(outside);
  const second = Buffer.concat(passed);
  expect(second.length).toBeGreaterThan(0);
  for (const text of ["brazier", "Fogbank", inner.address, "/api/chat"]) expect(second.includes(text), text).toBe(false);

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
  inner.close();
});
