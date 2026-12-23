// SPDX-License-Identifier: AGPL-3.0-or-later
import { type Bytes, framed, randomBytes, SealError } from "./bytes.ts";
import type { RecoveryKey } from "./recoveryKey.ts";

/**
 * The vault key in use: every other key is derived from it, and it can't be read back out. Its bytes exist only while
 * a vault is made or a slot is added (`newVault`, `openSlotBytes`).
 */
export interface Vault {
  id: string;
  key: CryptoKey;
}

/** The vault key wrapped one way. Each slot opens the same vault: another one is added without touching a record. */
export interface Slot {
  kind: "device" | "recovery";
  nonce: Bytes;
  wrapped: Bytes;
}

const keyBytes = 32;

async function vaultOf(id: string, bytes: Bytes): Promise<Vault> {
  return { id, key: await crypto.subtle.importKey("raw", bytes, "HKDF", false, ["deriveKey"]) };
}

/** A new vault with a random id and key. The bytes are for its first slot; don't keep them. */
export async function newVault(): Promise<{ vault: Vault; bytes: Bytes }> {
  const bytes = randomBytes(keyBytes);
  return { vault: await vaultOf(crypto.randomUUID(), bytes), bytes };
}

const slotPlace = (vaultId: string, kind: Slot["kind"]) => framed("chatsuki-slot", 1, vaultId, kind);

/** Wraps the vault key's bytes; the vault and the slot's kind are bound in, so a slot can't stand in for another. */
export async function wrapKey(vaultId: string, kind: Slot["kind"], bytes: Bytes, wrappingKey: CryptoKey): Promise<Slot> {
  const nonce = randomBytes(12);
  const wrapped = await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce, additionalData: slotPlace(vaultId, kind) }, wrappingKey, bytes);
  return { kind, nonce, wrapped: new Uint8Array(wrapped) };
}

/** The vault key's bytes, to add another slot. To read and write records, use `openSlot`. */
export async function openSlotBytes(vaultId: string, slot: Slot, wrappingKey: CryptoKey): Promise<Bytes> {
  try {
    return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: slot.nonce, additionalData: slotPlace(vaultId, slot.kind) }, wrappingKey, slot.wrapped));
  } catch {
    throw new SealError("This key doesn't open the vault.");
  }
}

export async function openSlot(vaultId: string, slot: Slot, wrappingKey: CryptoKey): Promise<Vault> {
  return vaultOf(vaultId, await openSlotBytes(vaultId, slot, wrappingKey));
}

/** A key for the `device` slot. It can't be exported; IndexedDB keeps it as an object, never as bytes a script could read. */
export function newDeviceKey(): Promise<CryptoKey> {
  return crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

/** The key for the `recovery` slot. The recovery key is 32 random bytes, so HKDF is enough: there is nothing to guess. */
export async function recoveryWrappingKey(vaultId: string, recovery: RecoveryKey): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey("raw", recovery, "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(), info: framed("chatsuki-recovery", 1, vaultId) },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}
