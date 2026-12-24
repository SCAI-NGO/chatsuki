// SPDX-License-Identifier: AGPL-3.0-or-later
import { argon2Sync } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import fixture from "./backup-v1.json" with { type: "json" };
import { checkBackup, makeBackup, readBackup, writeBackup } from "../src/backup.ts";
import { type Bytes, fromBase64Url, SealError } from "../src/bytes.ts";
import { newRecoveryKey, writeRecoveryKey } from "../src/recoveryKey.ts";
import { openRecord, sealRecord } from "../src/records.ts";
import { encodeRow } from "../src/rows.ts";
import { isKdfParams, type Kdf, newDeviceKey, newVault, openPasskeySlot, openPassphraseBytes, openWith, passkeySlot, passphraseSlot, recoverySlot, wrapKey } from "../src/vaultKey.ts";

const kdf: Kdf = async (passphrase, { salt, m, t, p }) =>
  new Uint8Array(argon2Sync("argon2id", { message: passphrase, nonce: salt, parallelism: p, tagLength: 32, memory: m, passes: t }));

async function locked(passphrase: string) {
  const { vault, bytes } = await newVault();
  const recovery = newRecoveryKey();
  const slots = [await passphraseSlot(vault.id, bytes, passphrase, kdf), await recoverySlot(vault.id, bytes, recovery)];
  return { vault, bytes, slots, recovery };
}
const joined = (parts: Bytes[]): Bytes => new Uint8Array(Buffer.concat(parts));

describe("a locked vault", () => {
  it("opens with the passphrase and with the recovery key, and says which it was", async () => {
    const { vault, slots, recovery } = await locked("four grey herons");
    const record = await sealRecord(vault, "personas", "a", 1, { name: "Ilse" });
    const byPassphrase = await openWith(vault.id, slots, "four grey herons", kdf);
    const byRecovery = await openWith(vault.id, slots, writeRecoveryKey(recovery).toLowerCase(), kdf);
    expect([byPassphrase?.by, byRecovery?.by]).toEqual(["passphrase", "recovery"]);
    for (const opened of [byPassphrase, byRecovery]) expect(await openRecord(opened!.vault, record)).toEqual({ name: "Ilse" });
  });

  it("opens with nothing else", async () => {
    const { vault, slots } = await locked("four grey herons");
    for (const wrong of ["", "Four grey herons", "four grey herons ", writeRecoveryKey(newRecoveryKey())]) expect(await openWith(vault.id, slots, wrong, kdf)).toBeNull();
    expect(await openWith("another", slots, "four grey herons", kdf)).toBeNull();
  });

  it("takes a passphrase however its accents were typed", async () => {
    const { vault, slots } = await locked("caf\u00e9 noir");
    expect(await openWith(vault.id, slots, "cafe\u0301 noir", kdf)).not.toBeNull();
  });

  it("takes a passphrase that looks like a recovery key", async () => {
    const text = writeRecoveryKey(newRecoveryKey());
    const { vault, slots } = await locked(text);
    expect((await openWith(vault.id, slots, text, kdf))?.by).toBe("passphrase");
  });

  it("opens with a passkey's secret, and only with that one", async () => {
    const { vault, bytes, slots } = await locked("four grey herons");
    const secret = newRecoveryKey();
    const slot = await passkeySlot(vault.id, bytes, secret);
    const record = await sealRecord(vault, "personas", "a", 1, { name: "Ilse" });
    expect(await openRecord((await openPasskeySlot(vault.id, slot, secret))!, record)).toEqual({ name: "Ilse" });
    expect(await openPasskeySlot(vault.id, slot, newRecoveryKey())).toBeNull();
    expect(await openPasskeySlot(vault.id, slot, secret.slice(0, 16))).toBeNull();
    expect(await openPasskeySlot("another", slot, secret)).toBeNull();
    // Neither can stand in for the other, though both are 32 random bytes.
    expect(await openPasskeySlot(vault.id, slots[1]!, secret)).toBeNull();
    expect(await openWith(vault.id, [{ ...slot, kind: "recovery" }], writeRecoveryKey(secret), kdf)).toBeNull();
  });

  it("gives the key's bytes for another slot only for the passphrase", async () => {
    const { vault, bytes, slots, recovery } = await locked("four grey herons");
    expect(await openPassphraseBytes(vault.id, slots, "four grey herons", kdf)).toEqual(bytes);
    for (const wrong of ["four grey hens", writeRecoveryKey(recovery)]) expect(await openPassphraseBytes(vault.id, slots, wrong, kdf)).toBeNull();
  });

  it("doesn't hide that the passphrase's key couldn't be made", async () => {
    const { vault, slots } = await locked("four grey herons");
    await expect(openWith(vault.id, slots, "four grey herons", async () => Promise.reject(new Error("no memory")))).rejects.toThrow("no memory");
  });

  it("asks for no more memory or time than a phone has", async () => {
    const { vault, slots } = await locked("four grey herons");
    const usual = slots[0]!.kdf!;
    expect(isKdfParams(usual)).toBe(true);
    const never = vi.fn<Kdf>();
    for (const bad of [{ m: 4_194_304 }, { t: 1000 }, { p: 64 }, { m: 1 }, { t: 1.5 }, { name: "pbkdf2" }, { salt: new Uint8Array(3) }]) {
      const slot = { ...slots[0]!, kdf: { ...usual, ...bad } as typeof usual };
      expect(await openWith(vault.id, [slot], "four grey herons", never)).toBeNull();
    }
    expect(never).not.toHaveBeenCalled();
  });
});

