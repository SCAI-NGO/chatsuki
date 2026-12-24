// SPDX-License-Identifier: AGPL-3.0-or-later
// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { draftType, newPersona, personaType, type Portrait, portraitType } from "../personas/persona";
import { memoryStorage } from "../storage/memory";
import type { Vaulted } from "../storage/sealed";
import { choosePortrait, portraitUrl, startData, useData } from "./data";
import { setDraft, useDraft } from "./draft";
import { backupDue, lockNow, restoreBackup, setLockAfter, startVault, useVault } from "./vault";

type Heard = (message: "active" | "reopen") => void;
/** Storage in memory that is locked, and another tab to hear and to speak for. */
function lockedStorage() {
  let hear: Heard = () => {};
  const told: string[] = [];
  const storage = { ...memoryStorage(), locked: true, openedBy: "passphrase", passkeys: async () => ({ salt: new Uint8Array(32), all: [] }), tell: (m: string) => void told.push(m), onMessage: (h: Heard) => void (hear = h) } as unknown as Vaulted;
  return { storage, told, say: (m: "active" | "reopen") => hear(m) };
}

const minute = 60_000;
let stop: () => void;
let load: ReturnType<typeof vi.fn<() => void>>;
let tabs: ReturnType<typeof lockedStorage>;
beforeEach(async () => {
  vi.useFakeTimers();
  setDraft(null);
  load = vi.fn<() => void>();
  tabs = lockedStorage();
  await startData(tabs.storage);
  stop = await startVault(tabs.storage, load);
});
afterEach(() => {
  stop();
  vi.useRealTimers();
  document.documentElement.hidden = false;
});

describe("the app locks", () => {
  it("after the time chosen without a touch, in every tab", async () => {
    await vi.advanceTimersByTimeAsync(14 * minute);
    window.dispatchEvent(new Event("pointerdown"));
    await vi.advanceTimersByTimeAsync(14 * minute);
    expect(load).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(minute + 5000);
    expect(load).toHaveBeenCalledOnce();
    expect(tabs.told).toContain("reopen");
    expect(document.documentElement.hidden).toBe(true);
  });

  it("not while another tab is used, but when another tab locks", async () => {
    await vi.advanceTimersByTimeAsync(10 * minute);
    tabs.say("active");
    await vi.advanceTimersByTimeAsync(10 * minute);
    expect(load).not.toHaveBeenCalled();
    tabs.say("reopen");
    await vi.advanceTimersByTimeAsync(0);
    expect(load).toHaveBeenCalledOnce();
  });

  it("at the first touch after a long sleep, in which no timer ran", async () => {
    vi.setSystemTime(Date.now() + 60 * minute);
    window.dispatchEvent(new Event("keydown"));
    await vi.advanceTimersByTimeAsync(0);
    expect(load).toHaveBeenCalledOnce();
  });

  it("only by hand where that was chosen, or where there is no lock", async () => {
    await setLockAfter(0);
    await vi.advanceTimersByTimeAsync(600 * minute);
    await setLockAfter(5);
    useVault.setState({ locked: false });
    await vi.advanceTimersByTimeAsync(600 * minute);
    expect(load).not.toHaveBeenCalled();
  });

  it("even when nothing can be kept any more", async () => {
    tabs.storage.put = () => new Promise(() => {});
    setDraft(newPersona());
    void lockNow();
    await vi.advanceTimersByTimeAsync(2000);
    expect(load).toHaveBeenCalledOnce();
  });
});

describe("a persona still being made", () => {
  it("is there again after the lock, with its picture, and leaves nothing behind", async () => {
    const { storage } = tabs;
    const portrait = choosePortrait({ type: "image/webp", bytes: Uint8Array.of(1, 2) });
    const draft = { ...newPersona(), name: "Mar", portrait };
    setDraft(draft);
    await lockNow();
    expect(await storage.list(draftType)).toEqual([draft]);
    expect(await storage.list<Portrait>(portraitType)).toHaveLength(1);
    setDraft(null);
    await startData(storage);
    expect(useDraft.getState()).toEqual(draft);
    expect(await portraitUrl(portrait)).toMatch(/^blob:/);
    expect([...(await storage.list(draftType)), ...(await storage.list(portraitType))]).toEqual([]);
  });

  it("isn't one any more once it was created", async () => {
    const p = { ...newPersona(), name: "Marek" };
    await tabs.storage.put(personaType, p);
    await tabs.storage.put(draftType, p);
    await startData(tabs.storage);
    expect(useDraft.getState()).toBeNull();
    expect(useData.getState().personas).toHaveLength(1);
    expect(await tabs.storage.list(draftType)).toEqual([]);
  });
});

it("a backup changes neither when this device locks nor how", async () => {
  await setLockAfter(5);
  // As a file from somebody else might: it says never.
  tabs.storage.restore = async () => tabs.storage.put({ ...draftType, collection: "settings" }, { id: "lock", after: 0 } as never);
  const go = vi.fn();
  await restoreBackup({ madeAt: 7 } as never, go);
  expect(go).toHaveBeenCalledOnce();
  expect(await tabs.storage.list({ ...draftType, collection: "settings", read: (x) => x as never })).toEqual(expect.arrayContaining([{ id: "lock", after: 5 }, expect.objectContaining({ id: "backup", madeAt: 7 })]));
});

it("a backup is due after a week, then once a month, and not when it was put off", () => {
  const day = 86_400_000;
  const now = 1000 * day;
  const never = { madeAt: 0, laterAt: 0 };
  expect(backupDue(undefined, never, now)).toBe(false);
  expect(backupDue(now - 6 * day, never, now)).toBe(false);
  expect(backupDue(now - 8 * day, never, now)).toBe(true);
  expect(backupDue(now - 90 * day, { madeAt: now - 29 * day, laterAt: 0 }, now)).toBe(false);
  expect(backupDue(now - 90 * day, { madeAt: now - 31 * day, laterAt: now - 2 * day }, now)).toBe(false);
  expect(backupDue(now - 90 * day, { madeAt: now - 31 * day, laterAt: 0 }, now)).toBe(true);
});
