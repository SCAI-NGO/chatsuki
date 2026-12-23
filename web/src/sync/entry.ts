// SPDX-License-Identifier: AGPL-3.0-or-later
import { type Kept, type Place, recordType } from "../storage/records";
import { changed, type Row } from "./merge";

/** What this device knows about a record on the server. Kept only while there is a connection. */
export interface Entry extends Kept {
  /** The revision the record here builds on, 0: the server has none. */
  rev: number;
  /** The highest revision ever seen. A server that shows a lower one has gone back. */
  seen: number;
  /** What the fields changed here since then held before; empty: nothing to send. */
  was: Partial<Row>;
  /** Deleted here, and the server doesn't know yet: what it was. */
  going: Row | null;
}

const number = (v: unknown) => typeof v === "number";
const object = (v: unknown) => typeof v === "object" && v !== null;
export const entryType = recordType<Entry>("sync", { rev: [0, number], seen: [0, number], was: [{}, object], going: [null, (v) => v === null || object(v)] });

export const entryId = ({ collection, id }: Place) => `${collection}/${id}`;
export function placeOf({ id }: Pick<Entry, "id">): Place {
  const cut = id.indexOf("/");
  return { collection: id.slice(0, cut), id: id.slice(cut + 1) };
}

/** Whether there is something to send. */
export const waits = (e: Entry) => e.going !== null || Object.keys(e.was).length > 0;

/** The entry after the record was changed here, or deleted (`after` undefined). */
export function noted(entry: Entry, before: Row | undefined, after: Row | undefined): Entry {
  if (after) return { ...entry, was: changed(before ?? entry.going ?? {}, after, before && entry.was), going: null };
  // Never on the server: nobody has to hear of it.
  return before ? { ...entry, was: {}, going: entry.rev > 0 ? before : null } : entry;
}