describe("a backup", () => {
  const made = async () => {
    const all = await locked("four grey herons");
    const { vault, bytes, slots } = all;
    const device = await wrapKey(vault.id, "device", bytes, await newDeviceKey());
    const records = [await sealRecord(vault, "personas", "a", 3, { id: "a", name: "Ilse" }), await sealRecord(vault, "portraits", "p", 1, { id: "p", bytes: Uint8Array.of(1, 2) })];
    return { ...all, records, backup: await makeBackup(vault, [device, ...slots], records, 1_800_000_000_000) };
  };

  it("comes back whole from its file, without the device's slot and with nothing readable", async () => {
    const { vault, backup, records } = await made();
    const file = joined(writeBackup(backup));
    const read = readBackup(file);
    expect(read).toEqual(backup);
    expect(read.records).toEqual(records);
    expect(read.slots.map((s) => s.kind)).toEqual(["passphrase", "recovery"]);
    expect(await checkBackup(vault, read)).toEqual({ madeAt: 1_800_000_000_000 });
    expect(Buffer.from(file).toString("latin1")).not.toMatch(/Ilse|madeAt/);
  });

  it("is never made when nobody could open it", async () => {
    const { vault, bytes } = await locked("x");
    await expect(makeBackup(vault, [await wrapKey(vault.id, "device", bytes, await newDeviceKey())], [], 1)).rejects.toThrow();
  });

  it("notices a record left out, doubled, exchanged for an older one, or another backup's manifest", async () => {
    const { vault, slots, backup, records } = await made();
    const older = await sealRecord(vault, "personas", "a", 2, { id: "a", name: "Else" });
    for (const wrong of [records.slice(1), [...records, records[0]!], [older, records[1]!]]) await expect(checkBackup(vault, { ...backup, records: wrong })).rejects.toThrow(SealError);
    const other = await makeBackup(vault, slots, [older], 1);
    await expect(checkBackup(vault, { ...backup, manifest: other.manifest })).rejects.toThrow(SealError);
    await expect(checkBackup(vault, { ...backup, manifest: records[0]! })).rejects.toThrow(SealError);
  });

  it("refuses a manifest that says nonsense, though its maker knew the passphrase", async () => {
    const { vault, backup, records } = await made();
    for (const row of [null, {}, { madeAt: "now", digest: new Uint8Array(32) }, { madeAt: 1e300, digest: new Uint8Array(32) }, { madeAt: 1, digest: "x" }])
      await expect(checkBackup(vault, { ...backup, records, manifest: await sealRecord(vault, "backup", "manifest", 1, row) })).rejects.toThrow(SealError);
  });

  it("refuses files that are something else, cut off anywhere, or malformed", async () => {
    const { backup } = await made();
    const file = joined(writeBackup(backup));
    expect(() => readBackup(new Uint8Array())).toThrow(SealError);
    expect(() => readBackup(new TextEncoder().encode("PK\u0003\u0004 something else entirely"))).toThrow(SealError);
    // Cut exactly between two records it still reads; the manifest notices.
    const whole = new Set([readBackup(file).records.length]);
    for (let length = 0; length < file.length; length += 37) {
      try {
        whole.add(readBackup(file.slice(0, length)).records.length);
      } catch (e) {
        expect(e).toBeInstanceOf(SealError);
      }
    }
    expect(Math.max(...whole)).toBe(2);
    const block = (row: unknown) => {
      const bytes = encodeRow(row);
      return [new Uint8Array(new Uint32Array([bytes.length]).buffer), bytes];
    };
    const heading = file.slice(0, 18);
    for (const top of [null, [], {}, { ...backup, slots: "x" }, { ...backup, slots: [{ kind: "device" }] }, { ...backup, manifest: null }]) expect(() => readBackup(joined([heading, ...block(top)]))).toThrow(SealError);
    expect(() => readBackup(joined([file, ...block({ collection: 7 }), ...block("x")]))).toThrow(SealError);
  });

  it("of format 1 opens for ever, by both ways", async () => {
    const backup = readBackup(fromBase64Url(fixture.file));
    for (const typed of [fixture.passphrase, fixture.recoveryKey]) {
      const { vault } = (await openWith(backup.vaultId, backup.slots, typed, kdf))!;
      expect(await checkBackup(vault, backup)).toEqual({ madeAt: fixture.madeAt });
      expect(await openRecord(vault, backup.records[0]!)).toEqual({ id: "ilse", name: "Ilse", face: Uint8Array.of(1, 2, 3) });
    }
  });
});
