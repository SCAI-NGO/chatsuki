// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Bytes, RecoveryKey } from "@chatsuki/crypto";
import { create } from "zustand";
import { type Kept, recordType } from "../storage/records";
import type { Passkey, Passkeys } from "../storage/database";
import { forgetPasskey } from "../lock/passkey";
import { destroyStorage, lockedPasskeys, type OpenedBackup, type PasskeyAnswer, type Vaulted } from "../storage/sealed";
import { keepAll } from "./data";
import { forgetModel } from "./meaning";

/** After how many minutes without a touch the app locks itself; 0: only by hand, or when it is closed. */
export const lockChoices = [5, 15, 60, 0] as const;
export type LockAfter = (typeof lockChoices)[number];

// Both sealed like everything else: a setting beside the data could be changed by somebody who can't open it.
const lockType = recordType<Kept & { after: LockAfter }>("settings", { after: [15, (v) => lockChoices.includes(v as LockAfter)] });
const lockId = "lock";
const time = (v: unknown) => typeof v === "number" && v >= 0;
const backupType = recordType<Kept & { madeAt: number; laterAt: number }>("settings", { madeAt: [0, time], laterAt: [0, time] });
const backupId = "backup";

interface VaultState {
  /** Whether it takes a passphrase to open the app. */
  locked: boolean;
  lockAfter: LockAfter;
  /** What opens it besides the passphrase and the recovery key; those without a slot have to be confirmed first. */
  passkeys: readonly Passkey[];
  /** When the last backup was made here, and when the reminder was last put off. 0: never. */
  madeAt: number;
  laterAt: number;
}
export const useVault = create<VaultState>(() => ({ locked: false, lockAfter: 15, passkeys: [], madeAt: 0, laterAt: 0 }));

let storage: Vaulted;
let load: () => void;
let leaving = false;

/**
 * Leaves the page and loads it anew, which is how the app locks: with the page go the key and everything that was
 * readable. What was typed is kept first, but nothing keeps the page open for long.
 */
async function reopen(): Promise<void> {
  if (leaving) return;
  leaving = true;
  document.documentElement.hidden = true;
  await Promise.race([keepAll().catch(() => {}), new Promise((done) => setTimeout(done, 2000))]);
  load();
}

/** Locks every tab. */
export function lockNow(): Promise<void> {
  storage.tell("reopen");
  return reopen();
}

let usedAt = 0;
let toldAt = 0;
const overdue = () => {
  const { locked, lockAfter } = useVault.getState();
  return locked && lockAfter > 0 && Date.now() - usedAt >= lockAfter * 60_000;
};
const lockIfOverdue = () => void (overdue() && lockNow());

/** Somebody uses the app: they touched it, or talk with it. */
export function stillUsed(): void {
  // The first touch after a long sleep mustn't count as use before anybody has looked at the clock.
  if (overdue()) {
    void lockNow();
    return;
  }
  usedAt = Date.now();
  if (usedAt - toldAt > 10_000) {
    toldAt = usedAt;
    storage.tell("active");
  }
}

/** Takes the opened storage, and from now on locks when nobody uses the app. */
export async function startVault(from: Vaulted, loadPage: () => void = () => window.location.reload()): Promise<() => void> {
  storage = from;
  load = loadPage;
  leaving = false;
  const [lock, backup, { all }] = await Promise.all([from.get(lockType, lockId), from.get(backupType, backupId), from.passkeys()]);
  useVault.setState({ locked: from.locked, lockAfter: lock?.after ?? 15, passkeys: all, madeAt: backup?.madeAt ?? 0, laterAt: backup?.laterAt ?? 0 });
  usedAt = Date.now();
  from.onMessage((message) => {
    if (message === "active") usedAt = Date.now();
    else void reopen();
  });
  from.watch(lockType.collection, () => {
    void from.get(lockType, lockId).then((l) => l && useVault.setState({ lockAfter: l.after }), () => {});
    void from.get(backupType, backupId).then((b) => b && useVault.setState({ madeAt: b.madeAt, laterAt: b.laterAt }), () => {});
  });
  const touches = ["pointerdown", "keydown", "wheel", "touchmove"];
  const looks = ["visibilitychange", "focus", "pageshow"];
  const tick = setInterval(lockIfOverdue, 5_000);
  for (const e of touches) window.addEventListener(e, stillUsed, { capture: true, passive: true });
  for (const e of looks) window.addEventListener(e, lockIfOverdue, true);
  return () => {
    clearInterval(tick);
    for (const e of touches) window.removeEventListener(e, stillUsed, true);
    for (const e of looks) window.removeEventListener(e, lockIfOverdue, true);
  };
}

