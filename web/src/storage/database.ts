// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Bytes, SealedRecord, Slot } from "@chatsuki/crypto";

/** A passkey that opens the vault. Its secret is nowhere: the passkey gives it, for the salt, when somebody allows it. */
export interface Passkey {
  /** The browser's name for it. */
  id: Bytes;
  /** How it is reached, as the browser said: "internal", "usb" and the like. */
  transports: string[];
  addedAt: number;
  /** Not there after the vault got another key: only the passkey itself can wrap the new one. */
  slot?: Slot;
}

/** All of them share one salt, so that the browser can be asked for any of them at once (ADR 0036). */
export interface Passkeys {
  salt: Bytes;
  all: Passkey[];
}

/**
 * The vault's id and its key's slots. Without a lock, the `device` slot's wrapping key stands beside them, which no
 * script can read out; with one, neither the slot nor the key is here.
 */
export interface VaultRow {
  row: "vault";
  id: string;
  slots: Slot[];
  deviceKey?: CryptoKey;
  passkeys?: Passkeys;
}

/** The vault this tab opened isn't the one in the database any more: another tab changed its key or deleted it. */
export class VaultGone extends Error {
  override name = "VaultGone";
}

const done = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

const finished = (tx: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = tx.onerror = () => reject(tx.error ?? new DOMException("The transaction was aborted.", "AbortError"));
  });

/** The database: sealed records and the vault's row. It knows nothing of what is in them. */
export class Database {
  private constructor(private db: IDBDatabase) {}

  static async open(name = "chatsuki"): Promise<Database> {
    const request = indexedDB.open(name, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("records", { keyPath: ["collection", "id"] });
      request.result.createObjectStore("vault", { keyPath: "row" });
    };
    const db = await done(request);
    // Another tab brings a newer version: let it.
    db.onversionchange = () => db.close();
    return new Database(db);
  }

  close(): void {
    this.db.close();
  }

  vault(): Promise<VaultRow | undefined> {
    return done(this.db.transaction("vault").objectStore("vault").get("vault"));
  }

  /** Keeps the vault's row if there is none yet, and says which one holds: two tabs may start at once. */
  async addVault(row: VaultRow): Promise<VaultRow> {
    const tx = this.db.transaction("vault", "readwrite", { durability: "strict" });
    const store = tx.objectStore("vault");
    const kept = (await done(store.get("vault"))) as VaultRow | undefined;
    if (!kept) store.add(row);
    await finished(tx);
    return kept ?? row;
  }

  list(collection: string): Promise<SealedRecord[]> {
    return done(this.db.transaction("records").objectStore("records").getAll(IDBKeyRange.bound([collection], [collection, []])));
  }

  /** The sealed ids alone. */
  async names(collection: string): Promise<string[]> {
    const keys = await done(this.db.transaction("records").objectStore("records").getAllKeys(IDBKeyRange.bound([collection], [collection, []])));
    return (keys as [string, string][]).map(([, id]) => id);
  }

  get(collection: string, id: string): Promise<SealedRecord | undefined> {
    return done(this.db.transaction("records").objectStore("records").get([collection, id]));
  }

  /** The vault's row and every record, as they were at one moment. */
  async all(): Promise<{ row: VaultRow | undefined; records: SealedRecord[] }> {
    const tx = this.db.transaction(["records", "vault"]);
    const [row, records] = await Promise.all([done(tx.objectStore("vault").get("vault")), done(tx.objectStore("records").getAll())]);
    return { row, records };
  }

  /** A transaction on both, for as long as the vault is this one: nothing sealed for another may be written. */
  private async change(vaultId: string): Promise<{ tx: IDBTransaction; records: IDBObjectStore; vault: IDBObjectStore }> {
    const tx = this.db.transaction(["records", "vault"], "readwrite", { durability: "strict" });
    const vault = tx.objectStore("vault");
    const row = (await done(vault.get("vault"))) as VaultRow | undefined;
    if (row?.id !== vaultId) throw new VaultGone("The vault was changed in another tab.");
    return { tx, records: tx.objectStore("records"), vault };
  }

  /**
   * Writes and deletes these, in one step, if every record in `seen` still has the revision given there (0: there is
   * none). False: another tab was faster, and nothing was written.
   */
  async write(vaultId: string, seen: readonly Pick<SealedRecord, "collection" | "id" | "revision">[], puts: readonly SealedRecord[], deletes: readonly Pick<SealedRecord, "collection" | "id">[]): Promise<boolean> {
    const { tx, records } = await this.change(vaultId);
    const kept = await Promise.all(seen.map((r) => done<SealedRecord | undefined>(records.get([r.collection, r.id]))));
    const next = kept.every((r, i) => (r?.revision ?? 0) === seen[i]!.revision);
    if (next) {
      for (const record of puts) records.put(record);
      for (const { collection, id } of deletes) records.delete([collection, id]);
    }
    await finished(tx);
    return next;
  }

  /**
   * Puts this row and these records in place of everything, in one step: a crash leaves the old or the new, never a
   * mixture. False: `seen` isn't what is kept any more, and nothing was written.
   */
  async exchange(vaultId: string, seen: readonly SealedRecord[], row: VaultRow, next: readonly SealedRecord[]): Promise<boolean> {
    const { tx, records, vault } = await this.change(vaultId);
    // Every sealing has its own nonce, so equal nonces mean nothing was written since.
    const nonces = (all: readonly SealedRecord[]) => all.map((r) => r.nonce.join()).sort().join(" ");
    const same = nonces((await done(records.getAll())) as SealedRecord[]) === nonces(seen);
    if (same) {
      records.clear();
      for (const record of next) records.put(record);
      vault.put(row);
    }
    await finished(tx);
    return same;
  }

  /** Changes how the vault opens, not its key. */
  async changePasskeys(vaultId: string, next: (kept: Passkeys | undefined) => Passkeys): Promise<void> {
    const { tx, vault } = await this.change(vaultId);
    const { passkeys, ...row } = (await done(vault.get("vault"))) as VaultRow;
    vault.put({ ...row, passkeys: next(passkeys) });
    await finished(tx);
  }

  /** Deletes the vault's key and every record. Whatever still lies about on the disk can't be opened any more. */
  async clear(): Promise<void> {
    const tx = this.db.transaction(["records", "vault"], "readwrite", { durability: "strict" });
    tx.objectStore("vault").clear();
    tx.objectStore("records").clear();
    await finished(tx);
  }
}
