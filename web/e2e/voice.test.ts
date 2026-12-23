// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, type Page } from "@playwright/test";
import { join } from "node:path";
import { connect, connected, field, make, test } from "./base";

// The browser's microphone hears a file: 1.5 s of silence, a synthetic voice that says one sentence, silence; once
// from the moment it is turned on, or over and over. What finds the speech in it is the real thing.
const hears = join(import.meta.dirname, "spoken.wav");
// The sentence and the silence that ends it take over five seconds.
const hear = expect.configure({ timeout: 15_000 });
test.use({
  permissions: ["microphone"],
  launchOptions: { executablePath: process.env.CHROMIUM, args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", `--use-file-for-fake-audio-capture=${hears}`, "--autoplay-policy=user-gesture-required"] },
});

/** Half a second of a quiet tone. */
function tone(): Buffer {
  const file = Buffer.alloc(44 + 16_000);
  file.write("RIFF", 0);
  file.writeUInt32LE(36 + 16_000, 4);
  file.write("WAVEfmt ", 8);
  file.writeUInt32LE(16, 16);
  file.writeUInt16LE(1, 20);
  file.writeUInt16LE(1, 22);
  file.writeUInt32LE(16_000, 24);
  file.writeUInt32LE(32_000, 28);
  file.writeUInt16LE(2, 32);
  file.writeUInt16LE(16, 34);
  file.write("data", 36);
  file.writeUInt32LE(16_000, 40);
  for (let n = 0; n < 8_000; n++) file.writeInt16LE(Math.round(3000 * Math.sin(n / 6)), 44 + n * 2);
  return file;
}

/** A made-up xAI; what it was asked to read, and how large the recordings were that it got. */
async function speechService(page: Page) {
  const got = { read: [] as string[], heard: [] as number[] };
  connected.add("api.x.ai");
  await page.route("https://api.x.ai/**", async (route) => {
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (path === "/v1/tts/voices") return route.fulfill({ headers, json: { voices: [{ voice_id: "ara", name: "Ara" }, { voice_id: "leo", name: "Leo" }] } });
    if (path === "/v1/tts") {
      got.read.push(request.postDataJSON().text);
      return route.fulfill({ headers, contentType: "audio/wav", body: tone() });
    }
    got.heard.push(request.postDataBuffer()!.length);
    return route.fulfill({ headers, json: { text: "Is the lighthouse open?" } });
  });
  return got;
}

async function connectSpeech(page: Page): Promise<void> {
  await page.goto("/settings/voice");
  await page.getByRole("button", { name: "Connect: xAI" }).click();
  await page.getByLabel("Key", { exact: true }).fill("made-up");
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(page.getByText("Connected", { exact: true })).toBeVisible();
}

test("a persona says what is missing, reads aloud and takes dictation", async ({ page, models }) => {
  const got = await speechService(page);
  await make(page, "Marek");
  await connect(page, models);
  await page.goto("/chats/new");
  await page.getByRole("button", { name: "Talk", exact: true }).click();
  await page.getByRole("link", { name: "Voice settings" }).click();
  await expect(page).toHaveURL(/settings\/voice/);
  await connectSpeech(page);
  // The first voice is there without a choice.
  await expect(page.getByRole("button", { name: "Ara" })).toBeVisible();
  await page.goto("/chats/new");
  await field(page).fill("Hello");
  await page.getByRole("button", { name: "Send" }).click();
  await page.getByRole("button", { name: "Read aloud" }).click();
  await expect(page.getByRole("region", { name: "Reading aloud" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Reading aloud" })).toHaveCount(0);
  expect(got.read).toEqual(["The barnacle keeper says: Hello"]);

  await page.getByRole("button", { name: /^Dictate/ }).click();
  await expect(page.getByText("I hear you.")).toBeVisible();
  await hear(field(page)).toHaveValue("Is the lighthouse open?");
  await page.getByRole("button", { name: "Stop dictating" }).click();
  await expect(page.getByRole("region", { name: /^Dictate/ })).toHaveCount(0);
  // About three seconds of speech with 32,000 bytes each: the long silence around it wasn't sent.
  expect(got.heard[0]).toBeGreaterThan(60_000);
  expect(got.heard[0]).toBeLessThan(250_000);
});

test("somebody talks with a persona, hands free", async ({ page, models }) => {
  const got = await speechService(page);
  await make(page, "Marek");
  await connect(page, models);
  await connectSpeech(page);
  await page.goto("/chats/new");
  await page.getByRole("button", { name: "Talk", exact: true }).click();
  const bar = page.getByRole("region", { name: "Talk", exact: true });
  await hear(bar.getByText("Your turn")).toBeVisible();
  await hear(bar.getByText("I hear you.")).toBeVisible();
  await hear(bar.getByText("Marek is speaking")).toBeVisible();
  await expect(page.getByRole("article").getByText("Is the lighthouse open?")).toBeVisible();
  // And again, though the chat has an address of its own now.
  await hear(bar.getByText("Your turn")).toBeVisible();
  await hear(bar.getByText("Marek is speaking")).toBeVisible();
  expect(got.heard).toHaveLength(2);
  await bar.getByRole("button", { name: "End the conversation" }).click();
  await expect(bar).toHaveCount(0);
});

test("somebody talks without hands or eyes", async ({ page, models }) => {
  const got = await speechService(page);
  await make(page, "Marek");
  await connect(page, models);
  await page.goto("/chats/new");
  const enter = page.getByRole("button", { name: "Hands-free" });
  await enter.click();
  await expect(page.getByText("To be heard, connect a service that writes down what you say.")).toBeVisible();
  await connectSpeech(page);
  await page.goto("/chats/new");
  await enter.click();
  const word = page.getByRole("status");
  await hear(word).toHaveText("Listening");
  await hear(word).toHaveText("I hear you");
  await hear(word).toHaveText("Answering");
  // The next turn begins by itself.
  await hear(word).toHaveText("Listening");
  await hear(word).toHaveText("I hear you");
  await page.getByRole("button", { name: "Pause" }).click();
  await expect(word).toHaveText("Paused");
  await page.getByRole("button", { name: "Go on" }).click();
  await hear(word).toHaveText("Listening");
  await page.getByRole("button", { name: "Leave" }).click();
  await expect(page.getByRole("article").getByText("Is the lighthouse open?").first()).toBeVisible();
  expect(got.read).toEqual(["The barnacle keeper says: Is the lighthouse open?"]);
  // Nobody tapped here, so nothing may begin.
  await enter.click();
  await hear(word).toHaveText("Listening");
  await page.reload();
  await expect(word).toHaveText("Tap to start");
});
