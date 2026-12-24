// SPDX-License-Identifier: AGPL-3.0-or-later
import { readFileSync } from "node:fs";
import { join } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defaultClientConditions } from "vite";
import { configDefaults, defineConfig } from "vitest/config";

// The image build names the version and the commit; a build by hand is the version in version.txt, marked as such.
const { CHATSUKI_VERSION, CHATSUKI_GIT_SHA } = process.env;
const version = CHATSUKI_VERSION
  ? { version: CHATSUKI_VERSION, commit: CHATSUKI_GIT_SHA ?? "" }
  : { version: `${readFileSync(join(import.meta.dirname, "../version.txt"), "utf8").trim()}-dev`, commit: "" };

export default defineConfig({
  plugins: [react(), tailwindcss()],
  define: { __VERSION__: JSON.stringify(version) },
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
