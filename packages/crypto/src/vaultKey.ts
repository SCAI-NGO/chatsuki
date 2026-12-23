// SPDX-License-Identifier: AGPL-3.0-or-later
import { type Bytes, framed, randomBytes, SealError } from "./bytes.ts";
import { readRecoveryKey, type RecoveryKey } from "./recoveryKey.ts";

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
  kind: "device" | "recovery" | "passphrase";
  nonce: Bytes;
  wrapped: Bytes;
  /** How a `passphrase` slot's key comes from the passphrase. */
  kdf?: KdfParams;
}

/** Argon2id's parameters as RFC 9106 names them: memory in KiB, passes, lanes. Kept with each slot, so they can rise. */
export interface KdfParams {
  name: "argon2id";
  salt: Bytes;
  m: number;
  t: number;
  p: number;
}

/** Argon2id, 32 bytes long. WebCrypto has none in every browser, so whoever uses this package brings it. */
export type Kdf = (passphrase: string, params: KdfParams) => Promise<Bytes>;

/** RFC 9106's second recommendation, with one lane: WebAssembly runs on one thread, so more would only cost time. */
const kdfStrength = { name: "argon2id", m: 65_536, t: 3, p: 1 } as const;

/** Parameters may come from a file somebody else made: none may take all memory or hours. */
export function isKdfParams(v: unknown): v is KdfParams {
  if (typeof v !== "object" || v === null) return false;
  const { name, salt, m, t, p } = v as Record<string, unknown>;
  const within = (n: unknown, low: number, high: number) => Number.isInteger(n) && (n as number) >= low && (n as number) <= high;
  return name === "argon2id" && salt instanceof Uint8Array && salt.length === 16 && within(p, 1, 4) && within(m, 8 * (p as number), 262_144) && within(t, 1, 10);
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

async function passphraseWrappingKey(passphrase: string, params: KdfParams, kdf: Kdf): Promise<CryptoKey> {
  // The same words can be typed as different code points, depending on the keyboard.
  const bytes = await kdf(passphrase.normalize("NFC"), params);
  if (bytes.length !== 32) throw new Error("The passphrase's key has the wrong size.");
  try {
    return await crypto.subtle.importKey("raw", bytes, "AES-GCM", false, ["encrypt", "decrypt"]);
  } finally {
    bytes.fill(0);
  }
}

/** A slot that a passphrase opens, with a salt of its own. */
export async function passphraseSlot(vaultId: string, bytes: Bytes, passphrase: string, kdf: Kdf): Promise<Slot> {
  const params: KdfParams = { ...kdfStrength, salt: randomBytes(16) };
  return { ...(await wrapKey(vaultId, "passphrase", bytes, await passphraseWrappingKey(passphrase, params, kdf))), kdf: params };
}

export async function recoverySlot(vaultId: string, bytes: Bytes, recovery: RecoveryKey): Promise<Slot> {
  return wrapKey(vaultId, "recovery", bytes, await recoveryWrappingKey(vaultId, recovery));
}

/**
 * Opens a vault with what a person typed, a passphrase or the recovery key: the two can't be mistaken for each other,
 * so nobody has to say which it is. Null: it opens neither slot.
 */
export async function openWith(vaultId: string, slots: readonly Slot[], typed: string, kdf: Kdf): Promise<{ vault: Vault; by: "passphrase" | "recovery" } | null> {
  const attempt = async (by: "passphrase" | "recovery", keyOf: (slot: Slot) => Promise<CryptoKey>) => {
    const slot = slots.find((s) => s.kind === by);
    if (!slot) return null;
    try {
      return { vault: await openSlot(vaultId, slot, await keyOf(slot)), by };
    } catch (e) {
      if (e instanceof SealError) return null;
      throw e;
    }
  };
  return (
    (await attempt("recovery", async () => recoveryWrappingKey(vaultId, readRecoveryKey(typed)))) ??
    (await attempt("passphrase", async (slot) => {
      if (!isKdfParams(slot.kdf)) throw new SealError("The passphrase's slot is damaged.");
      return passphraseWrappingKey(typed, slot.kdf, kdf);
    }))
  );
}
