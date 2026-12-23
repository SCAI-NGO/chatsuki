// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Kept, RecordType, Storage } from "../storage/records";

interface Waiting<T> {
  change: Partial<T>;
  /** What the changed fields held before, so that a text written elsewhere meanwhile is noticed and kept. */
  from: Partial<T>;
}

/**
 * Changes that show at once and are written shortly after the last keystroke. What waits here also lies over what
 * another tab or device wrote meanwhile, so that nothing changes back under the hands of the person typing.
 */
export class Changes<T extends Kept> {
  private waiting = new Map<string, Waiting<T>>();
  constructor(private type: RecordType<T>) {}

  get any(): boolean {
    return this.waiting.size > 0;
  }

  /** `shown`: the record as it was before this change. */
  add(shown: T, change: Partial<T>): void {
    const before = this.waiting.get(shown.id);
    const from = Object.fromEntries(Object.keys(change).map((f) => [f, shown[f as keyof T]])) as Partial<T>;
    this.waiting.set(shown.id, { change: { ...before?.change, ...change }, from: { ...from, ...before?.from } });
  }

  drop(id: string): void {
    this.waiting.delete(id);
  }

  over(row: T): T {
    return { ...row, ...this.waiting.get(row.id)?.change };
  }

  /** Writes what waits. `before` and `after` run around each record, `missing` where the record isn't kept (any more). */
  async write(storage: Storage, { before, after, missing }: { before?(change: Partial<T>): Promise<void>; after?(): void; missing?(id: string, change: Partial<T>): Promise<void> } = {}): Promise<void> {
    for (const [id, { change, from }] of [...this.waiting]) {
      await before?.(change);
      const row = await storage.change(this.type, id, change, from);
      if (!row) await missing?.(id, change);
      after?.();
      const now = this.waiting.get(id);
      if (!now) continue;
      // More may have been typed while this was written; that stays waiting, on top of what was just written.
      const left: Waiting<T> = { change: {}, from: {} };
      for (const f of Object.keys(now.change) as (keyof T)[]) {
        const [typed, written, kept] = [now.change[f], change[f], row?.[f]];
        if (typed === written) continue;
        left.change[f] = typed;
        left.from[f] = written;
        // Another device's text was put before this one: it stays there.
        if (typeof typed === "string" && typeof written === "string" && typeof kept === "string" && kept.endsWith(`\n\n${written}`)) {
          left.change[f] = (kept.slice(0, kept.length - written.length) + typed) as T[keyof T];
          left.from[f] = kept as T[keyof T];
        }
      }
      if (Object.keys(left.change).length > 0) this.waiting.set(id, left);
      else this.waiting.delete(id);
    }
  }
}
