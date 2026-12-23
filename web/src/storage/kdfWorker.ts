// SPDX-License-Identifier: AGPL-3.0-or-later
// Argon2id, off the page's thread, and the one script that may compile WebAssembly: the web server gives this file a
// policy of its own (deploy/nginx.conf). It answers each passphrase with 32 bytes.
import type { KdfParams } from "@chatsuki/crypto";
import { derive } from "./kdf";

export interface Ask {
  passphrase: string;
  params: KdfParams;
}
export type Answer = { key: Uint8Array<ArrayBuffer> } | { error: string };

self.onmessage = ({ data }: MessageEvent<Ask>) =>
  void derive(data.passphrase, data.params).then(
    (key) => self.postMessage({ key } satisfies Answer, { transfer: [key.buffer] }),
    (e: unknown) => self.postMessage({ error: String(e) } satisfies Answer),
  );
