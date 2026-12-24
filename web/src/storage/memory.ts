// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Kept, Storage } from "./records";

/** Storage that forgets, for the tests of what is built on it. */
export function memoryStorage(): Storage {
  const all = new Map<string, Map<string, Kept>>();
  const of = (collection: string) => all.get(collection) ?? all.set(collection, new Map()).get(collection)!;
  return {
    list: async (type) => [...of(type.collection).values()].map(type.read),
    get: async (type, id) => {
      const kept = of(type.collection).get(id);
      return kept && type.read(kept);
    },
    put: async (type, record) => void of(type.collection).set(record.id, record),
    add: async (type, records) => {
      const fresh = records.filter((r) => !of(type.collection).has(r.id));
      for (const r of fresh) of(type.collection).set(r.id, r);
      return fresh.length;
    },
    change: async (type, id, change) => {
      const kept = of(type.collection).get(id);
      if (!kept) return undefined;
      const record = { ...type.read(kept), ...change };
      of(type.collection).set(id, record);
      return record;
    },
    delete: async (type, id) => void of(type.collection).delete(id),
    watch: () => () => {},
  };
}
