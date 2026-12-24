// SPDX-License-Identifier: AGPL-3.0-or-later
import { create } from "zustand";

/** Chrome's and Edge's offer to install, which TypeScript doesn't know. */
interface Offer extends Event {
  prompt(): Promise<unknown>;
}
/** The offer, as long as it stands: it is good for one question. */
export const useOffer = create<{ offer: Offer | undefined }>(() => ({ offer: undefined }));

/** From the first moment: the browser makes its offer once, long before anybody opens the settings. */
export function startInstall(): void {
  window.addEventListener("beforeinstallprompt", (e) => useOffer.setState({ offer: e as Offer }));
  window.addEventListener("appinstalled", () => useOffer.setState({ offer: undefined }));
}

export function install(): void {
  const { offer } = useOffer.getState();
  useOffer.setState({ offer: undefined });
  void offer?.prompt();
}

/**
 * Where Chatsuki runs: as an app, or in a browser that installs it in its own way. Apple's browsers never offer it, and
 * an app made with them has storage of its own, apart from the browser's.
 */
export function placeOf({ vendor, maxTouchPoints, standalone }: { vendor: string; maxTouchPoints: number; standalone?: boolean } = navigator): "app" | "iphone" | "mac" | "browser" {
  if (standalone || window.matchMedia("(display-mode: standalone)").matches) return "app";
  if (!vendor.startsWith("Apple")) return "browser";
  return maxTouchPoints > 0 ? "iphone" : "mac";
}
