// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Kept, RecordType } from "../storage/records";
import type { Vaulted } from "../storage/sealed";
import { type Outcome, SyncEngine } from "./engine";
import { type Remote, RemoteError, type RemoteProblem } from "./remote";

export type SyncState =
  /** Another tab does it. */
  | { kind: "elsewhere" }
  | { kind: "working" }
  | ({ kind: "synced"; at: number } & Outcome)
  /** Tries again by itself for "unreachable", at a sign of the person's for the others. */
  | { kind: "stopped"; problem: RemoteProblem | "failed" };

const firstWait = 5_000;
const longestWait = 5 * 60_000;

/** Syncs for as long as the page is open: at once, when something changes here or there, and when the network is back. */
export function startSync(
  storage: Vaulted,
  remote: Remote,
  types: readonly RecordType<Kept>[],
  tell: (state: SyncState) => void,
  locks: Pick<LockManager, "request"> = navigator.locks,
): { stop(): Promise<void>; again(): void } {
  const ended = new AbortController();
  let again = () => {};
  tell({ kind: "elsewhere" });

  // One tab at a time. The next one takes over when this one is closed.
  const held = locks.request("chatsuki-sync", { signal: ended.signal }, async () => {
    if (ended.signal.aborted) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let wait = firstWait;
    let running: Promise<void> | undefined;
    let wanted = false;
    const engine = new SyncEngine(storage, remote, types, () => run());

    function run(): void {
      if (running) wanted = true;
      else
        running = turn().finally(() => {
          running = undefined;
          // Asked for just as it ended.
          if (wanted && !ended.signal.aborted) run();
        });
    }
    async function turn(): Promise<void> {
      clearTimeout(timer);
      do {
        wanted = false;
        tell({ kind: "working" });
        try {
          const outcome = await engine.run();
          wait = firstWait;
          if (!wanted && !ended.signal.aborted) tell({ kind: "synced", at: Date.now(), ...outcome });
        } catch (e) {
          if (ended.signal.aborted) break;
          wanted = false;
          const problem = e instanceof RemoteError ? e.problem : "failed";
          if (problem === "failed") console.warn(e);
          tell({ kind: "stopped", problem });
          if (problem === "unreachable" || problem === "failed") {
            timer = setTimeout(run, wait);
            wait = Math.min(wait * 2, longestWait);
          }
        }
      } while (wanted && !ended.signal.aborted);
    }

    again = run;
    const back = () => {
      wait = firstWait;
      run();
    };
    const unlisten = remote.onChange(run);
    globalThis.addEventListener?.("online", back);
    run();
    await new Promise<void>((done) => ended.signal.addEventListener("abort", () => done()));
    clearTimeout(timer);
    unlisten();
    globalThis.removeEventListener?.("online", back);
    engine.stop();
    await running;
  });
  // Ended while it was still waiting for its turn.
  const over = held.catch((e: unknown) => {
    if (!ended.signal.aborted) console.warn(e);
  });
  return {
    /** Nothing is read or written any more once it is done. */
    stop() {
      ended.abort();
      return over;
    },
    again: () => again(),
  };
}
