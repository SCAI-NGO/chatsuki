// SPDX-License-Identifier: AGPL-3.0-or-later
import type { TokenStore } from "hestia-client";
import { arrivalPath, hasCode, makeHestia as makeReal, type MakeHestia } from "./hestia";

/**
 * What a person brings along when the page loads: Hestia's answer to a sign-in, a device code, or both. Hestia's answer
 * is good for a minute, and typing a passphrase can take longer. So it is dealt with before the app is unlocked, and
 * the access it brings stays in memory until it can be sealed.
 */
export interface Arrival {
  signIn: "none" | "done" | "declined" | "failed";
  /** What `hestia-client` wants kept. */
  entries: ReadonlyMap<string, unknown>;
  code?: string;
}

// For the way to Hestia and back, in this tab only: what proves that it was this page that asked, and the device code.
// Both are of no use after a few minutes, and gone from here on the way back.
const carried = "chatsuki.arrival.";
const codeKey = `${carried}code`;
const travels = (key: string) => key.startsWith("pending:") || key.startsWith("registration:");

/** Puts what is needed on the way back where it can be read before the app is unlocked. */
export const travelling = (store: TokenStore): TokenStore => ({
  ...store,
  async set(key, value) {
    if (travels(key)) sessionStorage.setItem(carried + key, JSON.stringify(value));
    await store.set(key, value);
  },
});
export const carryCode = (code: string): void => sessionStorage.setItem(codeKey, code);

export const joinPath = "/join";
export const joinLink = (code: string): string => `${window.location.origin}${joinPath}#${code}`;
/** The code in what somebody typed or pasted: a link, a code by itself, or a recovery key, which stays as it is. */
export const codeIn = (typed: string): string => {
  const text = typed.trim();
  const cut = text.indexOf(`${joinPath}#`);
  return cut < 0 ? text : text.slice(cut + joinPath.length + 1);
};

function takeCarried(): { entries: Map<string, unknown>; code: string | undefined } {
  const entries = new Map<string, unknown>();
  let code: string | undefined;
  for (const key of Object.keys(sessionStorage)) {
    if (!key.startsWith(carried)) continue;
    const text = sessionStorage.getItem(key)!;
    sessionStorage.removeItem(key);
    if (key === codeKey) code = text;
    else entries.set(key.slice(carried.length), JSON.parse(text));
  }
  return { entries, code };
}

/** Call it first thing when the page loads. It cleans the address, so that no secret stays in it. */
export async function takeArrival(server: string, makeHestia: MakeHestia = makeReal): Promise<Arrival> {
  const { pathname, search, hash } = window.location;
  if (pathname === joinPath) {
    window.history.replaceState(null, "", arrivalPath);
    return { signIn: "none", entries: new Map(), ...(hash.length > 1 && { code: decodeURIComponent(hash.slice(1)) }) };
  }
  const answer = new URLSearchParams(search);
  if (!server || pathname !== arrivalPath || !answer.has("state")) return { signIn: "none", entries: new Map() };
  const { entries, code } = takeCarried();
  const store: TokenStore = {
    get: async (key) => entries.get(key),
    set: async (key, value) => void entries.set(key, value),
    delete: async (key) => void entries.delete(key),
  };
  const brought = code === undefined ? {} : { code };
  try {
    const result = await (await makeHestia(server, store)).completeSignIn();
    return { signIn: result === "signed-in" ? "done" : result === "declined" ? "declined" : "none", entries, ...brought };
  } catch (e) {
    if (!hasCode(e, "unreachable", "refused")) console.warn(e);
    window.history.replaceState(null, "", arrivalPath);
    return { signIn: "failed", entries: new Map(), ...brought };
  }
}
