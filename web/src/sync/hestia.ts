// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Hestia, HestiaOptions, OpenedRecord, TokenStore } from "hestia-client";
import { noiseWorker } from "../net/noise";
import { argon2id } from "../storage/argon2";
import { type Kept, recordType, type Storage } from "../storage/records";
import { type Remote, RemoteError, type RemoteRecord } from "./remote";
import { recoveryType } from "./recovery";
import { syncedTypes } from "./types";

/** Where Chatsuki's data lies on every Hestia. Another name would be another, empty place: it stays. */
const domain = "chatsuki.data";

/** Where Hestia sends people back to. It has to be the same each time. */
export const arrivalPath = "/settings/devices";

export type MakeHestia = (server: string, store: TokenStore) => Promise<Hestia>;

/** Loaded only by who uses a server: most of it is of no use to the others. */
export const makeHestia: MakeHestia = async (server, store) => {
  const { createHestia } = await import("hestia-client");
  // Hestia's own stretching would be WebAssembly on the page, which the server's policy forbids. What comes here is
  // text in ASCII: the secret of `Connection`.
  const stretch: HestiaOptions["stretch"] = (bytes, { salt, memory, passes }) => argon2id(new TextDecoder().decode(bytes), { name: "argon2id", salt: new Uint8Array(salt), m: memory, t: passes, p: 1 });
  return createHestia({
    server,
    app: { name: "Chatsuki", domain },
    // Who makes the calls somebody sends their way (net/hestia.ts): "proxy" is the server, "link" a computer at home.
    scopes: ["records", "proxy", "link"],
    collections: [...new Set([...syncedTypes, recoveryType].map((t) => t.collection))],
    redirectUri: window.location.origin + arrivalPath,
    store,
    stretch,
    linkWorker: noiseWorker,
  });
};

const accessType = recordType<Kept & { value: unknown }>("device", { value: [null, () => true] });
const accessId = (key: string) => `hestia:${key}`;

/** What hestia-client keeps, its tokens and the wrapped key, sealed like everything else: locked, no script finds it. */
export const sealedStore = (storage: Storage): TokenStore => ({
  get: async (key) => (await storage.get(accessType, accessId(key)))?.value ?? undefined,
  set: (key, value) => storage.put(accessType, { id: accessId(key), value }),
  delete: (key) => storage.delete(accessType, accessId(key)),
});

/** An error hestia-client throws on purpose; undefined for any other. */
export const errorOf = (e: unknown) => (e instanceof Error && e.name === "HestiaError" ? (e as Error & { code: string; status?: number }) : undefined);

/** What hestia-client throws, as the engine knows it. */
export function problemOf(e: unknown): unknown {
  const found = errorOf(e);
  if (!found) return e;
  switch (found.code) {
    case "unreachable":
      // Insufficient Storage: waiting doesn't help.
      return new RemoteError(found.status === 507 ? "full" : "unreachable", { cause: e });
    case "signed_out":
      return new RemoteError("signedOut", { cause: e });
    case "key_changed":
    case "other_vault":
    case "no_vault":
      return new RemoteError("keyChanged", { cause: e });
    default:
      return new RemoteError("refused", { cause: e });
  }
}
export const hasCode = (e: unknown, ...codes: string[]) => codes.includes(errorOf(e)?.code ?? "");

const shown = (record: OpenedRecord): RemoteRecord => {
  const { rev } = record;
  if (record.state === "unreadable") return { state: "unreadable", rev, collection: record.collection };
  const { collection, key } = record;
  return record.state === "ok" ? { state: "ok", rev, collection, key, value: record.value } : { state: "deleted", rev, collection, key };
};

const openings = new WeakMap<Hestia, Promise<void>>();
/** Opens the vault where it is locked, as after every load of the page and after another tab has changed the key. */
export async function openVault(hestia: Hestia, secret: string): Promise<void> {
  if ((await hestia.vault.state()) !== "locked") return;
  let opening = openings.get(hestia);
  // Whoever comes meanwhile waits for the same one: it takes its time and 64 MiB.
  if (!opening) openings.set(hestia, (opening = hestia.vault.unlock({ passphrase: secret }).finally(() => openings.delete(hestia))));
  await opening;
}

/** Hestia as the engine sees a backend. `secret` opens its vault. */
export function hestiaRemote(hestia: Hestia, secret: string): Remote {
  async function use<T>(work: () => Promise<T>): Promise<T> {
    try {
      await openVault(hestia, secret);
      return await work();
    } catch (e) {
      throw problemOf(e);
    }
  }
  return {
    changes: (since) =>
      use(async () => {
        const { epoch, records, next, more, oldest } = await hestia.records.changes({ since });
        return { epoch, records: records.map(shown), next, more, oldest };
      }),
    write: (items) =>
      use(async () => {
        const { epoch, results } = await hestia.records.write(items, { mode: "each" });
        return { epoch, results: results.map((r) => (r.status === "conflict" ? { status: r.status, current: r.current && shown(r.current) } : r)) };
      }),
    onChange: (changed) => hestia.onChange(changed),
  };
}
