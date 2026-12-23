// SPDX-License-Identifier: AGPL-3.0-or-later
import { defineConfig, devices } from "@playwright/test";

// Against the image, with its headers, when BASE_URL names it; else against the last build, without them.
const { BASE_URL, CHROMIUM } = process.env;

export default defineConfig({
  testDir: "e2e",
  forbidOnly: Boolean(process.env.CI),
  reporter: "list",
  use: { baseURL: BASE_URL ?? "http://localhost:4173", locale: "en-GB", trace: "retain-on-failure", launchOptions: { executablePath: CHROMIUM } },
  projects: [
    { name: "desktop", use: { viewport: { width: 1280, height: 860 } } },
    // One Hestia for the whole run, and the same way on both.
    { name: "phone", testIgnore: "hestia.test.ts", use: { ...devices["Pixel 7"] } },
  ],
  webServer: BASE_URL ? undefined : { command: "pnpm preview --port 4173 --strictPort", url: "http://localhost:4173" },
});
