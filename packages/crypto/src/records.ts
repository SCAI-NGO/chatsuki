// SPDX-License-Identifier: AGPL-3.0-or-later
import { type Bytes, framed, randomBytes, SealError, toBase64Url, utf8 } from "./bytes.ts";
import { pad, unpad } from "./padding.ts";
import { decodeRow, encodeRow } from "./rows.ts";
import type { Vault } from "./vaultKey.ts";

/** The sealed form's version: bound into every record, so an old one can't be passed off as a newer kind. */
const format = 1;

/** A record as it is stored, and later synced: what is readable here is all that is readable of it. */
export interface SealedRecord {
  collection: string;
  /** Derived from the record's key, so the key itself, which may say something, stays inside. */
  id: string;
  /** Counts the record's versions; sealing the next version with the same number is a mistake of the caller. */
  revision: number;
  format: typeof format;
  nonce: Bytes;
  sealed: Bytes;
}

const derived = (vault: Vault, use: string, collection: string, algorithm: AesKeyGenParams | HmacKeyGenParams, usages: KeyUsage[]) =>
  crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(), info: framed("chatsuki", format, use, collection) },
    vault.key,
    algorithm,
    false,
    usages,
  );

// One key for each vault, use and collection. Deriving is quick, but a list opens hundreds of records at once.
const keys = new WeakMap<Vault, Map<string, Promise<CryptoKey>>>();
function keyFor(vault: Vault, use: "records" | "ids", collection: string): Promise<CryptoKey> {
  let ofVault = keys.get(vault);
  if (!ofVault) keys.set(vault, (ofVault = new Map()));
  const name = `${use}/${collection}`;
  let key = ofVault.get(name);
  if (!key) {
    key =
      use === "records"
        ? derived(vault, use, collection, { name: "AES-GCM", length: 256 }, ["encrypt", "decrypt"])
        : derived(vault, use, collection, { name: "HMAC", hash: "SHA-256", length: 256 }, ["sign"]);
    ofVault.set(name, key);
  }
  return key;
}

/** Where a record with this key is stored: the same on every device that has the vault, and telling others nothing. */
export async function recordId(vault: Vault, collection: string, key: string): Promise<string> {
  const mac = await crypto.subtle.sign("HMAC", await keyFor(vault, "ids", collection), utf8(key));
  return toBase64Url(new Uint8Array(mac, 0, 16));
}

/**
 * The record's place, authenticated but not encrypted: a record moved to another vault, collection or id, or shown as
 * another revision, doesn't open. (A whole older record in its own place does; only a list of the revisions, which
 * comes with sync, can notice that.)
 */
const placeOf = (vault: Vault, r: Pick<SealedRecord, "collection" | "id" | "revision">) =>
  framed("chatsuki-record", format, vault.id, r.collection, r.id, r.revision);

export async function sealRecord(vault: Vault, collection: string, key: string, revision: number, row: unknown): Promise<SealedRecord> {
  const id = await recordId(vault, collection, key);
  const nonce = randomBytes(12);
  const sealed = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: nonce, additionalData: placeOf(vault, { collection, id, revision }) },
    await keyFor(vault, "records", collection),
    pad(encodeRow(row)),
  );
  return { collection, id, revision, format, nonce, sealed: new Uint8Array(sealed) };
}

export async function openRecord(vault: Vault, record: SealedRecord): Promise<unknown> {
  if (record.format !== format) throw new SealError(`This record's format (${record.format}) is newer than this version of Chatsuki.`);
  let padded: ArrayBuffer;
  try {
    padded = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: record.nonce, additionalData: placeOf(vault, record) },
      await keyFor(vault, "records", record.collection),
      record.sealed,
    );
  } catch {
    throw new SealError("A record doesn't open: it was changed, or belongs elsewhere.");
  }
  return decodeRow(unpad(new Uint8Array(padded)));
}
