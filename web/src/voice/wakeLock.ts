// SPDX-License-Identifier: AGPL-3.0-or-later

/** Why the screen stays on. Several can hold it at once: live voice hands over to reading and back. */
export type WakeReason = "live" | "reading" | "car";

const reasons = new Set<WakeReason>();
let lock: WakeLockSentinel | undefined;
let asking = false;

/** Asks for the lock if somebody wants it, and lets it go if nobody does. A browser without one, or that refuses, changes nothing else. */
async function settle(): Promise<void> {
  if (asking) return;
  if (reasons.size === 0) {
    const held = lock;
    lock = undefined;
    await held?.release().catch(() => {});
    return;
  }
  if ((lock && !lock.released) || document.visibilityState !== "visible" || !navigator.wakeLock) return;
  asking = true;
  lock = await navigator.wakeLock.request("screen").catch(() => undefined);
  asking = false;
  // Nobody may want it any more.
  if (reasons.size === 0) await settle();
}

// The browser takes the lock away whenever the page is hidden.
const back = () => void settle();

export function holdScreen(reason: WakeReason): void {
  if (reasons.size === 0) document.addEventListener("visibilitychange", back);
  reasons.add(reason);
  void settle();
}

export function letScreen(reason: WakeReason): void {
  if (!reasons.delete(reason) || reasons.size > 0) return;
  document.removeEventListener("visibilitychange", back);
  void settle();
}
