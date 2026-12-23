// SPDX-License-Identifier: AGPL-3.0-or-later
import type { KdfParams } from "@chatsuki/crypto";
import { argon2id as wasm } from "hash-wasm";

type Derive = (passphrase: string, params: KdfParams) => Promise<Uint8Array<ArrayBuffer>>;

export const inWebAssembly: Derive = async (password, { salt, m, t, p }) =>
  new Uint8Array(await wasm({ password, salt, parallelism: p, iterations: t, memorySize: m, hashLength: 32, outputType: "binary" }));

export const inScript: Derive = async (passphrase, { salt, m, t, p }) => {
  const { argon2id } = await import("@noble/hashes/argon2.js");
  return new Uint8Array(argon2id(passphrase, salt, { t, m, p, dkLen: 32 }));
};

/** Argon2id. Some browsers refuse WebAssembly (the iPhone's lockdown mode); script gives the same bytes, only slower. */
export const derive: Derive = (passphrase, params) => inWebAssembly(passphrase, params).catch(() => inScript(passphrase, params));
