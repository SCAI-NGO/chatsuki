// SPDX-License-Identifier: AGPL-3.0-or-later
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, type Page } from "@playwright/test";
import { connect, field, make, test } from "./base";
import type { ModelServer } from "./modelServer";

const fence = (language: string, text: string) => `Here:\n\n\`\`\`${language}\n${text}\n\`\`\`\n`;
/** Has the persona answer with this. */
async function answered(page: Page, models: ModelServer, text: string): Promise<void> {
  await make(page, "Marek");
  const marek = page.url();
  await connect(page, models);
  await page.goto(marek);
  await page.getByRole("link", { name: "Chat", exact: true }).click();
  models.say(text);
  await field(page).fill("Show me");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("Here:")).toBeVisible();
}

test("a page a model wrote runs after a tap, and goes back to being code", async ({ page, models }) => {
  await answered(page, models, fence("html", '<!doctype html><style>b { color: teal }</style><button onclick="this.textContent = `Lit ${++n}`">Light</button><script>let n = 0;</script>'));
  await expect(page.locator("iframe")).toHaveCount(0);
  await page.getByRole("button", { name: "Preview" }).click();
  const shown = page.frameLocator('iframe[title="Preview of this code"]');
  await shown.getByRole("button", { name: "Light" }).click();
  await expect(shown.getByRole("button", { name: "Lit 1" })).toBeVisible();
  await page.getByRole("button", { name: "Code", exact: true }).click();
  await expect(page.locator("iframe")).toHaveCount(0);
  await expect(page.getByText("<!doctype html>")).toBeVisible();
});

test("a page a model wrote reaches nothing: not the app, not the network, not another address", async ({ context, models }) => {
  test.skip(!process.env.BASE_URL, "only the image sends the policies that hold it");
  // Another page than the one that must stay quiet: what is refused is said in the console.
  const page = await context.newPage();
  const asked: string[] = [];
  const outside = createServer((request, response) => {
    asked.push(request.url!);
    response.setHeader("access-control-allow-origin", "*").end("<title>outside</title>");
  });
  await new Promise<void>((done) => outside.listen(0, "127.0.0.1", done));
  const there = `http://localhost:${(outside.address() as AddressInfo).port}`;
  // It can be reached: what follows means something.
  await page.request.get(`${there}/before`);
  expect(asked.splice(0)).toEqual(["/before"]);
  const tries = `
    const said = [];
    const attempt = async (name, what) => { try { await what(); said.push(name + " worked"); } catch { said.push(name + " refused"); } };
    (async () => {
      await attempt("storage", () => localStorage.length);
      await attempt("database", () => indexedDB.open("chatsuki"));
      await attempt("app", () => parent.document.title);
      await attempt("cookie", () => document.cookie);
      await attempt("fetch", () => fetch("${there}/fetch"));
      await attempt("own server", () => fetch("${process.env.BASE_URL}/server.json"));
      new Image().src = "${there}/image";
      await attempt("rtc", () => new RTCPeerConnection());
      navigator.sendBeacon("${there}/beacon");
      try { new WebSocket("${there.replace("http", "ws")}/socket"); } catch {}
      try { open("${there}/open"); } catch {}
      try { top.location = "${there}/top"; } catch {}
      const inner = document.createElement("iframe"); inner.src = "${there}/inner"; document.body.append(inner);
      const link = document.createElement("link"); link.rel = "stylesheet"; link.href = "${there}/style"; document.head.append(link);
      document.getElementById("said").textContent = said.join(", ");
      setTimeout(() => (location.href = "${there}/self"), 1500);
    })();`;
  try {
    await answered(page, models, fence("html", `<p id="said"></p><script>${tries}</script>`));
    const chat = page.url();
    await page.getByRole("button", { name: "Preview" }).click();
    await expect(page.frameLocator("iframe").locator("#said")).toHaveText("storage refused, database refused, app refused, cookie refused, fetch refused, own server refused, rtc refused");
    await page.waitForTimeout(2500);
    expect(asked).toEqual([]);
    expect(page.url()).toBe(chat);
    await expect(page.getByRole("button", { name: "Code", exact: true })).toBeVisible();
    // Opened by itself, it has no origin either.
    await page.goto("/frames/page.html");
    expect(await page.evaluate(() => origin)).toBe("null");
  } finally {
    outside.close();
  }
});

test("diagrams are drawn by themselves, with a way to their text", async ({ page, models }) => {
  await answered(page, models, `${fence("mermaid", "flowchart LR\n  Lamp[Lamp room] --> Pier{Is it lit?}\n  Pier -->|yes| Sea")}\n${fence("mermaid", "sequenceDiagram\n  Keeper->>Ship: Three flashes\n  Ship-->>Keeper: Horn")}\n${fence("mermaid", "flowchart LR\n  A --> --> [")}`.replaceAll(/\nHere:/g, "\n"));
  await expect(page.getByRole("img", { name: "Diagram" })).toHaveCount(2, { timeout: 15_000 });
  await expect(page.getByText("This diagram has a mistake in it")).toBeVisible();
  for (const picture of await page.getByRole("img", { name: "Diagram" }).all()) expect(await picture.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 100)).toBe(true);
  // In the app's colours: without them everything is black.
  const lightest = await page.getByRole("img", { name: "Diagram" }).first().evaluate((i: HTMLImageElement) => {
    const canvas = Object.assign(document.createElement("canvas"), { width: i.naturalWidth, height: i.naturalHeight }).getContext("2d")!;
    canvas.drawImage(i, 0, 0);
    const { data } = canvas.getImageData(0, 0, i.naturalWidth, i.naturalHeight);
    let most = 0;
    for (let at = 0; at < data.length; at += 4) if (data[at + 3] === 255) most = Math.max(most, data[at]! + data[at + 1]! + data[at + 2]!);
    return most;
  });
  expect(lightest).toBeGreaterThan(600);
  await page.getByRole("button", { name: "Show the diagram in full size" }).first().click();
  await page.getByRole("button", { name: "Code", exact: true }).first().click();
  await expect(page.getByRole("img", { name: "Diagram" })).toHaveCount(1);
  await expect(page.getByText("Lamp[Lamp room]")).toBeVisible();
});

test("an SVG is shown as a picture", async ({ page, models }) => {
  await answered(page, models, fence("svg", '<svg viewBox="0 0 40 20" width="400"><script>alert(1)</script><circle cx="10" cy="10" r="8" fill="teal"/></svg>'));
  await page.getByRole("button", { name: "Preview" }).click();
  await expect.poll(() => page.getByRole("img", { name: "Preview of this code" }).evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(400);
});
