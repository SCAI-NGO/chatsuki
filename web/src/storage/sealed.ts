// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  type Backup,
  type Bytes,
  type Kdf,
  makeBackup,
  newDeviceKey,
  newVault,
  openRecord,
  openSlot,
  openSlotBytes,
  openWith,
  passphraseSlot,
  readBackup,
  checkBackup,
  recordId,
  type RecoveryKey,
  recoverySlot,
  SealError,
  type SealedRecord,
  sealRecord,
  type Slot,
  type Vault,
  wrapKey,
  writeBackup,
} from "@chatsuki/crypto";
import { argon2id } from "./argon2";
import { Database, VaultGone, type VaultRow } from "./database";
import type { Kept, RecordType, Storage } from "./records";

/** Between the app's tabs: a collection changed, somebody is using the app, or everything has to be opened anew. */
type Message = { changed: string } | "active" | "reopen";

/** A backup whose key is at hand and whose records are all there. */
export interface OpenedBackup {
  vault: Vault;
  madeAt: number;
  records: SealedRecord[];
}

/** The storage in this browser, and what can be done with all of it. */
export interface Vaulted extends Storage {
  /** Whether it takes a passphrase to open it. */
  readonly locked: boolean;
  /** What opened it: "device" where there is no lock. */
  readonly openedBy: "device" | "passphrase" | "recovery";
  /**
   * Makes the passphrase and the recovery key the only ways in. Everything is sealed anew under another vault key: the
   * old one lay beside the data, or could be known to whoever knew the old passphrase.
   */
  lock(passphrase: string, recovery: RecoveryKey): Promise<void>;
  /** Takes the lock away, again with a new key. */
  unlock(): Promise<void>;
  /** Whether this passphrase (not the recovery key) opens it. */
  opens(passphrase: string): Promise<boolean>;
  /** Everything as one file. Without a lock it needs a passphrase of its own. */
  backup(madeAt: number, passphrase?: string): Promise<Blob>;
  /** Puts a backup in place of everything here. How this device opens stays as it is. */
  restore(from: OpenedBackup): Promise<void>;
  /** Tells the other tabs. */
  tell(message: "active" | "reopen"): void;
  onMessage(heard: (message: "active" | "reopen") => void): void;
  close(): void;
}

const deviceSlotOf = (row: VaultRow) => row.slots.find((s) => s.kind === "device");

async function deviceRow(vault: Vault, bytes: Bytes): Promise<VaultRow> {
  const deviceKey = await newDeviceKey();
  return { row: "vault", id: vault.id, slots: [await wrapKey(vault.id, "device", bytes, deviceKey)], deviceKey };
}

/** A vault nobody has used, with its row; its key's bytes are gone once the row is made. */
async function freshVault(rowOf: (vault: Vault, bytes: Bytes) => Promise<VaultRow>): Promise<{ vault: Vault; row: VaultRow }> {
  const { vault, bytes } = await newVault();
  try {
    return { vault, row: await rowOf(vault, bytes) };
  } finally {
    bytes.fill(0);
  }
}

/** The same record under another vault's key. The id it is known by is in it, so nothing has to know its kind. */
async function sealAgain(from: Vault, to: Vault, record: SealedRecord, revisionFor: (id: string) => Promise<number> = async () => record.revision): Promise<SealedRecord> {
  const row = (await openRecord(from, record)) as Partial<Kept> | null;
  if (typeof row?.id !== "string") throw new SealError("A record has no id.");
  return sealRecord(to, record.collection, row.id, await revisionFor(row.id), row);
}

/** Opens a backup's file with its passphrase or recovery key. Null: neither fits. */
export async function openBackup(file: Blob, typed: string, kdf: Kdf = argon2id): Promise<OpenedBackup | null> {
  const backup: Backup = readBackup(new Uint8Array(await file.arrayBuffer()));
  const opened = await openWith(backup.vaultId, backup.slots, typed, kdf);
  if (!opened) return null;
  return { vault: opened.vault, records: backup.records, ...(await checkBackup(opened.vault, backup)) };
}

/** Deletes the key and all data, also of a storage that nobody can open any more. */
export async function destroyStorage(name = "chatsuki"): Promise<void> {
  const db = await Database.open(name);
  await db.clear();
  db.close();
  const channel = new BroadcastChannel(`${name}-changes`);
  channel.postMessage("reopen" satisfies Message);
  channel.close();
}

/**
 * Records in this browser, sealed before they reach its database (docs/security-architecture.md). Null: it is locked,
 * and what was typed (if anything) is neither its passphrase nor its recovery key.
 */
