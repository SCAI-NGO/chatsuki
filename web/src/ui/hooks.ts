// SPDX-License-Identifier: AGPL-3.0-or-later
import { useEffect, useSyncExternalStore } from "react";

/** Whether the window is wide enough for the sidebar (Tailwind's md). */
export const useWide = (): boolean => {
  const query = window.matchMedia("(min-width: 48rem)");
  return useSyncExternalStore(
    (l) => {
      query.addEventListener("change", l);
      return () => query.removeEventListener("change", l);
    },
    () => query.matches,
  );
};

/** The tab's title: the page, then the app. The browser's history keeps it unencrypted, so nothing private goes in. */
export function useTitle(title: string): void {
  useEffect(() => {
    document.title = title ? `${title} · Chatsuki` : "Chatsuki";
  }, [title]);
}
