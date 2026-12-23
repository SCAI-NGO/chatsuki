// SPDX-License-Identifier: AGPL-3.0-or-later
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { holdScreen, letScreen } from "./wakeLock";

const locks: { released: boolean; release: () => Promise<void> }[] = [];
const held = () => locks.filter((l) => !l.released).length;
const settled = () => new Promise((r) => setTimeout(r));
let visible: DocumentVisibilityState = "visible";
const show = (now: DocumentVisibilityState) => {
  visible = now;
  if (now === "hidden") for (const l of locks) l.released = true;
  document.dispatchEvent(new Event("visibilitychange"));
};

beforeEach(() => {
  locks.length = 0;
  visible = "visible";
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visible);
  vi.stubGlobal("navigator", {
    wakeLock: {
      request: async () => {
        const lock = { released: false, release: async () => void (lock.released = true) };
        locks.push(lock);
        return lock;
      },
    },
  });
});
afterEach(async () => {
  for (const r of ["live", "reading", "car"] as const) letScreen(r);
  await settled();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("holds the screen until the last reason is gone", async () => {
  holdScreen("live");
  holdScreen("reading");
  await settled();
  letScreen("live");
  await settled();
  expect([locks.length, held()]).toEqual([1, 1]);
  letScreen("reading");
  await settled();
  expect(held()).toBe(0);
});

it("takes it back when the page is seen again", async () => {
  holdScreen("live");
  await settled();
  show("hidden");
  expect(held()).toBe(0);
  show("visible");
  await settled();
  expect(held()).toBe(1);
});

it("keeps none that comes when nobody wants it any more", async () => {
  holdScreen("live");
  letScreen("live");
  await settled();
  expect(held()).toBe(0);
});

it("does without one", async () => {
  vi.stubGlobal("navigator", {});
  holdScreen("live");
  vi.stubGlobal("navigator", { wakeLock: { request: () => Promise.reject(new Error("no")) } });
  holdScreen("live");
  await settled();
  expect(locks).toEqual([]);
});
