// SPDX-License-Identifier: AGPL-3.0-or-later
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { contentType, headersIn, isForLater, keepable, policyFor, route } from "./shell";

describe("what is kept", () => {
  it("is the app's own files, not what the server answers by itself, nor the worker", () => {
    expect(keepable(["index.html", "sw.js", "server.json", "third-party-licences.md", ".well-known/security.txt", "manifest.json", "assets/index-a1.js", "frames/page.html"])).toEqual([
      "index.html",
      "manifest.json",
      "assets/index-a1.js",
      "frames/page.html",
    ]);
  });

  it("comes at first use where it is large or comes in many parts", () => {
    for (const path of ["/assets/zen-a1.woff2", "/assets/ort-a1.wasm", "/assets/vad-a1.onnx"]) expect(isForLater(path), path).toBe(true);
    for (const path of ["/index.html", "/assets/index-a1.js", "/assets/akane-a1.webp"]) expect(isForLater(path), path).toBe(false);
  });

  it("has a content type, or the build stops", () => {
    expect(contentType("/assets/ort-a1.mjs")).toBe("text/javascript");
    expect(() => contentType("/assets/data.bin")).toThrow("/assets/data.bin");
  });
});

describe("which requests the worker answers", () => {
  const origin = "https://chatsuki.example";
  const file = { sha256: "", type: "" };
  const files = { "/index.html": file, "/assets/index-a1.js": file, "/frames/page.html": file };
  const at = (path: string, mode = "cors", method = "GET") => route({ url: new URL(path, origin).href, mode, method }, origin, files);

  it("answers a file of the build", () => {
    expect(at("/assets/index-a1.js")).toBe("/assets/index-a1.js");
    expect(at("/frames/page.html", "navigate")).toBe("/frames/page.html");
  });

  it("answers every address of the app with its page", () => {
    for (const path of ["/", "/chats/1b2c", "/settings/devices?x=1", "/signed-in?code=a.b"]) expect(at(path, "navigate"), path).toBe("/index.html");
  });

  it("stays out of what the server answers by itself", () => {
    for (const path of ["/server.json", "/oauth-client.json", "/healthz", "/model/arctic/config.json", "/.well-known/security.txt", "/LICENSE", "/third-party-licences.md", "/sw.js", "/assets/index-old.js"]) {
      expect(at(path), path).toBeUndefined();
      expect(at(path, "navigate"), path).toBeUndefined();
    }
  });

  it("stays out of other addresses, of what is sent, and of a page a script asks for", () => {
    expect(at("https://models.example/index.html", "navigate")).toBeUndefined();
    expect(at("https://models.example/v1/chat")).toBeUndefined();
    expect(at("/", "navigate", "POST")).toBeUndefined();
    expect(at("/chats")).toBeUndefined();
    expect(at("/constructor")).toBeUndefined();
  });
});

describe("the server's headers", () => {
  const headers = headersIn(readFileSync(join(import.meta.dirname, "../../deploy/nginx.conf"), "utf8"));

  it("are read from its configuration, all of them", () => {
    expect(headers.always).toMatchObject({ "Cross-Origin-Opener-Policy": "same-origin", "Cross-Origin-Embedder-Policy": "require-corp", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer" });
    expect(headers.always["Permissions-Policy"]).toContain("microphone=(self)");
    expect(Object.keys(headers.always)).not.toContain("Cache-Control");
  });

  it("give each file its own policy", () => {
    expect(policyFor(headers, "/index.html")).toContain("require-trusted-types-for 'script'");
    expect(policyFor(headers, "/assets/index-a1.js")).toBe(policyFor(headers, "/index.html"));
    expect(policyFor(headers, "/assets/kdfWorker-a1.js")).not.toContain("connect-src");
    expect(policyFor(headers, "/assets/calculator-a1.js")).toContain("'unsafe-eval'");
    expect(policyFor(headers, "/frames/page.html")).toMatch(/^sandbox /);
    // The worker reaches only the server it comes from.
    expect(policyFor(headers, "/sw.js")).toContain("connect-src 'self';");
  });

  it("stop the build where they can't be read", () => {
    expect(() => headersIn("server { listen 8080; }")).toThrow("headers");
  });
});
