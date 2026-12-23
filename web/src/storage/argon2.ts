// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Kdf } from "@chatsuki/crypto";
import { startWorker } from "../workers";
import type { Answer, Ask } from "./kdfWorker";

/** Argon2id in a worker of its own, which ends with the answer: its 64 MiB and the passphrase go with it. */
export const argon2id: Kdf = (passphrase, params) =>
  new Promise((resolve, reject) => {
    const worker = startWorker("passphrase");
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
