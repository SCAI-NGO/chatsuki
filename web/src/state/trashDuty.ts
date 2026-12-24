// SPDX-License-Identifier: AGPL-3.0-or-later
import { useConnection } from "./connection";
import { emptyDue } from "./data";

const pause = 6 * 3_600_000;

/**
 * Empties the trash of what has been in it for 30 days: when the app opens, and now and then while it stays open. A
 * device with others waits until it has synced: it may have been off for weeks, and what it still sees in the trash may
 * be in use again elsewhere. Deleted for good would win over that.
 */
export function startTrashDuty(empty: () => Promise<void> = emptyDue): () => void {
  let lookedAt = Number.NEGATIVE_INFINITY;
  const look = () => {
    const { state } = useConnection.getState();
    const latest = state.kind === "none" || state.kind === "off" || (state.kind === "on" && state.sync.kind === "synced");
    if (!latest || Date.now() - lookedAt < pause) return;
    lookedAt = Date.now();
    void empty().catch((e: unknown) => console.warn(e));
  };
  look();
  const tick = setInterval(look, 600_000);
  const unlisten = useConnection.subscribe(look);
  return () => {
    clearInterval(tick);
    unlisten();
  };
}
