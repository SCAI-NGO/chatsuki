// SPDX-License-Identifier: AGPL-3.0-or-later
import { ServerError } from "@chatsuki/models";
import type { Hestia, Service } from "hestia-client";
import { errorOf, openVault } from "../sync/hestia";
import type { OfferedWay, Proxy, ServiceWay, Way } from "./ways";

/** Which ways go through a Hestia. */
export const hestiaWays = ["hestia", "home", "service"] as const satisfies readonly Way["by"][];

/** Why a call wasn't made, in the words of a model server's trouble. `fetch` of hestia-client wraps its own error. */
function troubleOf(e: unknown, origin: string): unknown {
  const found = errorOf(e) ?? errorOf((e as { cause?: unknown } | null)?.cause);
  if (!found) return e;
  switch (found.code) {
    case "target_not_approved":
      return new ServerError("forbidden", 0, origin);
    case "home_offline":
    case "not_linked":
    case "locked":
    case "signed_out":
      return new ServerError("away");
    case "unreachable":
      return new ServerError("unreachable");
    default:
      return new ServerError("refused", found.status, found.message);
  }
}

/**
 * Hestia as somebody who makes calls, itself or by a computer at home, there also to the services on it. `name` is what the person knows the server by;
 * `secret` opens the vault, where the keys for the computers at home are.
 */
export function hestiaProxy(hestia: Hestia, name: string, secret: string): Proxy {
  const client = async (way: Way) => {
    if (way.by === "hestia") return hestia.proxy.via("hestia");
    if (way.by !== "home") throw new ServerError("away");
    await openVault(hestia, secret);
    return hestia.proxy.via(way.id);
  };
  // A service that was found once finds its line again by itself, also after the computer was away.
  const found = new Map<string, Service>();
  const placeOf = ({ home, id }: Pick<ServiceWay, "home" | "id">) => JSON.stringify([home, id]);
  const list = async () => {
    await openVault(hestia, secret);
    const all = await hestia.services();
    for (const s of all) found.set(placeOf({ home: s.home.id, id: s.id }), s);
    return all;
  };
  const serviceOf = async (way: ServiceWay): Promise<Service> => {
    if (found.has(placeOf(way))) await openVault(hestia, secret);
    else await list();
    const service = found.get(placeOf(way));
    // The computer is off, or its owner has taken the service away.
    if (!service) throw new ServerError("away");
    return service;
  };
  const itself: OfferedWay = { way: { by: "hestia" }, name, online: true, reads: true };
  return {
    async offered() {
      await openVault(hestia, secret);
      try {
        const routes = await hestia.proxy.routes();
        return routes.map((r) => (r.id === "hestia" ? { ...itself, online: r.online, reads: r.readsTraffic } : { way: { by: "home", id: r.id }, name: r.name, online: r.online, reads: r.readsTraffic }));
      } catch (e) {
        // Nothing with computers at home, as the server or this device's access leaves it out. Hestia itself is asked
        // for the same list, so it is offered without having been heard; a call says if it doesn't do this either.
        if ([403, 404].includes(errorOf(e)?.status ?? 0)) return [itself];
        throw e;
      }
    },
    async fetch(way, input, init) {
      try {
        return await (way.by === "service" ? await serviceOf(way) : await client(way)).fetch(input, init);
      } catch (e) {
        if (init?.signal?.aborted) throw e;
        throw troubleOf(e, new URL(input instanceof Request ? input.url : input).origin);
      }
    },
    async allow(way, origin) {
      // Who offers Chatsuki a service at home has allowed it there, and this way leads nowhere else.
      if (way.by === "service") return true;
      try {
        return (await (await client(way)).ask(origin)) === "approved";
      } catch (e) {
        throw troubleOf(e, origin);
      }
    },
    services: async () => (await list()).map((s) => ({ way: { by: "service", home: s.home.id, id: s.id, name: s.name, at: s.home.name }, address: s.url, speaks: s.classes })),
  };
}
