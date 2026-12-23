// SPDX-License-Identifier: AGPL-3.0-or-later

/** A Mac's keyboard, where Cmd is the shortcuts' key. */
export const isMac = () => /Mac|iPhone|iPad|iPod/.test(navigator.platform);

/**
 * Ctrl (Cmd on a Mac) with the letter `key`, and no other modifier. By its place (`code`) only where the key types no
 * Latin letter (Cyrillic, Greek): on Dvorak the place of P types L, and Ctrl+L stays the browser's.
 */
export const withMod = (e: Pick<KeyboardEvent, "key" | "code" | "altKey" | "shiftKey" | "metaKey" | "ctrlKey">, key: string) =>
  (/^[a-z]$/i.test(e.key) ? e.key.toLowerCase() === key : e.code === `Key${key.toUpperCase()}`) && !e.altKey && !e.shiftKey && (isMac() ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey);