export async function openStorage(name = "chatsuki", typed?: string, kdf: Kdf = argon2id): Promise<Vaulted | null> {
  const db = await Database.open(name);
  let row = (await db.vault()) ?? (await db.addVault((await freshVault(deviceRow)).row));
  const slot = deviceSlotOf(row);
  let opened: { vault: Vault; by: Vaulted["openedBy"] } | null = null;
  if (slot) {
    if (!row.deviceKey) throw new SealError("The device's key is missing.");
    opened = { vault: await openSlot(row.id, slot, row.deviceKey), by: "device" };
  } else if (typed !== undefined) {
    opened = await openWith(row.id, row.slots, typed, kdf);
  }
  if (!opened) {
    db.close();
    return null;
  }
  let { vault } = opened;
  const openedBy = opened.by;

  const channel = new BroadcastChannel(`${name}-changes`);
  const watchers = new Set<(collection: string) => void>();
  const listeners = new Set<(message: "active" | "reopen") => void>();
  channel.onmessage = ({ data }: MessageEvent<Message>) => {
    if (typeof data === "string") listeners.forEach((l) => l(data));
    else watchers.forEach((w) => w(data.changed));
  };
  const post = (message: Message) => channel.postMessage(message);

  // While everything is sealed anew, reading and writing wait; what had begun before is done again with the new key.
  let exchanging: Promise<unknown> = Promise.resolve();
  async function steady<T>(work: (vault: Vault) => Promise<T>): Promise<T> {
    for (;;) {
      await exchanging;
      const used = vault;
      try {
        const result = await work(used);
        await exchanging;
        if (used === vault) return result;
      } catch (e) {
        await exchanging;
        if (used === vault) throw e;
      }
    }
  }

  /** Replaces the vault's row, its records or both, however often another tab writes in between. */
  function exchange(next: (records: SealedRecord[]) => Promise<{ vault: Vault; row: VaultRow; records: SealedRecord[] }>): Promise<void> {
    const work = exchanging.then(async () => {
      for (let tries = 0; tries < 10; tries++) {
        const kept = await db.all();
        if (kept.row?.id !== vault.id) throw new VaultGone("The vault was changed in another tab.");
        const made = await next(kept.records);
        if (await db.exchange(vault.id, kept.records, made.row, made.records)) {
          ({ vault, row } = made);
          return;
        }
      }
      throw new Error("Another tab keeps writing.");
    });
    exchanging = work.catch(() => {});
    return work;
  }

  /** Everything sealed anew for a new vault that opens as `rowOf` says. */
  async function changeKey(rowOf: (vault: Vault, bytes: Bytes) => Promise<VaultRow>): Promise<void> {
    const fresh = await freshVault(rowOf);
    await exchange(async (records) => ({ ...fresh, records: await Promise.all(records.map((r) => sealAgain(vault, fresh.vault, r))) }));
    post("reopen");
  }

  // Sealing takes time in which another tab may write. So the revision is checked when writing, and a record that has
  // moved on is read and changed again.
  const write = <T extends Kept>(type: RecordType<T>, id: string, next: (kept: T | undefined) => T | undefined): Promise<T | undefined> =>
    steady(async (vault) => {
      const place = await recordId(vault, type.collection, id);
      for (let tries = 0; tries < 10; tries++) {
        const kept = await db.get(type.collection, place);
        const record = next(kept && type.read(await openRecord(vault, kept)));
        if (!record) return undefined;
        if (await db.replace(vault.id, await sealRecord(vault, type.collection, id, (kept?.revision ?? 0) + 1, record))) {
          post({ changed: type.collection });
          return record;
        }
      }
      throw new Error("Another tab keeps writing the same record.");
    });

  return {
    get locked() {
      return !deviceSlotOf(row);
    },
    openedBy,
    lock: (passphrase, recovery) =>
      changeKey(async ({ id }, bytes) => ({ row: "vault", id, slots: [await passphraseSlot(id, bytes, passphrase, kdf), await recoverySlot(id, bytes, recovery)] })),
    unlock: () => changeKey(deviceRow),
    opens: async (passphrase) => (await openWith(row.id, row.slots, passphrase, kdf))?.by === "passphrase",
    backup: (madeAt, passphrase) =>
      steady(async (vault) => {
        const kept = await db.all();
        if (kept.row?.id !== vault.id) throw new VaultGone("The vault was changed in another tab.");
        let slots: Slot[] = kept.row.slots;
        const device = deviceSlotOf(kept.row);
        if (device && kept.row.deviceKey && passphrase !== undefined) {
          const bytes = await openSlotBytes(vault.id, device, kept.row.deviceKey);
          slots = [await passphraseSlot(vault.id, bytes, passphrase, kdf)];
          bytes.fill(0);
        }
        return new Blob(writeBackup(await makeBackup(vault, slots, kept.records, madeAt)), { type: "application/octet-stream" });
      }),
    async restore(from) {
      await exchange(async (kept) => {
        // Above every revision there was, here and in the backup: none is ever used twice for one record.
        const highest = new Map(kept.map((r) => [`${r.collection}/${r.id}`, r.revision]));
        const records = from.records.map((r) =>
          sealAgain(from.vault, vault, r, async (id) => Math.max(highest.get(`${r.collection}/${await recordId(vault, r.collection, id)}`) ?? 0, r.revision) + 1),
        );
        return { vault, row, records: await Promise.all(records) };
      });
      post("reopen");
    },
    list: (type) =>
      steady(async (vault) => {
        const records = await db.list(type.collection);
        return Promise.all(records.map(async (r) => type.read(await openRecord(vault, r))));
      }),
    get: (type, id) =>
      steady(async (vault) => {
        const record = await db.get(type.collection, await recordId(vault, type.collection, id));
        return record && type.read(await openRecord(vault, record));
      }),
    async put(type, record) {
      await write(type, record.id, () => record);
    },
    change: (type, id, change) => write(type, id, (kept) => kept && { ...kept, ...change }),
    delete: (type, id) =>
      steady(async (vault) => {
        await db.delete(vault.id, type.collection, await recordId(vault, type.collection, id));
        post({ changed: type.collection });
      }),
    watch(collection, changed) {
      const watcher = (c: string) => c === collection && changed();
      watchers.add(watcher);
      return () => watchers.delete(watcher);
    },
    tell: post,
    onMessage: (heard) => void listeners.add(heard),
    close() {
      channel.close();
      db.close();
    },
  };
}
