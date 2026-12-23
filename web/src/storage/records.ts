// SPDX-License-Identifier: AGPL-3.0-or-later

/** What is kept under an id. */
export interface Kept {
  id: string;
}

/** Each field's value where none is kept, and what a kept value has to be. */
export type Fields<T extends Kept> = { [K in keyof Omit<T, "id">]-?: [otherwise: T[K], valid: (value: unknown) => boolean] };

/** A kind of record: its collection and its fields, declared once. */
export interface RecordType<T extends Kept> {
  collection: string;
  /** One with nothing chosen yet. */
  fresh(id: string): T;
  /**
   * What was kept, made whole: a field that is missing (from an older version) or broken gets its usual value.
   * Unknown fields stay in it, so that a newer version's data survives being edited by this one.
   */
  read(kept: unknown): T;
}

export function recordType<T extends Kept>(collection: string, fields: Fields<T>): RecordType<T> {
  const entries = Object.entries(fields) as [string, [unknown, (value: unknown) => boolean]][];
  const fresh = (id: string) => ({ id, ...Object.fromEntries(entries.map(([name, [otherwise]]) => [name, otherwise])) }) as T;
  return {
    collection,
    fresh,
    read(kept) {
      const row = kept as Record<string, unknown>;
      const whole: Record<string, unknown> = { ...row };
      for (const [name, [otherwise, valid]] of entries) if (!valid(row[name])) whole[name] = otherwise;
      return whole as unknown as T;
    },
  };
}

/** The only way to anything that is kept. Features ask it, never the database, so that sync can come in beneath them. */
export interface Storage {
  list<T extends Kept>(type: RecordType<T>): Promise<T[]>;
  get<T extends Kept>(type: RecordType<T>, id: string): Promise<T | undefined>;
  /** Keeps the record, in place of what was under its id. */
  put<T extends Kept>(type: RecordType<T>, record: T): Promise<void>;
  /** Changes these fields of what is kept and gives the whole; what another tab did to the others stays. Undefined: it is gone. */
  change<T extends Kept>(type: RecordType<T>, id: string, change: Partial<T>): Promise<T | undefined>;
  delete(type: Pick<RecordType<Kept>, "collection">, id: string): Promise<void>;
  /** Calls back when another tab changed something in the collection. Returns how to stop. */
  watch(collection: string, changed: () => void): () => void;
}
