// SPDX-License-Identifier: AGPL-3.0-or-later

/** A record as a backend has it, opened. What can't be opened, or belongs to a newer version, has no content. */
export type RemoteRecord = {
  /** Grows with every write, but not by one. */
  readonly rev: number;
} & (
  | { readonly state: "ok"; readonly collection: string; readonly key: string; readonly value: unknown }
  | { readonly state: "deleted"; readonly collection: string; readonly key: string }
  | { readonly state: "unreadable"; readonly collection: string | null }
);

export type RemoteWrite = {
  readonly collection: string;
  readonly key: string;
  /** The revision this builds on, 0 for a new record. */
  readonly base: number;
  /** The highest revision seen: the new one will be higher still. */
  readonly seen: number;
} & ({ readonly value: unknown } | { readonly deleted: true });

export type RemoteWritten = { readonly status: "ok"; readonly rev: number } | { readonly status: "conflict"; readonly current: RemoteRecord | null } | { readonly status: "not_written" };

export interface RemoteChanges {
  /** Another one: the backend was set back, and its revisions mean something else now. */
  readonly epoch: string;
  readonly records: readonly RemoteRecord[];
  /** The next `since`. */
  readonly next: number;
  readonly more: boolean;
  /** Whoever asks with a lower `since`, 0 excepted, may have missed deletions. */
  readonly oldest: number;
}

/**
 * What a backend has to offer for syncing. It encrypts what it gets (docs/adr/0011) and knows nothing of merging.
 * Hestia is one; the tests have one in memory.
 */
export interface Remote {
  changes(since: number): Promise<RemoteChanges>;
  /** Each item is written unless it conflicts. A write that is repeated because its answer was lost counts as written. */
  write(items: readonly RemoteWrite[]): Promise<{ epoch: string; results: readonly RemoteWritten[] }>;
  /** Calls back when something may have changed there. Returns how to stop. */
  onChange(changed: () => void): () => void;
}

/** Why a backend can't be used now. "unreachable" passes by itself; the others need the person. */
export type RemoteProblem = "unreachable" | "signedOut" | "full" | "keyChanged" | "refused";

export class RemoteError extends Error {
  override name = "RemoteError";
  constructor(readonly problem: RemoteProblem, options?: ErrorOptions) {
    super(`The server can't be used: ${problem}.`, options);
  }
}
