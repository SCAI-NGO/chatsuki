// SPDX-License-Identifier: AGPL-3.0-or-later
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { allow, isWay, loadWays, type Proxy, sameWay, setProxy, useWays, via, type Way } from "./ways";

const hestia: Way = { by: "hestia" };
const home: Way = { by: "home", id: "h1" };
const address = "https://api.example.com/v1/models";

let called: string[];
const proxy = (allowed = true): Proxy => ({
  offered: async () => [
    { way: hestia, name: "hestia.example", online: true, reads: true },
    { way: home, name: "Attic", online: false, reads: false },
  ],
  fetch: async (way, input) => (called.push(`${way.by} ${String(input)}`), new Response("ok")),
  allow: async (way, origin) => (called.push(`allow ${way.by} ${origin}`), allowed),
});

beforeEach(() => {
  called = [];
  vi.stubGlobal("fetch", async (to: string) => (called.push(`browser ${to}`), new Response("ok")));
});
afterEach(() => {
  setProxy(["hestia", "home"], undefined);
  vi.unstubAllGlobals();
});

describe("each call", () => {
  it("takes the way it names", async () => {
    setProxy(["hestia", "home"], proxy());
    await via({ by: "direct" })(address);
    await via(hestia)(address);
    await via(home)(new URL(address));
    expect(called).toEqual([`browser ${address}`, `hestia ${address}`, `home ${address}`]);
  });
  it("takes no other way when its own is closed", async () => {
    await expect(via(home)(address)).rejects.toMatchObject({ trouble: "away" });
    await expect(via({ by: "later" } as never)(address)).rejects.toMatchObject({ trouble: "away" });
    expect(called).toEqual([]);
  });
  it("needs https unless the browser makes it", async () => {
    setProxy(["hestia"], proxy());
    await expect(via(hestia)("http://localhost:11434/api/tags")).rejects.toMatchObject({ trouble: "plain" });
    await via({ by: "direct" })("http://localhost:11434/api/tags");
    expect(called).toEqual(["browser http://localhost:11434/api/tags"]);
  });
});

describe("an address", () => {
  it("is asked for by its origin", async () => {
    setProxy(["hestia"], proxy());
    await allow(hestia, address);
    expect(called).toEqual(["allow hestia https://api.example.com"]);
  });
  it("waits for the person", async () => {
    setProxy(["hestia"], proxy(false));
    await expect(allow(hestia, address)).rejects.toMatchObject({ trouble: "forbidden", detail: "https://api.example.com" });
  });
  it("needs nobody's word on the direct way", async () => {
    await allow({ by: "direct" }, "http://localhost:11434");
    expect(called).toEqual([]);
  });
});

it("lists the ways there are, and forgets those that go", async () => {
  setProxy(["hestia", "home"], proxy());
  await loadWays();
  expect(useWays.getState().offered.map((o) => o.name)).toEqual(["hestia.example", "Attic"]);
  setProxy(["home"], undefined);
  expect(useWays.getState().offered.map((o) => o.name)).toEqual(["hestia.example"]);
});

it("tells services at home apart by their computer, not by what they are called", () => {
  const ollama = { by: "service", home: "h1", id: "s", name: "Ollama", at: "Attic" } as const;
  expect(isWay(ollama)).toBe(true);
  expect(sameWay(ollama, { ...ollama, name: "Models", at: "Loft" })).toBe(true);
  expect(sameWay(ollama, { ...ollama, home: "h2" })).toBe(false);
  expect(sameWay(ollama, { by: "home", id: "s" })).toBe(false);
});

it("keeps a way it doesn't know", () => {
  expect([{ by: "direct" }, home, { by: "later" }].every(isWay)).toBe(true);
  expect([null, "direct", {}, { by: "home" }, { by: "service", id: "s", home: "h" }].some(isWay)).toBe(false);
});
