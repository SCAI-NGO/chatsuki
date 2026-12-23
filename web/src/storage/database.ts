// SPDX-License-Identifier: AGPL-3.0-or-later
import type { SealedRecord, Slot } from "@chatsuki/crypto";

/** The vault's id and its key's slots; the `device` slot's wrapping key beside them, which no script can read out. */
export interface VaultRow {
  row: "vault";
  id: string;
  slots: Slot[];
  deviceKey: CryptoKey;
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

  get(collection: string, id: string): Promise<SealedRecord | undefined> {
    return done(this.db.transaction("records").objectStore("records").get([collection, id]));
  }

  /** Writes the record if the kept one is its predecessor. False: another tab was faster, and nothing was written. */
  async replace(record: SealedRecord): Promise<boolean> {
    const tx = this.db.transaction("records", "readwrite", { durability: "strict" });
    const store = tx.objectStore("records");
    const kept = (await done(store.get([record.collection, record.id]))) as SealedRecord | undefined;
    const next = (kept?.revision ?? 0) + 1 === record.revision;
    if (next) store.put(record);
    await finished(tx);
    return next;
  }

  async delete(collection: string, id: string): Promise<void> {
    const tx = this.db.transaction("records", "readwrite", { durability: "strict" });
    tx.objectStore("records").delete([collection, id]);
    await finished(tx);
  }
}
