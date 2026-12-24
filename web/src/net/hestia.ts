// SPDX-License-Identifier: AGPL-3.0-or-later
import { ServerError } from "@chatsuki/models";
import type { Hestia } from "hestia-client";
import { errorOf } from "../sync/hestia";
import type { Proxy, Way } from "./ways";

/** Which ways go through a Hestia. */
export const hestiaWays = ["hestia"] as const satisfies readonly Way["by"][];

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

/** Hestia as somebody who makes calls. `name` is what the person knows the server by. */
export function hestiaProxy(hestia: Hestia, name: string): Proxy {
  const client = (way: Way) => {
    if (way.by !== "hestia") throw new ServerError("away");
    return hestia.proxy.via("hestia");
  };
  return {
    async offered() {
      const routes = await hestia.proxy.routes();
      return routes.filter((r) => r.id === "hestia").map((r) => ({ way: { by: "hestia" }, name, online: r.online, reads: r.readsTraffic }));
    },
    async fetch(way, input, init) {
      try {
        return await client(way).fetch(input, init);
      } catch (e) {
        if (init?.signal?.aborted) throw e;
        throw troubleOf(e, new URL(input instanceof Request ? input.url : input).origin);
      }
    },
    async allow(way, origin) {
      try {
        return (await client(way).ask(origin)) === "approved";
      } catch (e) {
        throw troubleOf(e, origin);
      }
    },
  };
}
