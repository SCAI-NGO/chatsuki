// SPDX-License-Identifier: AGPL-3.0-or-later
// @vitest-environment node
import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { answer, dropOthers, keepBuild, prefix, type Store } from "./keep";
import type { Build } from "./shell";

const files = (texts: Record<string, string>, later: string[] = []) =>
  Object.fromEntries(Object.entries(texts).map(([path, text]) => [path, { sha256: createHash("sha256").update(text).digest("hex"), type: "text/plain", ...(later.includes(path) && { later: true as const }) }]));
const headers = { always: { "X-Content-Type-Options": "nosniff" }, policies: [{ policy: "default-src 'none'" }] };
const build = (name: string, texts: Record<string, string>, later?: string[]): Build => ({ name: prefix + name, files: files(texts, later), headers });

let caches: Map<string, Map<string, Response>>;
let store: Store;
let server: Record<string, string>;
const asked = vi.fn(async (path: string) => (server[path] === undefined ? new Response(null, { status: 404 }) : new Response(server[path])));
const kept = (name: string, path: string) => caches.get(prefix + name)?.get(path)?.clone().text();

beforeEach(() => {
  asked.mockClear();
  caches = new Map();
  store = {
    keys: async () => [...caches.keys()],
    delete: async (name) => caches.delete(name),
    async open(name) {
      const cache = caches.get(name) ?? new Map<string, Response>();
      caches.set(name, cache);
      return { match: async (p) => cache.get(p)?.clone(), put: async (p, r) => void cache.set(p, r), delete: async (p) => cache.delete(p) };
    },
  };
  server = { "/index.html": "page 1", "/a.js": "a", "/font": "f" };
});

const first = build("1", { "/index.html": "page 1", "/a.js": "a", "/font": "f" }, ["/font"]);
const second = build("2", { "/index.html": "page 2", "/a.js": "a", "/font": "f" }, ["/font"]);

describe("keeping a build", () => {
  it("loads all of it but what comes later", async () => {
    await keepBuild(store, first, asked);
    expect(await kept("1", "/index.html")).toBe("page 1");
    expect(await kept("1", "/a.js")).toBe("a");
    expect(await kept("1", "/font")).toBeUndefined();
  });

  it("fails where the server has another file than the build", async () => {
    server["/a.js"] = "changed on the way";
    await expect(keepBuild(store, first, asked)).rejects.toThrow("/a.js");
  });

  it("takes along what an older build has, and doesn't load it again", async () => {
    await keepBuild(store, first, asked);
    await answer(store, first, "/font", () => asked("/font"));
    asked.mockClear();
    server["/index.html"] = "page 2";
    await keepBuild(store, second, asked);
    expect(asked.mock.calls).toEqual([["/index.html"]]);
    expect(await kept("2", "/font")).toBe("f");
    // The open windows still run the old one.
    expect(await kept("1", "/index.html")).toBe("page 1");
    await dropOthers(store, second);
    expect([...caches.keys()]).toEqual([second.name]);
  });

  it("takes nothing along that somebody changed", async () => {
    await keepBuild(store, first, asked);
    caches.get(first.name)!.set("/a.js", new Response("evil"));
    server["/index.html"] = "page 2";
    await keepBuild(store, second, asked);
    expect(await kept("2", "/a.js")).toBe("a");
  });

  it("leaves the caches of others alone", async () => {
    caches.set("transformers-cache", new Map());
    await dropOthers(store, first);
    expect([...caches.keys()]).toEqual(["transformers-cache"]);
  });
});

describe("answering", () => {
  beforeEach(async () => {
    await keepBuild(store, first, asked);
    asked.mockClear();
  });
  const get = (path: string) => answer(store, first, path, () => asked(path));

  it("hands out the kept file without asking, with the server's headers", async () => {
    server["/index.html"] = "page 2";
    const said = await get("/index.html");
    expect(await said.text()).toBe("page 1");
    expect(asked).not.toHaveBeenCalled();
    expect(said.headers.get("content-security-policy")).toBe("default-src 'none'");
    expect(said.headers.get("x-content-type-options")).toBe("nosniff");
  });

  it("never hands out a changed file, nor changed headers", async () => {
    caches.get(first.name)!.set("/a.js", new Response("evil"));
    expect(await (await get("/a.js")).text()).toBe("a");
    expect(await kept("1", "/a.js")).toBe("a");
    caches.get(first.name)!.set("/a.js", new Response("a", { headers: { "content-security-policy": "default-src *" } }));
    expect((await get("/a.js")).headers.get("content-security-policy")).toBe("default-src 'none'");
    caches.get(first.name)!.set("/a.js", new Response("evil"));
    const offline = await answer(store, first, "/a.js", () => Promise.reject(new TypeError("offline")));
    expect(offline.type).toBe("error");
  });

  it("keeps what comes later at its first use", async () => {
    await get("/font");
    await get("/font");
    expect(asked).toHaveBeenCalledTimes(1);
  });

  it("passes on, but doesn't keep, what isn't the build's", async () => {
    caches.get(first.name)!.delete("/index.html");
    server["/index.html"] = "page 2";
    expect(await (await get("/index.html")).text()).toBe("page 2");
    expect(await kept("1", "/index.html")).toBeUndefined();
  });
});
