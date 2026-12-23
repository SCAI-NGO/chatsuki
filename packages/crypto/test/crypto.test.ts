// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from "vitest";
import fixture from "./record-v1.json" with { type: "json" };
import { framed, fromBase64Url, SealError, toBase64Url, utf8 } from "../src/bytes.ts";
import { pad, unpad } from "../src/padding.ts";
import { newRecoveryKey, readRecoveryKey, writeRecoveryKey } from "../src/recoveryKey.ts";
import { openRecord, recordId, sealRecord } from "../src/records.ts";
import { decodeRow, encodeRow } from "../src/rows.ts";
import { newDeviceKey, newVault, openSlot, openSlotBytes, recoveryWrappingKey, type Vault, wrapKey } from "../src/vaultKey.ts";

const counted = Uint8Array.from({ length: 32 }, (_, i) => i);
const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");

describe("bytes", () => {
  it("writes base64url without padding and reads it back", () => {
    for (let n = 0; n < 6; n++) {
      const bytes = Uint8Array.from({ length: n }, (_, i) => 250 + i);
      expect(toBase64Url(bytes)).toBe(Buffer.from(bytes).toString("base64url"));
      expect(fromBase64Url(toBase64Url(bytes))).toEqual(bytes);
    }
  });

  it("frames fields so that no two lists of fields are the same bytes", () => {
    expect(hex(framed("ab", "c"))).not.toBe(hex(framed("a", "bc")));
    expect(hex(framed("ab"))).not.toBe(hex(framed("ab", "")));
  });
});

describe("rows", () => {
  it("keeps bytes, nested values and text beyond ASCII", () => {
    const row = { name: "Ákane 茜", face: Uint8Array.from([0, 255, 7]), list: [1, null, { deep: new Uint8Array() }] };
    expect(decodeRow(encodeRow(row))).toEqual(row);
  });

  it("refuses what JSON would lose or confuse", () => {
    expect(() => encodeRow({ a: new ArrayBuffer(2) })).toThrow(SealError);
    expect(() => encodeRow({ a: new Blob(["x"]) })).toThrow(SealError);
    expect(() => encodeRow({ a: { $bytes: "x" } })).toThrow(SealError);
  });
});

describe("padding", () => {
  it.each([0, 1, 1020, 1021, 5000, 1024 * 1024, 1024 * 1024 + 1])("gives %i bytes back", (n) => {
    const content = new Uint8Array(n).fill(9);
    expect(unpad(pad(content))).toEqual(content);
  });

  it("hides the length: every short text has one size", () => {
    expect(pad(utf8("Hi")).length).toBe(1024);
    expect(pad(utf8("x".repeat(1000))).length).toBe(1024);
    expect(pad(new Uint8Array(1021)).length).toBe(2048);
    expect(pad(new Uint8Array(1024 * 1024)).length).toBe(1024 * 1024 + 256 * 1024);
  });

  it("refuses an impossible length", () => {
    expect(() => unpad(Uint8Array.from([9, 0, 0, 0, 1]))).toThrow(SealError);
    expect(() => unpad(new Uint8Array(2))).toThrow(SealError);
  });
});

describe("recovery key", () => {
  it("is written in groups of four and read back, however it is typed", () => {
    for (let i = 0; i < 50; i++) {
      const key = newRecoveryKey();
      const written = writeRecoveryKey(key);
      expect(written).toMatch(/^(\S{4}-){13}\S$/);
      expect(readRecoveryKey(written)).toEqual(key);
      expect(readRecoveryKey(written.toLowerCase().replaceAll("-", " "))).toEqual(key);
    }
  });

  it("is written as Chatsundere writes it", () => {
    expect(writeRecoveryKey(counted)).toBe("000G-40R4-0M30-E209-185G-R38E-1W81-24GK-2GAH-C5RR-34D1-P70X-3RFG-2");
  });

  it("notices every wrong symbol", () => {
    const written = writeRecoveryKey(counted).replaceAll("-", "");
    for (let i = 0; i < 51; i++) {
      const wrong = written.slice(0, i) + (written[i] === "7" ? "8" : "7") + written.slice(i + 1);
      expect(() => readRecoveryKey(wrong)).toThrow(SealError);
    }
    expect(() => readRecoveryKey("")).toThrow(SealError);
    expect(() => readRecoveryKey(written.slice(1))).toThrow(SealError);
  });
});

