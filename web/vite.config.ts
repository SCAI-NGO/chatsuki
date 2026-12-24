// SPDX-License-Identifier: AGPL-3.0-or-later
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defaultClientConditions, type Plugin } from "vite";
import { configDefaults, defineConfig } from "vitest/config";
import { type Build, contentType, headersIn, isForLater, keepable } from "./sw/shell.ts";

// The image build names the version and the commit; a build by hand is the version in version.txt, marked as such.
const { CHATSUKI_VERSION, CHATSUKI_GIT_SHA } = process.env;
const version = CHATSUKI_VERSION
  ? { version: CHATSUKI_VERSION, commit: CHATSUKI_GIT_SHA ?? "" }
  : { version: `${readFileSync(join(import.meta.dirname, "../version.txt"), "utf8").trim()}-dev`, commit: "" };

// The frames for previews are named by their content, so that the browser may keep them (deploy/nginx.conf).
const folder = join(import.meta.dirname, "public/frames");
const frames = createHash("sha256").update(readdirSync(folder).sort().map((name) => readFileSync(join(folder, name), "utf8")).join("")).digest("hex").slice(0, 12);

/**
 * The service worker (sw/worker.ts) as /sw.js, with the list of the build's files in it. They are read as they were
 * written, once everything else is done with them. The cache is named by all it depends on, so the same build gives
 * the same worker, and any other one a new one.
 */
function serviceWorker(): Plugin {
  return {
    name: "chatsuki-service-worker",
    apply: "build",
    enforce: "post",
    buildStart() {
      this.emitFile({ type: "chunk", id: join(import.meta.dirname, "sw/worker.ts"), fileName: "sw.js" });
    },
    writeBundle({ dir }) {
      const at = (name: string) => join(dir!, name);
      const built = readdirSync(dir!, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => relative(dir!, join(entry.parentPath, entry.name)).split("\\").join("/"))
        .sort();
      const files: Build["files"] = {};
      // The model isn't part of a build, though it may lie in web/public while developing.
      for (const path of keepable(built.filter((name) => !name.startsWith("model/"))).map((name) => `/${name}`))
        files[path] = { sha256: createHash("sha256").update(readFileSync(at(path))).digest("hex"), type: contentType(path), ...(isForLater(path) && { later: true as const }) };
      const what = { files, headers: headersIn(readFileSync(join(import.meta.dirname, "../deploy/nginx.conf"), "utf8")) };
      const name = `chatsuki-app-${createHash("sha256").update(JSON.stringify(what)).digest("hex").slice(0, 16)}`;
      const worker = readFileSync(at("sw.js"), "utf8");
      const place = /(["'`])__CHATSUKI_BUILD__\1/;
      if (!place.test(worker) || /^import\b/m.test(worker)) return this.error("The service worker has to be one file, with a place for the list of files.");
      writeFileSync(at("sw.js"), worker.replace(place, () => JSON.stringify({ name, ...what } satisfies Build)));
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), serviceWorker()],
  define: { __VERSION__: JSON.stringify(version), __FRAMES__: JSON.stringify(frames) },
  // The runtime without a second WebAssembly file (27 MB) that no worker here uses.
  resolve: { conditions: ["onnxruntime-web-use-extern-wasm", ...defaultClientConditions] },
  // No source is inlined as data: URLs: the server's policy allows fonts and pictures from its own files only.
  build: { assetsInlineLimit: 0, license: { fileName: "third-party-licences.md" } },
  // The passphrase's worker loads its slower twin only where it needs it.
  worker: { format: "es" },
  test: {
    environment: "jsdom",
    setupFiles: ["src/test/setup.ts"],
    exclude: [...configDefaults.exclude, "e2e/**"],
  },
});
