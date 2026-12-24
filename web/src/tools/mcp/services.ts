// SPDX-License-Identifier: AGPL-3.0-or-later
import { type McpAccess, McpClient, type McpTool, Moved, renew, type SignIn, SignInError, SignInNeeded, type SignInProblem } from "@chatsuki/tools";
import { ServerError } from "@chatsuki/models";
import { create } from "zustand";
import { allow, via } from "../../net/ways";
import { type Failure, failureOf } from "../../state/models";
import type { Storage } from "../../storage/records";
import { type McpServer, mcpServerType } from "./records";
import { reachBy } from "./signingIn";

export const useMcp = create<{ servers: readonly McpServer[] }>(() => ({ servers: [] }));

let storage: Storage;
const load = async () => useMcp.setState({ servers: (await storage.list(mcpServerType)).sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id)) });

export async function startMcp(from: Storage): Promise<void> {
  storage = from;
  clients.clear();
  storage.watch(mcpServerType.collection, () => void load());
  await load();
}

let syncFirst: () => Promise<void> = async () => {};
/** What brings in the news from the other devices. */
export const setSyncFirst = (sync: () => Promise<void>): void => void (syncFirst = sync);

/** An access that will still hold for this call. */
const holds = (s: SignIn, refused: string | undefined) => s.access !== "" && s.access !== refused && (s.ends === null || s.ends > Date.now() + 30_000);
const alone = <T>(name: string, run: () => Promise<T>): Promise<T> => (navigator.locks ? (navigator.locks.request(name, run) as Promise<T>) : run());

/**
 * The access to a server, renewed if it has ended or was just `refused`. Many servers take what renews it only once,
 * and end everything if it comes twice. So one tab does it, after a look at what other tabs and devices have done.
 */
async function accessTo(id: string, refused?: string): Promise<string> {
  const now = useMcp.getState().servers.find((s) => s.id === id)?.signIn;
  if (now && holds(now, refused)) return now.access;
  return alone(`chatsuki-mcp-${id}`, async () => {
    const kept = async () => (await storage.get(mcpServerType, id))?.signIn ?? null;
    let signIn = await kept();
    if (signIn && !holds(signIn, refused)) {
      await syncFirst();
      signIn = await kept();
    }
    if (!signIn) throw new SignInNeeded(401, "");
    if (holds(signIn, refused)) {
      await load();
      return signIn.access;
    }
    if (!signIn.refresh) throw new SignInNeeded(401, "");
    const way = (await storage.get(mcpServerType, id))!.way;
    let next: SignIn;
    try {
      next = await renew(signIn, reachBy(way));
    } catch (e) {
      if (!(e instanceof SignInError && e.problem === "ended")) throw e;
      next = { ...signIn, access: "", refresh: "", at: Date.now() };
    }
    await storage.change<McpServer>(mcpServerType, id, { signIn: next });
    await load();
    if (!next.access) throw new SignInNeeded(401, "");
    return next.access;
  });
}

/** For the address somebody said yes to: it may have become another one while the question was open. */
const accessOf = async (id: string, address: string): Promise<McpAccess> => {
  const server = useMcp.getState().servers.find((s) => s.id === id);
  if (server?.address !== address) throw new ServerError("away");
  return { address, key: server.signIn ? await accessTo(id) : server.key, fetch: via(server.way) };
};

/** One for each server, as it remembers how that wants to be spoken to; another one once its address, key or way is another. */
const clients = new Map<string, { as: string; client: McpClient }>();
function clientFor({ id, address, key, way }: McpServer): McpClient {
  const as = JSON.stringify([address, key, way]);
  const kept = clients.get(id);
  if (kept?.as === as) return kept.client;
  const client = new McpClient(() => accessOf(id, address));
  clients.set(id, { as, client });
  return client;
}

/** Once more with a new access, if the server refuses one that should still hold. Refused, it has done nothing yet. */
async function trusted<T>({ id, signIn }: McpServer, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (e) {
    if (!(e instanceof SignInNeeded && e.status === 401 && signIn)) throw e;
    await accessTo(id, signIn.access);
    return run();
  }
}

export const callMcp = (server: McpServer, tool: McpTool, input: Record<string, unknown>, signal: AbortSignal): Promise<{ text: string; ok: boolean }> => trusted(server, () => clientFor(server).use(tool, input, signal));

export type McpFailure = Failure | { trouble: "moved"; detail: string } | { trouble: "signIn"; detail: string; /** What the server said at the door. */ challenge: string } | { trouble: "problem"; detail: string; problem: SignInProblem };
export const mcpFailureOf = (e: unknown): McpFailure =>
  e instanceof Moved ? { trouble: "moved", detail: "" } : e instanceof SignInError ? { trouble: "problem", problem: e.problem, detail: e.message } : failureOf(e);

export type Given = Pick<McpServer, "name" | "address" | "key" | "way" | "signIn">;
/** Connects a server, or one that is there anew, once it has said what it offers. An empty name: the server's own. */
export async function connectMcp(before: McpServer | undefined, { name, address, key, way, signIn }: Given): Promise<McpFailure | undefined> {
  try {
    await allow(way, address);
    const same = before !== undefined && signIn !== null && signIn === before.signIn;
    const ask = async () => new McpClient(async () => ({ address, key: same ? await accessTo(before.id) : (signIn?.access ?? key), fetch: via(way) })).about();
    const about = await (same ? trusted(before, ask) : ask());
    const what = { name: name.trim() || about.name.replace(/\s+/g, " ").trim().slice(0, 60) || new URL(address).hostname, address, key, way, about: about.instructions, tools: about.tools };
    if (!before) await storage.put(mcpServerType, { ...mcpServerType.fresh(crypto.randomUUID()), createdAt: Date.now(), ...what, signIn });
    // Not as a whole: what was chosen on another device meanwhile stays, and an access that was just renewed.
    else await storage.change<McpServer>(mcpServerType, before.id, { ...what, ...(!same && { signIn }) });
    await load();
  } catch (e) {
    // Where people sign in to a server at home only that home knows. Its key is entered here or in the program there.
    return e instanceof SignInNeeded && !key && way.by !== "service" ? { trouble: "signIn", detail: "", challenge: e.challenge } : mcpFailureOf(e);
  }
  return undefined;
}

export async function changeMcp(id: string, change: Partial<Pick<McpServer, "off" | "asking">>): Promise<void> {
  useMcp.setState(({ servers }) => ({ servers: servers.map((s) => (s.id === id ? { ...s, ...change } : s)) }));
  await storage.change<McpServer>(mcpServerType, id, change);
}

/** The server alone; who may use it is taken care of in state/data.ts. */
export async function dropMcp(id: string): Promise<void> {
  clients.delete(id);
  await storage.delete(mcpServerType, id);
  useMcp.setState(({ servers }) => ({ servers: servers.filter((s) => s.id !== id) }));
}