/** A vault whose key and id are known, for the test vectors. */
const fixedVault = async (): Promise<Vault> => ({
  id: "00000000-0000-4000-8000-000000000001",
  key: await crypto.subtle.importKey("raw", counted, "HKDF", false, ["deriveKey"]),
});

describe("slots", () => {
  it("open the same vault, by the device and by the recovery key", async () => {
    const { vault, bytes } = await newVault();
    const device = await newDeviceKey();
    const first = await wrapKey(vault.id, "device", bytes, device);
    const recovery = newRecoveryKey();
    const again = await openSlotBytes(vault.id, first, device);
    const second = await wrapKey(vault.id, "recovery", again, await recoveryWrappingKey(vault.id, recovery));
    const record = await sealRecord(vault, "personas", "a", 1, { name: "Ilse" });
    for (const opened of [await openSlot(vault.id, first, device), await openSlot(vault.id, second, await recoveryWrappingKey(vault.id, recovery))])
      expect(await openRecord(opened, record)).toEqual({ name: "Ilse" });
  });

  it("don't open for another key, vault or kind", async () => {
    const { vault, bytes } = await newVault();
    const device = await newDeviceKey();
    const slot = await wrapKey(vault.id, "device", bytes, device);
    await expect(openSlot(vault.id, slot, await newDeviceKey())).rejects.toThrow(SealError);
    await expect(openSlot("another", slot, device)).rejects.toThrow(SealError);
    await expect(openSlot(vault.id, { ...slot, kind: "recovery" }, device)).rejects.toThrow(SealError);
  });

  it("never let the key's bytes out again", async () => {
    const { vault } = await newVault();
    await expect(crypto.subtle.exportKey("raw", vault.key)).rejects.toThrow();
    await expect(crypto.subtle.exportKey("raw", await newDeviceKey())).rejects.toThrow();
  });
});

describe("records", () => {
  it("open to what was sealed, and never look the same twice", async () => {
    const vault = await fixedVault();
    const a = await sealRecord(vault, "personas", "ilse", 1, { name: "Ilse" });
    const b = await sealRecord(vault, "personas", "ilse", 1, { name: "Ilse" });
    expect(await openRecord(vault, a)).toEqual({ name: "Ilse" });
    expect(a.id).toBe(b.id);
    expect(hex(a.sealed)).not.toBe(hex(b.sealed));
    expect(JSON.stringify(a)).not.toContain("ilse");
  });

  it("don't open in another place, as another revision, changed, or for another vault", async () => {
    const vault = await fixedVault();
    const record = await sealRecord(vault, "personas", "ilse", 3, { name: "Ilse" });
    const flipped = record.sealed.slice();
    flipped[5]! ^= 1;
    const wrong = [
      { ...record, collection: "settings" },
      { ...record, id: await recordId(vault, "personas", "ren") },
      { ...record, revision: 2 },
      { ...record, sealed: flipped },
    ];
    for (const r of wrong) await expect(openRecord(vault, r)).rejects.toThrow(SealError);
    await expect(openRecord((await newVault()).vault, record)).rejects.toThrow(SealError);
    await expect(openRecord({ ...vault, id: "another" }, record)).rejects.toThrow(SealError);
  });

  it("sealed in format 1 open for ever", async () => {
    const vault = await fixedVault();
    const record = { ...fixture, format: 1 as const, nonce: fromBase64Url(fixture.nonce), sealed: fromBase64Url(fixture.sealed) };
    expect(await openRecord(vault, record)).toEqual({ name: "Ilse", face: Uint8Array.from([1, 2, 3]) });
    expect(await recordId(vault, "personas", "ilse")).toBe(fixture.id);
  });

  it("say so when their format is newer", async () => {
    const vault = await fixedVault();
    const record = await sealRecord(vault, "personas", "ilse", 1, {});
    await expect(openRecord(vault, { ...record, format: 2 as 1 })).rejects.toThrow(/newer/);
  });
});
