// SPDX-License-Identifier: AGPL-3.0-or-later
import { type Bytes, SealError, utf8 } from "./bytes.ts";
import { openRecord, type SealedRecord, sealRecord } from "./records.ts";
import { decodeRow, encodeRow } from "./rows.ts";
import { isKdfParams, type Slot, type Vault } from "./vaultKey.ts";

/**
 * A backup file: a line that names the format, then blocks, each with its length (32 bits, little-endian) before it.
 * The first block holds the vault's id, its slots and the manifest; then come two for each record, its place and its
 * sealed bytes. The records are those of the database, unopened, so making a backup shows nothing to anybody.
 */
const heading = utf8("Chatsuki backup 1\n");

export interface Backup {
  vaultId: string;
  /** How the vault opens, without the slot of the device it comes from. */
  slots: Slot[];
  /** Sealed too: when it was made, and which records belong to it. */
  manifest: SealedRecord;
  records: SealedRecord[];
}

const manifestPlace = ["backup", "manifest"] as const;

/** Each sealing has a nonce of its own, so the nonces name exactly these versions of exactly these records. */
async function digestOf(records: readonly SealedRecord[]): Promise<Bytes> {
  const nonces = new Uint8Array(records.length * 12);
  records.forEach((r, i) => nonces.set(r.nonce, i * 12));
  return new Uint8Array(await crypto.subtle.digest("SHA-256", nonces));
}

export async function makeBackup(vault: Vault, slots: readonly Slot[], records: SealedRecord[], madeAt: number): Promise<Backup> {
  const kept = slots.filter((s) => s.kind !== "device");
  if (kept.length === 0) throw new Error("Nobody could open this backup.");
  const manifest = await sealRecord(vault, ...manifestPlace, 1, { madeAt, digest: await digestOf(records) });
  return { vaultId: vault.id, slots: kept, manifest, records };
}

/** When the backup was made, once it is sure that no record was added, left out or exchanged for an older one. */
export async function checkBackup(vault: Vault, { manifest, records }: Backup): Promise<{ madeAt: number }> {
  if (manifest.collection !== manifestPlace[0]) throw new SealError("The backup has no manifest.");
  const { madeAt, digest } = ((await openRecord(vault, manifest)) ?? {}) as Record<string, unknown>;
  const found = await digestOf(records);
  // Whoever knows a passphrase can make a file with it, and hand on both.
  if (!Number.isSafeInteger(madeAt) || Math.abs(madeAt as number) > 8.64e15 || !(digest instanceof Uint8Array)) throw new SealError("The backup's manifest is damaged.");
  if (digest.length !== found.length || digest.some((b, i) => b !== found[i])) throw new SealError("Records of this backup are missing or were exchanged.");
  return { madeAt: madeAt as number };
}

/** The file, in parts: joined in memory it would need its whole size once more. */
export function writeBackup({ vaultId, slots, manifest, records }: Backup): Bytes[] {
  const parts = [heading];
  const block = (bytes: Bytes) => {
    const length = new Uint8Array(4);
    new DataView(length.buffer).setUint32(0, bytes.length, true);
    parts.push(length, bytes);
  };
  block(encodeRow({ vaultId, slots, manifest }));
  for (const { sealed, ...place } of records) {
    block(encodeRow(place));
    block(sealed);
  }
  return parts;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const isBytes = (v: unknown, length?: number) => v instanceof Uint8Array && (length === undefined || v.length === length);

const isSlot = (v: unknown): v is Slot =>
  isObject(v) && isBytes(v.nonce, 12) && isBytes(v.wrapped) && (v.kind === "recovery" || (v.kind === "passphrase" && isKdfParams(v.kdf)));

const isRecord = (v: unknown): v is SealedRecord =>
  isObject(v) && typeof v.collection === "string" && typeof v.id === "string" && Number.isSafeInteger(v.revision) && typeof v.format === "number" && isBytes(v.nonce, 12) && isBytes(v.sealed);

/** Reads a file that may be anything. What it says is only trusted once `checkBackup` has opened it. */
export function readBackup(file: Bytes): Backup {
  if (heading.some((b, i) => file[i] !== b)) throw new SealError("This is not a Chatsuki backup.");
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  let at = heading.length;
  const block = (): Bytes => {
    const start = at + 4;
    const end = start <= file.length ? start + view.getUint32(at, true) : Infinity;
    if (end > file.length) throw new SealError("The backup is cut off.");
    at = end;
    return file.slice(start, end);
  };
  const json = (): unknown => {
    const bytes = block();
    try {
      return decodeRow(bytes);
    } catch {
      throw new SealError("The backup is damaged.");
    }
  };
  const top = json();
  if (!isObject(top) || typeof top.vaultId !== "string" || !Array.isArray(top.slots) || !top.slots.every(isSlot) || !isRecord(top.manifest))
    throw new SealError("The backup is damaged.");
  const records: SealedRecord[] = [];
  while (at < file.length) {
    const place = json();
    const record = isObject(place) ? { ...place, sealed: block() } : place;
    if (!isRecord(record)) throw new SealError("The backup is damaged.");
    records.push(record);
  }
  return { vaultId: top.vaultId, slots: top.slots, manifest: top.manifest, records };
}
