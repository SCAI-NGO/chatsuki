// SPDX-License-Identifier: AGPL-3.0-or-later
import { newDeviceKey, newVault, openRecord, openSlot, recordId, sealRecord, SealError, type Vault, wrapKey } from "@chatsuki/crypto";
import { Database } from "./database";
import type { Kept, RecordType, Storage } from "./records";

async function openVault(db: Database): Promise<Vault> {
  let row = await db.vault();
  if (!row) {
    const { vault, bytes } = await newVault();
    const deviceKey = await newDeviceKey();
    row = await db.addVault({ row: "vault", id: vault.id, slots: [await wrapKey(vault.id, "device", bytes, deviceKey)], deviceKey });
    bytes.fill(0);
  }
  const slot = row.slots.find((s) => s.kind === "device");
  if (!slot) throw new SealError("This vault has no slot for this device.");
  return openSlot(row.id, slot, row.deviceKey);
}

/** Records in this browser, sealed before they reach its database (docs/security-architecture.md). */
export async function openStorage(name = "chatsuki"): Promise<Storage & { close(): void }> {
  const db = await Database.open(name);
  const vault = await openVault(db);
  const channel = new BroadcastChannel(`${name}-changes`);
  const watchers = new Set<(collection: string) => void>();
  channel.onmessage = ({ data }: MessageEvent<string>) => watchers.forEach((w) => w(data));

  // Sealing takes time in which another tab may write. So the revision is checked when writing, and a record that has
  // moved on is read and changed again.
  async function write<T extends Kept>(type: RecordType<T>, id: string, next: (kept: T | undefined) => T | undefined): Promise<T | undefined> {
    const place = await recordId(vault, type.collection, id);
    for (let tries = 0; tries < 10; tries++) {
      const kept = await db.get(type.collection, place);
      const record = next(kept && type.read(await openRecord(vault, kept)));
      if (!record) return undefined;
      if (await db.replace(await sealRecord(vault, type.collection, id, (kept?.revision ?? 0) + 1, record))) {
        channel.postMessage(type.collection);
        return record;
      }
    }
    throw new Error("Another tab keeps writing the same record.");
  }

  return {
    async list(type) {
      const records = await db.list(type.collection);
      return Promise.all(records.map(async (r) => type.read(await openRecord(vault, r))));
    },
    async get(type, id) {
      const record = await db.get(type.collection, await recordId(vault, type.collection, id));
      return record && type.read(await openRecord(vault, record));
    },
    async put(type, record) {
      await write(type, record.id, () => record);
    },
    change: (type, id, change) => write(type, id, (kept) => kept && { ...kept, ...change }),
    async delete(type, id) {
      await db.delete(type.collection, await recordId(vault, type.collection, id));
      channel.postMessage(type.collection);
    },
    watch(collection, changed) {
      const watcher = (c: string) => c === collection && changed();
      watchers.add(watcher);
      return () => watchers.delete(watcher);
    },
    close() {
      channel.close();
      db.close();
    },
  };
}
