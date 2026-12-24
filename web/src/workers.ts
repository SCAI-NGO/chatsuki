// SPDX-License-Identifier: AGPL-3.0-or-later
import meaning from "./meaning/meaningWorker?worker&url";
import noise from "./net/noiseWorker?worker&url";
import kdf from "./storage/kdfWorker?worker&url";
import calculator from "./tools/calculator/calculator?worker&url";
import vad from "./voice/vadWorker?worker&url";

const addresses = { passphrase: kdf, speech: vad, calculator, meaning, home: noise };

// The server's policy lets no string become a script's address, except through this policy, and this one knows only these.
const policy = (globalThis as { trustedTypes?: { createPolicy(name: string, rules: { createScriptURL(url: string): string }): { createScriptURL(url: string): string } } }).trustedTypes?.createPolicy(
  "chatsuki-worker",
  {
    createScriptURL(url) {
      if (!Object.values(addresses).includes(url)) throw new TypeError("Not one of Chatsuki's workers.");
      return url;
    },
  },
);

/** Starts one of the app's workers. Each has a policy of its own on the server (deploy/nginx.conf). */
export function startWorker(name: keyof typeof addresses): Worker {
  const url = addresses[name];
  return new Worker(policy?.createScriptURL(url) ?? url, { type: "module", name });
}
