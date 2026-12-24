// SPDX-License-Identifier: AGPL-3.0-or-later
import { createServer, request as ask } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, type Page } from "@playwright/test";
import { begin, connect, connected, field, make, test } from "./base";

/** Until the service worker has the app's files and answers for this page. */
const ready = (page: Page) => expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller?.state), { timeout: 30_000 }).toBe("activated");
const versions = (page: Page) => page.evaluate(async () => (await caches.keys()).filter((n) => n.startsWith("chatsuki-app-")));

/** The server under test behind one that can have a newer version, or go away. */
async function behind(baseURL: string) {
  let next = false;
  const server = createServer((incoming, outgoing) => {
    const { host: _, "accept-encoding": __, "if-none-match": ___, "if-modified-since": ____, ...headers } = incoming.headers;
    const passed = ask(new URL(incoming.url!, baseURL), { method: incoming.method, headers }, (answer) => {
      const parts: Buffer[] = [];
      answer.on("data", (part: Buffer) => parts.push(part));
      answer.on("end", () => {
        let body = Buffer.concat(parts);
        // Another version of the app is another worker.
        if (next && incoming.url === "/sw.js") body = Buffer.from(body.toString().replace(/chatsuki-app-(\w+)/, "chatsuki-app-next"));
        const { "content-length": _, "transfer-encoding": __, ...said } = answer.headers;
        outgoing.writeHead(answer.statusCode!, said).end(body);
      });
    });
    passed.on("error", () => outgoing.destroy());
    incoming.pipe(passed);
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const host = `localhost:${(server.address() as AddressInfo).port}`;
  connected.add(host);
  return {
    address: `http://${host}`,
    release: () => (next = true),
    close() {
      server.closeAllConnections();
      server.close();
    },
  };
}

/** A diagram, and a page a persona wrote. */
async function shown(page: Page): Promise<void> {
  await expect(page.getByRole("img", { name: "Diagram" })).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: "Preview" }).click();
  await expect(page.frameLocator('iframe[title="Preview of this code"]').getByText("Harbour")).toBeVisible();
}

test("Chatsuki opens without a connection, at any of its addresses, with what is in it", async ({ page, context, models }) => {
  await make(page, "Marek");
  const marek = page.url();
  await connect(page, models);
  await page.goto(marek);
  await page.getByRole("link", { name: "Chat", exact: true }).click();
  models.say("The ship left at noon.\n\n```mermaid\nflowchart LR\n  A --> B\n```\n\n```html\n<b>Harbour</b>\n```\n");
  await field(page).fill("When?");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("The ship left at noon.")).toBeVisible();
  await expect(page).toHaveURL(/\/chats\/[\w-]+$/);
  await shown(page);
  await ready(page);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText("The ship left at noon.")).toBeVisible();
  // No service worker answers for a frame without an origin. The browser's own cache does, as the image tells it to.
  if (process.env.BASE_URL) await shown(page);
  // A language nobody has used here, which is a file of its own.
  await page.evaluate(() => localStorage.setItem("chatsuki.language", "de"));
  await page.goto("/settings/about");
  await expect(page.getByText("Chatsuki öffnet sich auch ohne Verbindung")).toBeVisible();
});

test("the kept files come with the server's own headers", async ({ page, baseURL }) => {
  test.skip(!process.env.BASE_URL, "only the image sends them");
  await begin(page, "/personas");
  await ready(page);
  const said = (await page.reload())!;
  expect(said.fromServiceWorker()).toBe(true);
  const script = await page.evaluate(() => document.querySelector("script")!.src);
  for (const path of ["/", new URL(script).pathname, "/frames/page.html"]) {
    const theirs = (await page.request.get(baseURL + path)).headers();
    const ours = await page.evaluate(async (path) => Object.fromEntries((await fetch(path)).headers), path === "/" ? "/index.html" : path);
    for (const [name, value] of Object.entries(theirs)) if (/^(content-security|cross-origin|permissions|referrer|x-)/.test(name)) expect(ours[name], `${path} ${name}`).toBe(value);
  }
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(true);
});

test("a changed file in the cache is never run", async ({ page }) => {
  await begin(page, "/personas");
  await ready(page);
  await page.evaluate(async () => {
    const [name] = (await caches.keys()).filter((n) => n.startsWith("chatsuki-app-"));
    const cache = await caches.open(name!);
    await cache.put("/index.html", new Response("<title>changed</title>", { headers: { "content-type": "text/html" } }));
  });
  await page.reload();
  await expect(page.getByRole("heading", { name: "Personas", level: 1 })).toBeVisible();
});

test("a newer version waits until somebody loads it, then runs in every window; the server may be gone after", async ({ page, context, baseURL }) => {
  const server = await behind(baseURL!);
  try {
    await begin(page, `${server.address}/personas`);
    await ready(page);
    const before = await versions(page);
    const other = await context.newPage();
    await other.goto(`${server.address}/settings/about`);
    await other.evaluate(() => Object.assign(window, { old: true }));
    server.release();
    await page.reload();
    await expect(page.getByText("A new version of Chatsuki is ready.")).toBeVisible({ timeout: 30_000 });
    // Until then nothing changes, for the open windows still need the old files.
    expect(await versions(page)).toEqual([...before, "chatsuki-app-next"].sort());
    await page.getByRole("button", { name: "Load it" }).click();
    await expect.poll(() => versions(page).catch(() => [])).toEqual(["chatsuki-app-next"]);
    await expect(page.getByText("A new version of Chatsuki is ready.")).toHaveCount(0);
    await expect.poll(() => other.evaluate(() => "old" in window).catch(() => true)).toBe(false);
    await other.close();
  } finally {
    server.close();
  }
  await page.goto(`${server.address}/settings/about`);
  await expect(page.getByText("Chatsuki opens without a connection too")).toBeVisible();
});
