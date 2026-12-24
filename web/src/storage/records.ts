// SPDX-License-Identifier: AGPL-3.0-or-later

/** What is kept under an id. */
export interface Kept {
  id: string;
}

/** Each field's value where none is kept, and what a kept value has to be. */
export type Fields<T extends Kept> = { [K in keyof Omit<T, "id">]-?: [otherwise: T[K], valid: (value: unknown) => boolean] };

/** The field `deletedAt` of what can lie in the trash. Setting it is a change like any other, on every device. */
export const notDeleted: [otherwise: number | null, valid: (value: unknown) => boolean] = [null, (v) => v === null || typeof v === "number"];

/** Where a record is kept. */
export interface Place {
  collection: string;
  id: string;
}

/** How a kind of record behaves when two devices change it. A type without one stays on its device. */
export interface SyncRule<T extends Kept> {
  /** Only these ids; the others of the collection stay on the device. */
  only?: readonly string[];
  /** Fields somebody writes at length. Where two devices changed one, both texts are kept; elsewhere the last change holds. */
  texts?: readonly (keyof T & string)[];
  /** The time the texts were written, if there is one: the later text stays in the record. */
  writtenAt?: keyof T & string;
  /** The record that takes the other text. Without it both stand in the field, one below the other. */
  copy?(row: T, id: string): T;
  /** What this record can't do without: it isn't deleted as long as the record is there. */
  needs?(row: T): Place[];
  /** What this record is a part of: it goes with it, also if it was written elsewhere at the same time. */
  partOf?(row: T): Place;
  /** The same, where the id says it: for records so large that nobody wants to open all of them to find out. */
  partOfId?: { collection: string; from(id: string): string };
  /** Deleted stays deleted, also if somebody changed it elsewhere. Without it, what was changed comes back. */
  deletionWins?: boolean;
  /** Has the last word on fields (`both`) that two devices changed, where the last change isn't the right one. */
  settle?(both: ReadonlySet<string>, mine: T, theirs: T): Partial<T>;
}

/** A kind of record: its collection and its fields, declared once. */
export interface RecordType<T extends Kept> {
  collection: string;
  sync?: SyncRule<T>;
  /** One with nothing chosen yet. */
  fresh(id: string): T;
  /**
   * What was kept, made whole: a field that is missing (from an older version) or broken gets its usual value.
   * Unknown fields stay in it, so that a newer version's data survives being edited by this one.
   */
  read(kept: unknown): T;
}

export function recordType<T extends Kept>(collection: string, fields: Fields<T>, sync?: SyncRule<T>): RecordType<T> {
  const entries = Object.entries(fields) as [string, [unknown, (value: unknown) => boolean]][];
  const fresh = (id: string) => ({ id, ...Object.fromEntries(entries.map(([name, [otherwise]]) => [name, otherwise])) }) as T;
  return {
    collection,
    ...(sync && { sync }),
    fresh,
    read(kept) {
      const row = kept as Record<string, unknown>;
      const whole: Record<string, unknown> = { ...row };
      for (const [name, [otherwise, valid]] of entries) if (!valid(row[name])) whole[name] = otherwise;
      return whole as unknown as T;
    },
  };
}

/**
 * What is about the connection to a server: what this device knows of each record there, its access, and the recovery
 * key of all its devices. A backup leaves them out: it opens in its own way, and connects nobody.
 */
export const connectionCollections: readonly string[] = ["sync", "device", "recovery"];

/** The only way to anything that is kept. Features ask it, never the database, so that sync can come in beneath them. */
export interface Storage {
  list<T extends Kept>(type: RecordType<T>): Promise<T[]>;
  get<T extends Kept>(type: RecordType<T>, id: string): Promise<T | undefined>;
  /** Keeps the record, in place of what was under its id. */
  put<T extends Kept>(type: RecordType<T>, record: T): Promise<void>;
  /** Keeps those of the records whose ids aren't taken yet, many in one step, and gives their number. */
  add<T extends Kept>(type: RecordType<T>, records: readonly T[], done?: (records: number) => void): Promise<number>;
  /**
   * Changes these fields of what is kept and gives the whole; what another tab did to the others stays. Undefined: it is
   * gone. `from` is what the fields held when somebody began to change them: a text that has become another one since,
   * by another tab or device, is kept as well, as the type's `sync` says.
   */
  change<T extends Kept>(type: RecordType<T>, id: string, change: Partial<T>, from?: Partial<T>): Promise<T | undefined>;
  delete(type: Pick<RecordType<Kept>, "collection">, id: string): Promise<void>;
  /** Calls back when another tab or device changed something in the collection. Returns how to stop. */
  watch(collection: string, changed: () => void): () => void;
}
