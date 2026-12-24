// SPDX-License-Identifier: AGPL-3.0-or-later
import { about, isService, type Kind, type Offer, offers, probe, recognise, type Server, ServerError, tidyAddress, type Trouble } from "@chatsuki/models";
import { create } from "zustand";
import { type Connection, connectionType, type KnownModel, knownId, knownType, type ModelRef, eyesId, usualId, usualType } from "../models/records";
import { allow, direct, sameWay, via, type Way } from "../net/ways";
import type { Storage } from "../storage/records";

/** Why something with a server didn't work. */
export interface Failure {
  trouble: Trouble | "address" | "silent" | "unsaved" | "undescribed";
  detail: string;
}
export const failureOf = (e: unknown): Failure => (e instanceof ServerError ? { trouble: e.trouble, detail: e.detail } : { trouble: "unsaved", detail: "" });

interface Models {
  connections: Connection[];
  known: ReadonlyMap<string, KnownModel>;
  /** The model of whoever has none of its own. */
  usual: ModelRef | null;
  /** The model that describes pictures for those that can't see. */
  eyes: ModelRef | null;
  /** What each connection offers, asked once a visit. */
  offered: ReadonlyMap<string, Offer[] | Failure | "asking">;
  /** The checks that run or wait, and how far they are; or why one ended. */
  checks: ReadonlyMap<string, { done: number; of: number } | Failure>;
}
export const useModels = create<Models>(() => ({ connections: [], known: new Map(), usual: null, eyes: null, offered: new Map(), checks: new Map() }));
const withValue = <V>(map: ReadonlyMap<string, V>, id: string, value: V | undefined): ReadonlyMap<string, V> => {
  const next = new Map(map);
  if (value === undefined) next.delete(id);
  else next.set(id, value);
  return next;
};

let storage: Storage;
/** Settled while no chat is being answered: a check lets chats go first. */
let quiet: () => Promise<void> = async () => {};

async function loadConnections(): Promise<void> {
  const connections = (await storage.list(connectionType)).sort((a, b) => a.createdAt - b.createdAt);
  useModels.setState({ connections });
}
async function loadKnown(): Promise<void> {
  useModels.setState({ known: new Map((await storage.list(knownType)).map((k) => [k.id, k])) });
}
async function loadUsual(): Promise<void> {
  const [usual, eyes] = await Promise.all([usualId, eyesId].map((id) => storage.get(usualType, id)));
  useModels.setState({ usual: usual?.model ?? null, eyes: eyes?.model ?? null });
}

export async function startModels(from: Storage, whenQuiet: () => Promise<void>): Promise<void> {
  storage = from;
  quiet = whenQuiet;
  for (const c of running.values()) c.abort();
  running.clear();
  fresh.clear();
  asking.clear();
  useModels.setState({ offered: new Map(), checks: new Map() });
  await Promise.all([loadConnections(), loadKnown(), loadUsual()]);
  storage.watch(connectionType.collection, () => void loadConnections());
  storage.watch(knownType.collection, () => void loadKnown());
  storage.watch(usualType.collection, () => void loadUsual());
}

export const connectionOf = (ref: ModelRef | null) => useModels.getState().connections.find((c) => c.id === ref?.connection);
export const profileOf = (ref: ModelRef | null) => (ref ? (useModels.getState().known.get(knownId(ref))?.profile ?? null) : null);

/** Whether a model takes pictures, as far as anybody knows: by its check, else by what its service says. */
export const canSee = (ref: ModelRef, { known, offered } = useModels.getState()): boolean => {
  const found = known.get(knownId(ref))?.profile?.pictures;
  if (found && found !== "unknown") return found === "yes";
  const list = offered.get(ref.connection);
  return Array.isArray(list) && list.some((o) => o.id === ref.model && o.pictures === true);
};

/** A connection as something to ask, by the way it goes. */
export const serverOf = ({ address, key, kind, keepsNothing, way }: Connection): Server => ({ address, key, kind, keepsNothing, fetch: via(way) });

/** Finds out what is at an address and keeps it. */
export async function connect(typed: string, key: string, way: Way = direct, { keepsNothing }: Partial<Pick<Connection, "keepsNothing">> = {}): Promise<Connection | Failure> {
  const address = tidyAddress(typed);
  if (!address) return { trouble: "address", detail: "" };
  try {
    await allow(way, address);
    // What two computers at home offer may have the same address, as it is made up.
    const before = useModels.getState().connections.find((c) => c.address === address && (way.by !== "service" || sameWay(c.way, way)));
    const silent = keepsNothing ?? before?.keepsNothing ?? true;
    const server = await recognise({ address, key: key.trim(), keepsNothing: silent, fetch: via(way) });
    const { kind } = server;
    const offered = await offers(server);
    const own: readonly Kind[] = ["ollama", "llamacpp", "vllm"];
    const connection: Connection = { id: crypto.randomUUID(), own: own.includes(kind), createdAt: Date.now(), ...before, address, key: key.trim(), kind, keepsNothing: silent, way };
    await storage.put(connectionType, connection);
    useModels.setState((m) => ({ connections: [...m.connections.filter((c) => c.id !== connection.id), connection].sort((a, b) => a.createdAt - b.createdAt), offered: withValue(m.offered, connection.id, offered) }));
    // A single model needs no choice.
    if (!useModels.getState().usual && offered.length === 1) await chooseUsual({ connection: connection.id, model: offered[0]!.id });
    return connection;
  } catch (e) {
    return failureOf(e);
  }
}

