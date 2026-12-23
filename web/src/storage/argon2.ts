// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Kdf } from "@chatsuki/crypto";
import type { Answer, Ask } from "./kdfWorker";
import workerUrl from "./kdfWorker?worker&url";

// The server's policy lets no string become a script's address, except through this policy, and this one knows one.
const policy = (globalThis as { trustedTypes?: { createPolicy(name: string, rules: { createScriptURL(url: string): string }): { createScriptURL(url: string): string } } }).trustedTypes?.createPolicy(
  "chatsuki-worker",
  {
    createScriptURL(url) {
      if (url !== workerUrl) throw new TypeError("Not one of Chatsuki's workers.");
      return url;
    },
  },
);

/** Argon2id in a worker of its own, which ends with the answer: its 64 MiB and the passphrase go with it. */
export const argon2id: Kdf = (passphrase, params) =>
  new Promise((resolve, reject) => {
    const worker = new Worker(policy?.createScriptURL(workerUrl) ?? workerUrl, { type: "module", name: "passphrase" });
    worker.onmessage = ({ data }: MessageEvent<Answer>) => {
      worker.terminate();
      if ("key" in data) resolve(data.key);
      else reject(new Error(`The passphrase's key couldn't be made: ${data.error}`));
    };
    worker.onerror = (e) => {
      worker.terminate();
      reject(new Error(`The passphrase's key couldn't be made: ${e.message}`));
    };
    worker.postMessage({ passphrase, params } satisfies Ask);
  });
