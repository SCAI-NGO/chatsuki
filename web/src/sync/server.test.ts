// SPDX-License-Identifier: AGPL-3.0-or-later
import { afterEach, expect, it, vi } from "vitest";
import { hestiaAddress } from "./server";

const answering = (answer: (init: RequestInit) => Promise<Response>) => vi.stubGlobal("fetch", (_: string, init: RequestInit) => answer(init));
afterEach(() => vi.unstubAllGlobals());

it("tells no Hestia from one that can't be asked about", async () => {
  answering(async () => Response.json({ hestia: "https://hestia.example" }));
  expect(await hestiaAddress()).toBe("https://hestia.example");
  answering(async () => Response.json({ hestia: "" }));
  expect(await hestiaAddress()).toBe("");
  // A page in front of the server that wants a sign-in.
  answering(async () => new Response("<!doctype html>"));
  expect(await hestiaAddress()).toBeUndefined();
  answering(() => Promise.reject(new TypeError("offline")));
  expect(await hestiaAddress()).toBeUndefined();
});

it("doesn't wait long for a server that says nothing", async () => {
  answering(({ signal }) => new Promise((_, fail) => signal!.addEventListener("abort", () => fail(signal!.reason))));
  expect(await hestiaAddress(5)).toBeUndefined();
});
