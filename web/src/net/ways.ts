// SPDX-License-Identifier: AGPL-3.0-or-later
import { ServerError } from "@chatsuki/models";
import { create } from "zustand";

/**
 * A service at home, such as an Ollama without https. Only the program at home knows where it is, so this names it by
 * the ids of the computer and the service. `name` and `at` are what the person called the two there.
 */
export interface ServiceWay {
  by: "service";
  home: string;
  id: string;
  name: string;
  at: string;
}
/**
 * Who makes a call: the browser itself, Hestia, or a computer at home, to the internet or to a service there. Many
 * services don't answer web pages, so somebody has to ask them in the page's place. Every single call names its way;
 * none is chosen behind its back.
 */
export type Way = { by: "direct" } | { by: "hestia" } | { by: "home"; id: string } | ServiceWay;
export const direct: Way = { by: "direct" };

/**
 * Also true for a way that only a newer version knows. Taking it for "direct" would send a key and a chat along
 * another way than the one somebody chose, so it stays, and calls fail until this device is up to date.
 */
export const isWay = (v: unknown): v is Way => {
  const { by, id, home, name, at } = (v ?? {}) as Record<string, unknown>;
  const needs = by === "home" ? [id] : by === "service" ? [id, home, name, at] : [];
  return typeof by === "string" && needs.every((n) => typeof n === "string");
};
export const sameWay = (a: Way, b: Way) => {
  const [one, other] = [a, b] as Partial<ServiceWay>[];
  return a.by === b.by && one!.id === other!.id && one!.home === other!.home;
};

export interface OfferedWay {
  way: Way;
  /** What the person calls the computer at home; for Hestia its address. */
  name: string;
  online: boolean;
  /** It sees everything that passes, keys included. */
  reads: boolean;
}

/** What a computer at home lets Chatsuki use there. */
export interface HomeService {
  way: ServiceWay;
  /** Made up, for libraries that want one: the real one stays at home. It leads nowhere but on this way. */
  address: string;
  /** Which languages it speaks, in Hestia's words, such as "llm::ollama". */
  speaks: readonly string[];
}

/** Somebody who makes calls for the page. What a method throws on purpose is a ServerError. */
export interface Proxy {
  offered(): Promise<OfferedWay[]>;
  fetch(way: Way, input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
  /** Asks the person to let this way call an origin. False: they haven't answered yet. */
  allow(way: Way, origin: string): Promise<boolean>;
  /** The services at home that somebody lets Chatsuki use. */
  services?(): Promise<HomeService[]>;
}

let proxies: ReadonlyMap<Way["by"], Proxy> = new Map();

/** The ways there are besides the direct one, as far as asked. */
export const useWays = create<{ offered: readonly OfferedWay[]; asked: boolean; services: readonly HomeService[] }>(() => ({ offered: [], asked: false, services: [] }));

/** Takes on who makes the calls for these ways, or lets them go. */
export function setProxy(ways: readonly Way["by"][], proxy: Proxy | undefined): void {
  const next = new Map(proxies);
  for (const by of ways) {
    if (proxy) next.set(by, proxy);
    else next.delete(by);
  }
  proxies = next;
  useWays.setState(({ offered, services }) => ({ offered: offered.filter((o) => next.has(o.way.by)), services: next.has("service") ? services : [] }));
}

/** Asks who is there. One that doesn't answer offers nothing. */
export async function loadWays(): Promise<void> {
  const asked = proxies;
  const all = await Promise.all([...new Set(asked.values())].map((p) => p.offered().catch(() => [])));
  if (asked === proxies) useWays.setState({ offered: all.flat(), asked: true });
}

/** Asks which services there are at home. That opens a line to each computer, so only pages that show them do it. */
export async function loadServices(): Promise<void> {
  const proxy = proxies.get("service");
  const services = (await proxy?.services?.().catch(() => [])) ?? [];
  if (proxy === proxies.get("service")) useWays.setState({ services });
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
