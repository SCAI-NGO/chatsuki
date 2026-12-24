// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  type Backup,
  type Bytes,
  type Kdf,
  makeBackup,
  newDeviceKey,
  newVault,
  openPasskeySlot,
  openPassphraseBytes,
  openRecord,
  openSlot,
  openSlotBytes,
  openWith,
  passkeySlot,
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
import { Database, type Passkeys, VaultGone, type VaultRow } from "./database";
import { connectionCollections, type Kept, type Place, type RecordType, type Storage, type SyncRule } from "./records";
import { entryId, entryType, noted } from "../sync/entry";
import { merge, type Row, sameRow } from "../sync/merge";

/** Between the app's tabs: a record changed, somebody is using the app, or everything has to be opened anew. */
type Message = { changed: Place[] } | "active" | "reopen";

/** A backup whose key is at hand and whose records are all there. */
export interface OpenedBackup {
  vault: Vault;
  madeAt: number;
  records: SealedRecord[];
}

/** What a passkey said when the browser asked it: which one it is, and its secret for the salt. */
export interface PasskeyAnswer {
  id: Bytes;
  secret: Bytes;
  transports?: string[];
}

/** The storage in this browser, and what can be done with all of it. */
export interface Vaulted extends Storage {
  /** Whether it takes a passphrase to open it. */
  readonly locked: boolean;
  /** What opened it: "device" where there is no lock. */
  readonly openedBy: "device" | "passphrase" | "recovery" | "passkey";
  /**
   * Makes the passphrase and the recovery key the only ways in, until the passkeys there were are confirmed.
   * Everything is sealed anew under another vault key: the old one lay beside the data, or could be known to whoever
   * knew the old passphrase.
   */
  lock(passphrase: string, recovery: RecoveryKey): Promise<void>;
  /** Takes the lock away, again with a new key. */
  unlock(): Promise<void>;
  /** Whether this passphrase (not the recovery key) opens it. */
  opens(passphrase: string): Promise<boolean>;
  /** Whether this recovery key opens it. */
  recovers(written: string): Promise<boolean>;
  /** The passkeys, and the salt to ask them with. */
  passkeys(): Promise<Passkeys>;
  /** Lets a passkey open it as well, a new one or one from before the lock changed. False: it is another passphrase. */
  addPasskey(passphrase: string, salt: Bytes, answer: PasskeyAnswer, addedAt: number): Promise<boolean>;
  removePasskey(id: Bytes): Promise<void>;
  /** Everything as one file. Without a lock it needs a passphrase of its own. */
  backup(madeAt: number, passphrase?: string): Promise<Blob>;
  /** Puts a backup in place of everything here. How this device opens stays as it is. */
  restore(from: OpenedBackup): Promise<void>;
  /**
   * Reads the records at these places and writes what `work` makes of them (null: deletes it), in one step. `work` may
   * run again if another tab writes in between.
   */
  edit(places: readonly Place[], work: (rows: (Row | undefined)[]) => readonly (Place & { row: Row | null })[]): Promise<void>;
  /** Every record a type keeps, with fields this version doesn't know. */
  rows(collection: string): Promise<Row[]>;
  /** The ids of all records of a collection. Only those that aren't among `known` are opened, a few at a time. */
  ids(collection: string, known?: Iterable<string>): Promise<string[]>;
  /** Calls back after every write, of this tab as well. */
  follow(heard: (places: readonly Place[]) => void): () => void;
  /** Tells the other tabs. */
  tell(message: "active" | "reopen"): void;
  onMessage(heard: (message: "active" | "reopen") => void): void;
  close(): void;
}

/** Enough that thousands go quickly, few enough that other writing gets its turn. */
const addedAtOnce = 200;
/** Records that may be large. */
const openedAtOnce = 20;

/** Whether it belongs into a backup: what is about this device's connection means nothing elsewhere. */
const ofPerson = (r: SealedRecord) => !connectionCollections.includes(r.collection);

const deviceSlotOf = (row: VaultRow) => row.slots.find((s) => s.kind === "device");