export async function changeConnection(id: string, change: Partial<Pick<Connection, "own" | "keepsNothing">>): Promise<void> {
  const row = await storage.change<Connection>(connectionType, id, change);
  if (row) useModels.setState((m) => ({ connections: m.connections.map((c) => (c.id === id ? row : c)) }));
  // Another list belongs to it.
  if (change.keepsNothing !== undefined) await loadOffers(id, true);
}

/** Has a connection go another way from now on, if that way may ask its address. */
export async function chooseWay(id: string, way: Way): Promise<Failure | undefined> {
  const connection = useModels.getState().connections.find((c) => c.id === id);
  if (!connection || sameWay(connection.way, way)) return undefined;
  try {
    await allow(way, connection.address);
    const row = await storage.change<Connection>(connectionType, id, { way });
    if (row) useModels.setState((m) => ({ connections: m.connections.map((c) => (c.id === id ? row : c)) }));
  } catch (e) {
    return failureOf(e);
  }
  void loadOffers(id, true);
  return undefined;
}

/** The connection with all that was found out about its models. */
export async function disconnect(id: string): Promise<void> {
  const { known, usual, eyes } = useModels.getState();
  for (const k of known.values()) {
    if (k.connection !== id) continue;
    running.get(k.id)?.abort();
    await storage.delete(knownType, k.id);
  }
  if (usual?.connection === id) await chooseUsual(null);
  if (eyes?.connection === id) await chooseEyes(null);
  await storage.delete(connectionType, id);
  useModels.setState((m) => ({
    connections: m.connections.filter((c) => c.id !== id),
    known: new Map([...m.known].filter(([, k]) => k.connection !== id)),
    offered: withValue(m.offered, id, undefined),
  }));
}

const asking = new Map<string, Promise<void>>();
/** Asks a connection for its models; again only if `anew`. Settled when the answer is there, whoever asked. */
export async function loadOffers(id: string, anew = false): Promise<void> {
  const connection = useModels.getState().connections.find((c) => c.id === id);
  const before = useModels.getState().offered.get(id);
  if (asking.has(id)) return asking.get(id);
  if (!connection || (Array.isArray(before) && !anew)) return;
  const say = (now: Offer[] | Failure | "asking") => useModels.setState((m) => ({ offered: withValue(m.offered, id, now) }));
  if (!before) say("asking");
  const asked = offers(serverOf(connection))
    .then(say, (e: unknown) => say(failureOf(e)))
    .finally(() => asking.delete(id));
  asking.set(id, asked);
  await asked;
}

export async function chooseUsual(model: ModelRef | null): Promise<void> {
  await storage.put(usualType, { id: usualId, model });
  useModels.setState({ usual: model });
}

export async function chooseEyes(model: ModelRef | null): Promise<void> {
  await storage.put(usualType, { id: eyesId, model });
  useModels.setState({ eyes: model });
}

/** Whether a question to this model costs nothing. A model that a server at home only passes on may cost. */
export function isFree({ connection, model }: ModelRef): boolean {
  const { connections, offered } = useModels.getState();
  const list = offered.get(connection);
  const at = connections.find((c) => c.id === connection);
  return Boolean(at?.own && !isService(at.kind)) && Array.isArray(list) && list.some((o) => o.id === model && !o.elsewhere);
}

const running = new Map<string, AbortController>();
let last: Promise<void> = Promise.resolve();

/** Finds out what a model can do, one model after the other: each has to be loaded. */
export function check(ref: ModelRef): Promise<void> {
  const id = knownId(ref);
  const connection = connectionOf(ref);
  if (!connection || running.has(id)) return last;
  const stop = new AbortController();
  running.set(id, stop);
  const say = (now: { done: number; of: number } | Failure | undefined) => {
    if (running.get(id) === stop) useModels.setState((m) => ({ checks: withValue(m.checks, id, now) }));
  };
  say({ done: 0, of: 1 });
  last = last.then(async () => {
    try {
      stop.signal.throwIfAborted();
      const profile = await probe(serverOf(connection), ref.model, { signal: stop.signal, turn: quiet, step: (done, of) => say({ done, of }) });
      const known = { id, connection: ref.connection, model: ref.model, profile };
      if (!connectionOf(ref)) return;
      await storage.put(knownType, known);
      useModels.setState((m) => ({ known: withValue(m.known, id, known) }));
      say(undefined);
    } catch (e) {
      say(stop.signal.aborted ? undefined : failureOf(e));
    } finally {
      if (running.get(id) === stop) running.delete(id);
    }
  });
  return last;
}

/** Finds out about a model before it is needed, if nobody has yet and asking it costs nothing. */
export async function learn(ref: ModelRef): Promise<void> {
  const id = knownId(ref);
  // One that failed isn't tried again with every message.
  if (profileOf(ref) || (useModels.getState().checks.has(id) && !running.has(id))) return;
  await loadOffers(ref.connection);
  if (!isFree(ref)) return;
  fresh.add(id);
  await check(ref);
}

const fresh = new Set<string>();
/**
 * Has a model checked that was never looked at, or that has changed since, where that costs nothing. Once a visit, and
 * for the models in use only: a check loads its model.
 */
export async function freshen(ref: ModelRef): Promise<void> {
  const id = knownId(ref);
  const connection = connectionOf(ref);
  if (!connection || fresh.has(id)) return;
  fresh.add(id);
  await loadOffers(ref.connection);
  if (!isFree(ref)) return;
  const profile = profileOf(ref);
  const same = profile && (await about(serverOf(connection), ref.model).then((a) => a.mark === profile.mark, () => true));
  if (!same) await check(ref);
}
