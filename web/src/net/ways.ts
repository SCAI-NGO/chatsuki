// SPDX-License-Identifier: AGPL-3.0-or-later
import { ServerError } from "@chatsuki/models";
import { create } from "zustand";

/**
 * Who makes a call: the browser itself, Hestia, or a computer at home. Many services don't answer web pages, so
 * somebody has to ask them in the page's place. Every single call names its way; none is chosen behind its back.
 */
export type Way = { by: "direct" } | { by: "hestia" } | { by: "home"; id: string };
export const direct: Way = { by: "direct" };

/**
 * Also true for a way that only a newer version knows. Taking it for "direct" would send a key and a chat along
 * another way than the one somebody chose, so it stays, and calls fail until this device is up to date.
 */
export const isWay = (v: unknown): v is Way => {
  const { by, id } = (v ?? {}) as { by?: unknown; id?: unknown };
  return typeof by === "string" && (by !== "home" || typeof id === "string");
};
export const sameWay = (a: Way, b: Way) => a.by === b.by && (a as { id?: string }).id === (b as { id?: string }).id;

export interface OfferedWay {
  way: Way;
  /** What the person calls the computer at home; for Hestia its address. */
  name: string;
  online: boolean;
  /** It sees everything that passes, keys included. */
  reads: boolean;
}

/** Somebody who makes calls for the page. What a method throws on purpose is a ServerError. */
export interface Proxy {
  offered(): Promise<OfferedWay[]>;
  fetch(way: Way, input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
  /** Asks the person to let this way call an origin. False: they haven't answered yet. */
  allow(way: Way, origin: string): Promise<boolean>;
}

let proxies: ReadonlyMap<Way["by"], Proxy> = new Map();

/** The ways there are besides the direct one, as far as asked. */
export const useWays = create<{ offered: readonly OfferedWay[]; asked: boolean }>(() => ({ offered: [], asked: false }));

/** Takes on who makes the calls for these ways, or lets them go. */
export function setProxy(ways: readonly Way["by"][], proxy: Proxy | undefined): void {
  const next = new Map(proxies);
  for (const by of ways) {
    if (proxy) next.set(by, proxy);
    else next.delete(by);
  }
  proxies = next;
  useWays.setState(({ offered }) => ({ offered: offered.filter((o) => next.has(o.way.by)) }));
}

/** Asks who is there. One that doesn't answer offers nothing. */
export async function loadWays(): Promise<void> {
  const asked = proxies;
  const all = await Promise.all([...new Set(asked.values())].map((p) => p.offered().catch(() => [])));
  if (asked === proxies) useWays.setState({ offered: all.flat(), asked: true });
}

function proxyFor(way: Way, address: string): Proxy {
  if (!address.startsWith("https:")) throw new ServerError("plain");
  const proxy = proxies.get(way.by);
  if (!proxy) throw new ServerError("away");
  return proxy;
}

/** A `fetch` that goes this way. It never takes another one instead: if this one is closed, it throws a ServerError. */
export const via = (way: Way): typeof fetch =>
  way.by === "direct"
    ? (input, init) => fetch(input, init)
    : async (input, init) => proxyFor(way, input instanceof Request ? input.url : String(input)).fetch(way, input, init);

/** Makes sure that this way may call an address; throws a ServerError if it may not, or not yet. */
export async function allow(way: Way, address: string): Promise<void> {
  if (way.by === "direct") return;
  const { origin } = new URL(address);
  if (!(await proxyFor(way, address).allow(way, origin))) throw new ServerError("forbidden", 0, origin);
}