async function deviceRow(vault: Vault, bytes: Bytes): Promise<VaultRow> {
  const deviceKey = await newDeviceKey();
  return { row: "vault", id: vault.id, slots: [await wrapKey(vault.id, "device", bytes, deviceKey)], deviceKey };
}

const sameBytes = (a: Bytes, b: Bytes) => a.length === b.length && a.every((x, i) => x === b[i]);
const randomSalt = (): Bytes => crypto.getRandomValues(new Uint8Array(32));
const noPasskeys = (): Passkeys => ({ salt: randomSalt(), all: [] });

/** The passkeys for a vault with another key: known, but nothing they open yet, and with another salt. */
const unconfirmed = (kept: Passkeys | undefined): Passkeys | undefined => kept && { salt: randomSalt(), all: kept.all.map(({ slot: _, ...p }) => p) };

/** The passkeys of an app that is locked, or none. */
export async function lockedPasskeys(name = "chatsuki"): Promise<Passkeys | undefined> {
  const db = await Database.open(name);
  try {
    return (await db.vault())?.passkeys;
  } finally {
    db.close();
  }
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
 * and what was given (if anything) is neither its passphrase nor its recovery key nor one of its passkeys.
 */
export async function openStorage(name = "chatsuki", given?: string | PasskeyAnswer, kdf: Kdf = argon2id): Promise<Vaulted | null> {
  const db = await Database.open(name);
  let row = (await db.vault()) ?? (await db.addVault((await freshVault(deviceRow)).row));
  const slot = deviceSlotOf(row);
  let opened: { vault: Vault; by: Vaulted["openedBy"] } | null = null;
  if (slot) {
    if (!row.deviceKey) throw new SealError("The device's key is missing.");
    opened = { vault: await openSlot(row.id, slot, row.deviceKey), by: "device" };
  } else if (typeof given === "string") {
    opened = await openWith(row.id, row.slots, given, kdf);
  } else if (given) {
    const passkey = row.passkeys?.all.find((p) => sameBytes(p.id, given.id));
    const vault = passkey?.slot && (await openPasskeySlot(row.id, passkey.slot, given.secret));
    if (vault) opened = { vault, by: "passkey" };
  }
  if (!opened) {
    db.close();
    return null;
  }
  let { vault } = opened;
  const openedBy = opened.by;

  const channel = new BroadcastChannel(`${name}-changes`);
  const watchers = new Set<(places: readonly Place[]) => void>();
  const followers = new Set<(places: readonly Place[]) => void>();
  const listeners = new Set<(message: "active" | "reopen") => void>();
  channel.onmessage = ({ data }: MessageEvent<Message>) => {
    if (typeof data === "string") listeners.forEach((l) => l(data));
    else {
      watchers.forEach((w) => w(data.changed));
      followers.forEach((f) => f(data.changed));
    }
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
  function exchange(next: (records: SealedRecord[], row: VaultRow) => Promise<{ vault: Vault; row: VaultRow; records: SealedRecord[] }>): Promise<void> {
    const work = exchanging.then(async () => {
      for (let tries = 0; tries < 10; tries++) {
        const kept = await db.all();
        if (kept.row?.id !== vault.id) throw new VaultGone("The vault was changed in another tab.");
        const made = await next(kept.records, kept.row);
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
    const rowAfter = (kept: VaultRow): VaultRow => {
      const passkeys = fresh.row.deviceKey ? undefined : unconfirmed(kept.passkeys);
      return passkeys ? { ...fresh.row, passkeys } : fresh.row;
    };
    await exchange(async (records, kept) => ({ vault: fresh.vault, row: rowAfter(kept), records: await Promise.all(records.map((r) => sealAgain(vault, fresh.vault, r))) }));
    post("reopen");
  }

  // Sealing takes time in which another tab may write. So the revisions are checked when writing, and what has moved on
  // is read and changed again.
  const edit = (places: readonly Place[], work: (rows: (Row | undefined)[]) => readonly (Place & { row: Row | null })[]): Promise<Place[]> =>
    steady(async (vault) => {
      const names = new Map<string, Promise<{ collection: string; id: string }>>();
      const nameOf = ({ collection, id }: Place) => {
        const key = entryId({ collection, id });
        if (!names.has(key)) names.set(key, recordId(vault, collection, id).then((name) => ({ collection, id: name })));
        return names.get(key)!;
      };
      for (let tries = 0; tries < 10; tries++) {
        const kept = new Map<string, SealedRecord | undefined>();
        const read = async (place: Place) => {
          const { collection, id } = await nameOf(place);
          const record = await db.get(collection, id);
          kept.set(entryId(place), record);
          return record;
        };
        const changes = work(await Promise.all(places.map(async (p) => read(p).then((r) => r && (openRecord(vault, r) as Promise<Row>)))));
        if (changes.length === 0) return [];
        for (const c of changes) if (!kept.has(entryId(c))) await read(c);
        const seen = await Promise.all([...kept.keys()].map(async (key) => ({ ...(await names.get(key)!), revision: kept.get(key)?.revision ?? 0 })));
        const puts = changes.filter((c) => c.row !== null).map((c) => sealRecord(vault, c.collection, c.id, (kept.get(entryId(c))?.revision ?? 0) + 1, c.row));
        const deletes = changes.filter((c) => c.row === null).map(nameOf);
        if (await db.write(vault.id, seen, await Promise.all(puts), await Promise.all(deletes))) return changes.map(({ collection, id }) => ({ collection, id }));
      }
      throw new Error("Another tab keeps writing the same record.");
    });

  const wrote = (places: Place[]) => {
    if (places.length === 0) return;
    post({ changed: places });
    followers.forEach((f) => f(places));
  };

  /** A change by the person here. What the server has to hear of it is noted in the same step. */
  async function write(place: Place, next: (kept: Row | undefined) => { row: Row | null; copies?: Row[]; merged?: boolean } | undefined): Promise<Row | undefined> {
    let result: Row | undefined;
    let merged = false;
    const entryPlace = { collection: entryType.collection, id: entryId(place) };
    const places = await edit([place, entryPlace], ([kept, entry]) => {
      const made = next(kept);
      result = made?.row ?? undefined;
      merged = made?.merged ?? false;
      if (!made) return [];
      const changes = [{ ...place, row: made.row }, ...(made.copies ?? []).map((row) => ({ collection: place.collection, id: row.id, row }))];
      return entry ? [...changes, { ...entryPlace, row: { ...noted(entryType.read(entry), kept, made.row ?? undefined) } }] : changes;
    });
    wrote(places);
    // It isn't just what this tab wrote, so it has to look as well.
    if (merged) watchers.forEach((w) => w(places));
    return result;
  }

  return {
    get locked() {
      return !deviceSlotOf(row);
    },
    openedBy,
    lock: (passphrase, recovery) =>
      changeKey(async ({ id }, bytes) => ({ row: "vault", id, slots: [await passphraseSlot(id, bytes, passphrase, kdf), await recoverySlot(id, bytes, recovery)] })),
    unlock: () => changeKey(deviceRow),
    opens: async (passphrase) => (await openWith(row.id, row.slots, passphrase, kdf))?.by === "passphrase",
    recovers: async (written) => (await openWith(row.id, row.slots.filter((s) => s.kind === "recovery"), written, kdf)) !== null,
    passkeys: async () => (await db.vault())?.passkeys ?? noPasskeys(),
    addPasskey: (passphrase, salt, { id, secret, transports = [] }, addedAt) =>
      steady(async (vault) => {
        const bytes = await openPassphraseBytes(vault.id, row.slots, passphrase, kdf);
        if (!bytes) return false;
        const slot = await passkeySlot(vault.id, bytes, secret);
        bytes.fill(0);
        await db.changePasskeys(vault.id, (kept = { salt, all: [] }) => {
          // Asked with a salt that isn't the vault's, it would never open anything.
          if (!sameBytes(kept.salt, salt)) throw new VaultGone("The passkeys were changed in another tab.");
          const before = kept.all.find((p) => sameBytes(p.id, id));
          const others = kept.all.filter((p) => p !== before);
          return { salt, all: [...others, before ? { ...before, slot } : { id, transports, addedAt, slot }] };
        });
        return true;
      }),
    removePasskey: (id) => steady((vault) => db.changePasskeys(vault.id, (kept = noPasskeys()) => ({ ...kept, all: kept.all.filter((p) => !sameBytes(p.id, id)) }))),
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
        return new Blob(writeBackup(await makeBackup(vault, slots, kept.records.filter(ofPerson), madeAt)), { type: "application/octet-stream" });
      }),
    async restore(from) {
      await exchange(async (kept, row) => {
        // Above every revision there was, here and in the backup: none is ever used twice for one record.
        const highest = new Map(kept.map((r) => [`${r.collection}/${r.id}`, r.revision]));
        const records = from.records.filter(ofPerson).map((r) =>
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
      await write({ collection: type.collection, id: record.id }, () => ({ row: { ...record } as unknown as Row }));
    },
    async add(type, records, done) {
      let added = 0;
      for (let from = 0; from < records.length; from += addedAtOnce) {
        const some = records.slice(from, from + addedAtOnce);
        const places = some.map(({ id }) => ({ collection: type.collection, id }));
        const written = await edit([...places, ...places.map((p) => ({ collection: entryType.collection, id: entryId(p) }))], (kept) =>
          some.flatMap((record, i) => {
            if (kept[i]) return [];
            const row = { ...record } as unknown as Row;
            const entry = kept[some.length + i];
            return [{ ...places[i]!, row }, ...(entry ? [{ collection: entryType.collection, id: entry.id, row: { ...noted(entryType.read(entry), undefined, row) } }] : [])];
          }),
        );
        added += written.filter((p) => p.collection === type.collection).length;
        wrote(written);
        if (written.length > 0) watchers.forEach((w) => w(written));
        done?.(from + some.length);
      }
      return added;
    },
    change: async <T extends Kept>(type: RecordType<T>, id: string, change: Partial<T>, from?: Partial<T>) => {
      const row = await write({ collection: type.collection, id }, (raw) => {
        if (!raw) return undefined;
        const kept = type.read(raw) as T & Row;
        const mine = { ...kept, ...change };
        if (!from || !type.sync) return { row: mine };
        const before = Object.fromEntries(Object.keys(change).map((f) => [f, f in from ? from[f as keyof T] : kept[f]]));
        const { row, copies } = merge(type.sync as unknown as SyncRule<Row>, before, mine, kept);
        return { row, copies, merged: copies.length > 0 || !sameRow(row, mine) };
      });
      return row && type.read(row);
    },
    async delete(type, id) {
      await write({ collection: type.collection, id }, () => ({ row: null }));
    },
    async edit(places, work) {
      const changed = await edit(places, work);
      wrote(changed);
      // It came from elsewhere, so this tab has to look as well.
      if (changed.length > 0) watchers.forEach((w) => w(changed));
    },
    rows: (collection) => steady(async (vault) => Promise.all((await db.list(collection)).map(async (r) => (await openRecord(vault, r)) as Row))),
    ids: (collection, known = []) =>
      steady(async (vault) => {
        const names = new Map(await Promise.all([...known].map(async (id) => [await recordId(vault, collection, id), id] as const)));
        const kept = await db.names(collection);
        const strangers = kept.filter((name) => !names.has(name));
        for (let from = 0; from < strangers.length; from += openedAtOnce) {
          await Promise.all(
            strangers.slice(from, from + openedAtOnce).map(async (name) => {
              const record = await db.get(collection, name);
              if (record) names.set(name, ((await openRecord(vault, record)) as Row).id);
            }),
          );
        }
        return kept.flatMap((name) => names.get(name) ?? []);
      }),
    follow(heard) {
      followers.add(heard);
      return () => followers.delete(heard);
    },
    watch(collection, changed) {
      const watcher = (places: readonly Place[]) => places.some((p) => p.collection === collection) && changed();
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
