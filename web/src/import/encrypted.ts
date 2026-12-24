// SPDX-License-Identifier: AGPL-3.0-or-later
import { isKdfParams, type Kdf } from "@chatsuki/crypto";
import { type Bytes, UnreadableFile } from "./archive";
import { type Row, row, text } from "./value";

const utf8 = new TextEncoder();

function fromBase64Url(v: unknown): Bytes {
  try {
    return Uint8Array.from(atob(text(v).replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));
  } catch {
    throw new UnreadableFile("The encrypted file's details are damaged.");
  }
}

async function expand(from: Bytes, salt: Bytes, info: string): Promise<Bytes> {
  const key = await crypto.subtle.importKey("raw", from, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info: utf8.encode(info) }, key, 256));
}

/**
 * Opens what Chatsundere has encrypted with a password (its packages/crypto, `encryptExportPack`). Null: the password is
 * another one. A damaged file looks the same: nothing in it tells the two apart.
 */
export async function openEncrypted(manifest: Row, payload: Bytes | undefined, password: string, kdf: Kdf): Promise<Bytes | null> {
  const said = row(manifest.kdf);
  const params = { name: "argon2id" as const, salt: fromBase64Url(said.salt), m: said.memorySizeKiB, t: said.iterations, p: said.parallelism };
  const nonce = fromBase64Url(manifest.nonce);
  const mac = fromBase64Url(manifest.integrityHmac);
  if (!payload || manifest.algoVersion !== "v1" || said.name !== "argon2id" || said.hashLength !== 32 || !isKdfParams(params) || nonce.length !== 12) throw new UnreadableFile("The encrypted file is damaged, or of a kind this version doesn't know.");
  const stretched = await kdf(password, params);
  const bits = await expand(stretched, params.salt, "chatsundere-export-v1");
  const aad = utf8.encode(`chatsundere-export-v1::${text(manifest.enclosedFormat)}`);
  const macKey = await crypto.subtle.importKey("raw", await expand(bits, new Uint8Array(), "chatsundere-integrity-v1"), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  const signed = await new Blob([payload, nonce, aad]).arrayBuffer();
  if (!(await crypto.subtle.verify("HMAC", macKey, mac, signed))) return null;
  const key = await crypto.subtle.importKey("raw", bits, "AES-GCM", false, ["decrypt"]);
  try {
    return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: nonce, additionalData: aad }, key, payload));
  } catch {
    return null;
  }
}
