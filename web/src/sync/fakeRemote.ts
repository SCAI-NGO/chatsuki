// SPDX-License-Identifier: AGPL-3.0-or-later
import { type Remote, RemoteError, type RemoteRecord, type RemoteWrite, type RemoteWritten } from "./remote";

type Stored = { collection: string; key: string; rev: number; seq: number; value?: unknown };

/** A server in memory, for tests. Each device has a connection of its own to it. */
export class FakeServer {
  epoch = "first";
  stored = new Map<string, Stored>();
  oldest = 0;
  pageSize = 3;
  private seq = 0;
  private listeners = new Set<() => void>();

  /** `trouble` is asked before and after each request, and may throw. */
  connect(trouble: (when: "before" | "after") => void = () => {}): Remote {
    let step = 0;
    return {
      changes: async (since) => {
        trouble("before");
        const all = [...this.stored.values()].filter((s) => s.seq > since).sort((a, b) => a.seq - b.seq);
        const page = all.slice(0, this.pageSize);
        const answer = { epoch: this.epoch, records: page.map(shown), next: page.at(-1)?.seq ?? since, more: all.length > page.length, oldest: this.oldest };
        trouble("after");
        return structuredClone(answer);
      },
      write: async (items) => {
        trouble("before");
        const results = items.map((item) => this.write(item, ++step));
        trouble("after");
        return structuredClone({ epoch: this.epoch, results });
      },
      onChange: (changed) => {
        this.listeners.add(changed);
        return () => this.listeners.delete(changed);
      },
    };
  }

  private write(item: RemoteWrite, step: number): RemoteWritten {
    const place = `${item.collection}/${item.key}`;
    const current = this.stored.get(place);
    const value = "value" in item ? { value: structuredClone(item.value) } : {};
    if ((current?.rev ?? 0) !== item.base) {
      const repeated = current && current.rev > item.base && JSON.stringify(current.value) === JSON.stringify((value as { value?: unknown }).value);
      return repeated ? { status: "ok", rev: current.rev } : { status: "conflict", current: current ? shown(current) : null };
    }
    const rev = Math.max(item.base, item.seen) + step;
    this.stored.set(place, { collection: item.collection, key: item.key, rev, seq: ++this.seq, ...value });
    for (const l of this.listeners) l();
    return { status: "ok", rev };
  }

  /** What a backup of it would hold, and how to go back to it. */
  snapshot(): () => void {
    const kept = structuredClone(this.stored);
    return () => {
      this.stored = structuredClone(kept);
      this.epoch = `${this.epoch}+`;
    };
  }
}

const shown = ({ collection, key, rev, value }: Stored): RemoteRecord => (value === undefined ? { state: "deleted", collection, key, rev } : { state: "ok", collection, key, rev, value });

export const offline = () => {
  throw new RemoteError("unreachable");
};
