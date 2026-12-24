// SPDX-License-Identifier: AGPL-3.0-or-later
import { create } from "zustand";
import { registerKeeper } from "../workers";
import { reopen } from "./vault";

/*
 * The app's files, kept on this device by the service worker (web/sw), and the next version, which waits beside them
 * until no window runs this one any more or somebody loads it.
 */
interface VersionState {
  /** Whether Chatsuki opens without a connection. */
  kept: boolean;
  /** Whether a newer version is there, complete, and waits. */
  fresh: boolean;
  /** Told once that it is there, and put off for this visit. */
  later: boolean;
}
export const useVersion = create<VersionState>(() => ({ kept: false, fresh: false, later: false }));

const hour = 3_600_000;
let registration: ServiceWorkerRegistration | undefined;

function look(): void {
  // Without one that is active, the one that waits is the first and not a newer one.
  useVersion.setState({ kept: Boolean(registration?.active), fresh: Boolean(registration?.active && registration.waiting) });
}

/** Has the app's files kept, and looks for a newer version now and then. Where the browser can't, the app needs its server as ever. */
export async function startVersion(real = import.meta.env.PROD, leave = reopen): Promise<void> {
  const container = navigator.serviceWorker as ServiceWorkerContainer | undefined;
  if (!real || !container) return;
  let had = container.controller !== null;
  container.addEventListener("controllerchange", () => {
    // Another version's files are in place, in one tab's name for all of them. The first ones change nothing.
    if (had) void leave();
    had = true;
  });
  try {
    registration = await registerKeeper(container);
  } catch {
    return;
  }
  const follow = () => {
    look();
    registration?.installing?.addEventListener("statechange", look);
  };
  registration.addEventListener("updatefound", follow);
  follow();
  // "active" comes a moment after the last change of the one that was being installed.
  void container.ready.then(look);
  let asked = Date.now();
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible" || Date.now() - asked < hour) return;
    asked = Date.now();
    void registration?.update().catch(() => {});
  });
}

/** Loads the newer version if there is one, in every window; else this one again. */
export function loadAnew(): void {
  if (registration?.active && registration.waiting) registration.waiting.postMessage("take over");
  else void reopen();
}
