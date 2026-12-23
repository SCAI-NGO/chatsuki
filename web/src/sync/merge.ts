// SPDX-License-Identifier: AGPL-3.0-or-later
import { sha256 } from "@noble/hashes/sha2.js";
import type { Kept, SyncRule } from "../storage/records";

/** A record as it is kept, with fields this version may not know. */
export type Row = Kept & Record<string, unknown>;

/** Whether two values of a field are the same. A field that is missing counts as null. */
export function same(a: unknown, b: unknown): boolean {
  if (a instanceof Uint8Array && b instanceof Uint8Array) return a.length === b.length && a.every((byte, i) => byte === b[i]);
  return a === b || JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

const fieldsOf = (...rows: (object | undefined)[]) => new Set(rows.flatMap((r) => Object.keys(r ?? {})).filter((f) => f !== "id"));

export const sameRow = (a: Row, b: Row): boolean => [...fieldsOf(a, b)].every((f) => same(a[f], b[f]));

/** What the fields held before that `after` has changed, added to what was known to be changed already. */
export function changed(before: Partial<Row>, after: Row, was: Partial<Row> = {}): Partial<Row> {
  const all: Partial<Row> = {};
  for (const f of fieldsOf(before, after, was)) {
    const old = f in was ? was[f] : before[f];
    if (!same(old, after[f])) all[f] = old ?? null;
  }
  return all;
}

/** An id that follows from the record and what the copy holds: made twice, it is one copy. */
function copyId(id: string, texts: unknown): string {
  const hex = Array.from(sha256(new TextEncoder().encode(JSON.stringify([id, texts]))).slice(0, 16), (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** The longer of two texts if the other is part of it, so that nothing is lost by keeping it alone. */
const covering = (a: string, b: string) => (a.includes(b) ? a : b.includes(a) ? b : undefined);

/**
 * One record from two that were changed apart. `was`: what the fields changed here held before, null if nobody knows,
 * as for a record this device never synced. `copies` are records to keep beside it.
 */
export function merge(rule: SyncRule<Row>, was: Partial<Row> | null, mine: Row, theirs: Row): { row: Row; copies: Row[] } {
  const { texts = [], writtenAt, copy } = rule;
  const mineLater = !writtenAt || Number(mine[writtenAt]) >= Number(theirs[writtenAt]);
  const row: Row = { ...theirs };
  const other: Partial<Row> = {};
  const both = new Set<string>();
  for (const f of was ? Object.keys(was) : fieldsOf(mine, theirs)) {
    if (same(mine[f], theirs[f])) continue;
    if (was && same(was[f], theirs[f])) row[f] = mine[f];
    else if (texts.includes(f)) {
      const [a, b] = [String(mine[f] ?? ""), String(theirs[f] ?? "")];
      const whole = covering(a, b);
      if (whole !== undefined) row[f] = whole;
      else if (copy) {
        row[f] = mineLater ? a : b;
        other[f] = mineLater ? b : a;
      } else row[f] = `${b}\n\n${a}`;
    } else if (f === writtenAt) row[f] = Math.max(Number(mine[f]) || 0, Number(theirs[f]) || 0);
    else {
      both.add(f);
      // Where nobody knows who changed it, the server's is what the other devices have.
      if (was) row[f] = mine[f];
    }
  }
  if (rule.settle && both.size > 0) Object.assign(row, rule.settle(both, mine, theirs));
  if (!copy || Object.keys(other).length === 0) return { row, copies: [] };
  return { row, copies: [copy({ ...(mineLater ? theirs : mine), ...other }, copyId(theirs.id, other))] };
}
