// SPDX-License-Identifier: AGPL-3.0-or-later
// Draws the app's icons into web/public/icons, after a change of the drawings: node web/icons/draw.mjs
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "@playwright/test";

const here = import.meta.dirname;
const full = readFileSync(join(here, "app.svg"), "utf8");
const round = readFileSync(join(here, "../public/favicon.svg"), "utf8");
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
for (const [name, svg, size] of [
  ["any-192", round, 192],
  ["any-512", round, 512],
  // Each system cuts these to its own shape.
  ["maskable-512", full, 512],
  ["apple-180", full, 180],
]) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(`<style>body { margin: 0 } svg { display: block; width: 100vw; height: 100vh }</style>${svg}`);
  await page.screenshot({ path: join(here, `../public/icons/${name}.png`), omitBackground: true });
}
await browser.close();