/** Whether the app has a lock that this recovery key opens as well. */
export const recoversWith = (written: string): Promise<boolean> => storage.recovers(written);

/** Loads the app anew in every other tab. */
export const reopenOthers = (): void => storage.tell("reopen");

export const opensWith = (passphrase: string): Promise<boolean> => storage.opens(passphrase);

export async function setLock(passphrase: string, recovery: RecoveryKey): Promise<void> {
  await storage.lock(passphrase, recovery);
  usedAt = Date.now();
  useVault.setState({ locked: true, passkeys: (await storage.passkeys()).all });
}

export const passkeysHere = (): Promise<Passkeys> => storage.passkeys();

/** A passkey that opens the app from now on, or again. */
export async function addPasskey(passphrase: string, salt: Bytes, answer: PasskeyAnswer): Promise<void> {
  if (!(await storage.addPasskey(passphrase, salt, answer, Date.now()))) throw new Error("The passphrase was changed in between.");
  answer.secret.fill(0);
  useVault.setState({ passkeys: (await storage.passkeys()).all });
}

export async function dropPasskey(id: Bytes): Promise<void> {
  await storage.removePasskey(id);
  forgetPasskey(id);
  useVault.setState({ passkeys: (await storage.passkeys()).all });
}

export async function removeLock(): Promise<void> {
  await storage.unlock();
  for (const { id } of useVault.getState().passkeys) forgetPasskey(id);
  useVault.setState({ locked: false, passkeys: [] });
}

export async function setLockAfter(after: LockAfter): Promise<void> {
  useVault.setState({ lockAfter: after });
  await storage.put(lockType, { id: lockId, after });
}

async function keepBackupState(change: Partial<Pick<VaultState, "madeAt" | "laterAt">>): Promise<void> {
  useVault.setState(change);
  const { madeAt, laterAt } = useVault.getState();
  await storage.put(backupType, { id: backupId, madeAt, laterAt });
}

/** Everything as a file. Without a lock it takes a passphrase of its own. */
export async function makeBackup(passphrase?: string): Promise<Blob> {
  await keepAll();
  const now = Date.now();
  const file = await storage.backup(now, passphrase);
  await keepBackupState({ madeAt: now });
  return file;
}

export const remindLater = (): Promise<void> => keepBackupState({ laterAt: Date.now() });

const startOver = () => window.location.assign("/personas");

/** Puts a backup in place of everything here, and starts the app with it. */
export async function restoreBackup(from: OpenedBackup, go = startOver): Promise<void> {
  const { lockAfter } = useVault.getState();
  await storage.restore(from);
  // When this device locks is this device's to say, not the file's.
  await storage.put(lockType, { id: lockId, after: lockAfter });
  await keepBackupState({ madeAt: from.madeAt, laterAt: Date.now() });
  leaving = true;
  go();
}

/** Deletes everything Chatsuki keeps in this browser, whether it is open or locked. */
export async function deleteEverything(go = startOver): Promise<void> {
  leaving = true;
  const passkeys = await lockedPasskeys().catch(() => undefined);
  await destroyStorage();
  for (const { id } of passkeys?.all ?? []) forgetPasskey(id);
  await forgetModel();
  try {
    for (const key of Object.keys(localStorage)) if (key.startsWith("chatsuki.")) localStorage.removeItem(key);
  } catch {
    // Storage is blocked, so there was nothing.
  }
  go();
}

const day = 86_400_000;
/** Whether to say that a backup is due: what is a week old is worth one, and once a month is often enough. */
export const backupDue = (oldest: number | undefined, { madeAt, laterAt }: Pick<VaultState, "madeAt" | "laterAt">, now = Date.now()): boolean =>
  oldest !== undefined && now - oldest > 7 * day && now - Math.max(madeAt, laterAt) > 30 * day;
