// SPDX-License-Identifier: AGPL-3.0-or-later
import { readRecoveryKey } from "@chatsuki/crypto";
import type { DeviceCode, Hestia, Home, TokenStore } from "hestia-client";
import { create } from "zustand";
import { setSyncFirst } from "../tools/mcp/services";
import { hestiaProxy, hestiaWays } from "../net/hestia";
import { loadWays, setProxy } from "../net/ways";
import { connectionCollections, type Kept, recordType } from "../storage/records";
import type { Vaulted } from "../storage/sealed";
import { type Arrival, carryCode, codeIn, joinLink, travelling } from "../sync/arrival";
import { entryType } from "../sync/entry";
import { errorOf, hasCode, hestiaRemote, makeHestia as makeReal, type MakeHestia, openVault, problemOf, sealedStore } from "../sync/hestia";
import { recoveryId, recoveryType } from "../sync/recovery";
import { RemoteError } from "../sync/remote";
import { hostOf } from "../sync/server";
import { startSync, type SyncState } from "../sync/runner";
import { syncedTypes } from "../sync/types";
import { useChats } from "./chats";
import { keepAll, useData } from "./data";
import { useModels } from "./models";
import { useNotes } from "./notes";
import { useTrash } from "./trash";
import { opensWith, recoversWith, reopenOthers, setLock } from "./vault";

/** That this device belongs to somebody's data on a server. */
interface Connection extends Kept {
  server: string;
  /** Whose data it is: the server's name for it, another one for each person. */
  space: string;
  /** What opens the synced key on this device: random, as nobody types it. The app's lock protects it. */
  secret: string;
  /** False until everything a person has to do is done; nothing is sent or fetched before. */
  ready: boolean;
  /** Whether somebody has saved the recovery key, or has it from another device. */
  saved: boolean;
  /** The key was changed on another device: this one has to be let in again. */
  outside: boolean;
}
const text: [string, (v: unknown) => boolean] = ["", (v) => typeof v === "string"];
const no: [boolean, (v: unknown) => boolean] = [false, (v) => typeof v === "boolean"];
export const connectionType = recordType<Connection>("device", { server: text, space: text, secret: text, ready: no, saved: no, outside: no });
const connectionId = "connection";
/** Whose data this device had before it was disconnected. */
const formerType = recordType<Kept & { space: string }>("device", { space: text });
const formerId = "former";

/** Hestia asks for this many from anybody who stores a key with a passphrase. */
export const shortestConnected = 12;

/** What a person has to do before the device belongs to the others. Each answer goes to `proceed`. */
export type Question =
  | { ask: "wait" }
  | { ask: "passphrase" }
  /** There is data already: a code of another device, or the recovery key. */
  | { ask: "code"; wrong: boolean }
  /** There is something here as well. */
  | { ask: "own" }
  | { ask: "saved"; key: string }
  | { ask: "again"; problem: "unreachable" | "signedOut" | "failed" };

export interface Answers {
  passphrase?: string;
  code?: string;
  own?: "add" | "drop";
  saved?: boolean;
}

export type ConnectionState =
  /** Whoever runs this Chatsuki has set no server. */
  | { kind: "none" }
  | { kind: "off" }
  | { kind: "arriving"; question: Question }
  | { kind: "on"; sync: SyncState };

interface State {
  server: string;
  state: ConnectionState;
  /** What became of the sign-in this page came back from, where it isn't what was wanted. */
  news?: "declined" | "failed" | "stranger" | "moved";
  /** A code of another device was brought along, and waits for the sign-in. */
  invited: boolean;
}
export const useConnection = create<State>(() => ({ server: "", state: { kind: "none" }, invited: false }));
const set = (state: ConnectionState) => useConnection.setState({ state });

/** Whether this device has a connection, a finished one or not: then the lock stays, and backups aren't restored. */
export const isConnected = ({ state }: State): boolean => state.kind === "on" || state.kind === "arriving";
/** Whether a person has to do something. */
export const needsAttention = ({ state, news }: State): boolean =>
  news === "stranger" || news === "moved" || state.kind === "arriving" || (state.kind === "on" && ((state.sync.kind === "stopped" && !["unreachable", "failed"].includes(state.sync.problem)) || (state.sync.kind === "synced" && state.sync.tooLarge.length > 0)));

let storage: Vaulted;
let make: MakeHestia;
let locks: Pick<LockManager, "request">;
let hestia: Hestia;
let connection: Connection | undefined;
let syncing: ReturnType<typeof startSync> | undefined;
let answers: Answers = {};

async function keepConnection(change: Partial<Connection>): Promise<Connection> {
  connection = { ...connectionType.fresh(connectionId), ...connection, ...change };
  await storage.put(connectionType, connection);
  return connection;
}

const randomSecret = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))));
const hereIsSomething = () => {
  const { personas, general } = useData.getState();
  const { vaults, notes } = useNotes.getState();
  const trash = useTrash.getState();
  return trash.personas.length + trash.vaults.length + trash.notes.length + trash.chats.length + personas.length + vaults.length + notes.length + useChats.getState().chats.length + useModels.getState().connections.length > 0 || Boolean(general.instructions || general.aboutMe);
};

/**
 * Takes up the connection when the app opens. `typed` is the passphrase it was opened with: good for giving the lock
 * the recovery key all devices share, which may have been changed on another one.
 */
export async function startConnection(from: Vaulted, address: string | undefined, arrival: Arrival, typed?: string, makeHestia: MakeHestia = makeReal, withLocks: Pick<LockManager, "request"> = navigator.locks): Promise<void> {
  storage = from;
  make = makeHestia;
  locks = withLocks;
  answers = {};
  syncing = undefined;
  setProxy(hestiaWays, undefined);
  setSyncFirst(syncedNow);
  connection = await storage.get(connectionType, connectionId);
  const server = address ?? connection?.server ?? "";
  useConnection.setState({ server, state: { kind: server ? "off" : "none" }, news: undefined, invited: arrival.code !== undefined });
  if (arrival.code !== undefined) answers.code = arrival.code;
  if (arrival.signIn === "declined" || arrival.signIn === "failed") useConnection.setState({ news: arrival.signIn });
  if (connection && connection.server !== server) {
    // Whoever runs this has changed the server, or taken it away. Nothing goes to the new one unasked.
    useConnection.setState({ news: "moved", state: { kind: "on", sync: { kind: "stopped", problem: "refused" } } });
    return;
  }
  if (!server) return;
  if (arrival.signIn === "done") await welcome(server, arrival);
  if (!connection) return;
  const store = sealedStore(storage);
  hestia = await make(server, store);
  if (!connection.ready || connection.outside) {
    if (typed !== undefined) answers.passphrase = typed;
    // The page must not wait for the server.
    void proceed();
    return;
  }
  startSyncing();
  if (typed !== undefined) void shareRecovery(typed).catch((e: unknown) => console.warn(e));
}

/**
 * Whether an app that a passkey opened needs the passphrase this once: to connect the device, or to let the recovery
 * key of all devices, changed on another one, open this lock as well.
 */
export async function wantsPassphrase(from: Vaulted, arrival: Arrival): Promise<boolean> {
  const kept = await from.get(connectionType, connectionId);
  if (!kept?.ready) return kept !== undefined || arrival.signIn === "done";
  const key = (await from.get(recoveryType, recoveryId))?.key;
  return Boolean(key) && !(await from.recovers(key!));
}

/** Takes the access somebody came back with, if it is to the same person's data. */
async function welcome(server: string, { entries }: Arrival): Promise<void> {
  const memory = new Map(entries);
  const held: TokenStore = { get: async (k) => memory.get(k), set: async (k, v) => void memory.set(k, v), delete: async (k) => void memory.delete(k) };
  const newcomer = await make(server, held);
  const space = await newcomer.space();
  if (!space) return;
  if (connection && connection.space !== space && !connection.ready) await forgetConnection();
  if (connection && connection.space !== space) {
    // Somebody else's account. Their access goes again, and nothing of the one gets to the other.
    useConnection.setState({ news: "stranger" });
    void newcomer.signOut().catch(() => {});
    return;
  }
  const store = sealedStore(storage);
  for (const [key, value] of memory) await store.set(key, value);
  if (!connection) await keepConnection({ server, space, secret: randomSecret() });
}

/** Leaves the page for the server's, where the person signs in and lets Chatsuki in. */
export async function connect(): Promise<void> {
  const { server } = useConnection.getState();
  await keepAll();
  if (answers.code) carryCode(answers.code);
  await (await make(server, travelling(sealedStore(storage)))).signIn();
}

let proceeding: Promise<void> = Promise.resolve();
/** Goes on with connecting this device, as far as it gets without another answer. */
export function proceed(more: Answers = {}): Promise<void> {
  answers = { ...answers, ...more };
  set({ kind: "arriving", question: { ask: "wait" } });
  proceeding = proceeding.then(async () => {
    try {
      const question = await next();
      if (question) set({ kind: "arriving", question });
    } catch (e) {
      const known = problemOf(e);
      const problem = known instanceof RemoteError && (known.problem === "unreachable" || known.problem === "signedOut") ? known.problem : "failed";
      if (problem === "failed") console.warn(e);
      set({ kind: "arriving", question: { ask: "again", problem } });
    }
  });
  return proceeding;
}

/** Each step looks at what is there instead of remembering how far it got: the page can be left at any time. */
async function next(): Promise<Question | undefined> {
  const { secret, outside, space, ready } = connection!;
  // Known where the app was just opened with it. In an app that is open the lock is there, and takes over the recovery
  // key the next time it is opened.
  const { passphrase } = answers;
  const unknown = !storage.locked || (storage.openedBy === "passkey" && !ready);
  if (passphrase === undefined ? unknown : [...passphrase].length < shortestConnected) return { ask: "passphrase" };

  const state = await hestia.vault.state();
  if (state === "none" || outside) {
    const entered = answers.code && codeIn(answers.code);
    if (entered) {
      try {
        // An old key makes room for the new one.
        if (state !== "none") await hestia.vault.forget();
        await (entered.startsWith("hestia-device:") ? hestia.vault.join(entered, secret) : hestia.vault.restore(entered, secret));
        if (outside) await keepConnection({ outside: false });
      } catch (e) {
        if (!hasCode(e, "bad_code")) throw e;
        delete answers.code;
        return { ask: "code", wrong: true };
      }
    } else if (outside) return { ask: "code", wrong: false };
    else {
      try {
        await hestia.vault.create(secret);
      } catch (e) {
        if (!hasCode(e, "vault_exists")) throw e;
        return { ask: "code", wrong: false };
      }
    }
  } else if (state === "locked") await hestia.vault.unlock({ passphrase: secret });
  delete answers.code;
  useConnection.setState({ invited: false });

  const key = await recoveryKey(secret);
  // Only what was synced before knows what belongs to it. A device that is let in again has nothing to decide.
  const known = (await storage.list(entryType)).length > 0;
  const former = (await storage.get(formerType, formerId))?.space;
  const foreign = former !== undefined && former !== space;
  if (!known && !answers.own && hereIsSomething() && (foreign || !(await isEmpty()))) return { ask: "own" };
  if (answers.own === "drop" && !known) await dropOwn();
  if (answers.saved) await keepConnection({ saved: true });
  if (!connection!.saved) return { ask: "saved", key };

  if (passphrase !== undefined && !(storage.locked && (await opensWith(passphrase)) && (await recoversWith(key)))) await setLock(passphrase, readRecoveryKey(key));
  await keepConnection({ ready: true });
  answers = {};
  reopenOthers();
  startSyncing();
  return undefined;
}

/** Whether nobody has sent anything there yet but the recovery key. */
async function isEmpty(): Promise<boolean> {
  const { records, more } = await hestia.records.changes({ since: 0, bodies: false });
  return !more && records.every((r) => r.collection === recoveryType.collection);
}

/** The one all devices have, or the first one. */
async function recoveryKey(secret: string): Promise<string> {
  const place = { collection: recoveryType.collection, key: recoveryId };
  const kept = (await storage.get(recoveryType, recoveryId))?.key;
  const [there] = (await hestia.records.get([place])).records;
  const theirs = there?.state === "ok" ? recoveryType.read(there.value).key : "";
  const key = theirs || kept || "";
  if (!key) return newKey(secret);
  if (theirs) await keepConnection({ saved: true });
  if (key !== kept) await storage.put(recoveryType, { id: recoveryId, key });
  return key;
}

async function newKey(secret: string): Promise<string> {
  const key = await hestia.vault.createRecoveryKey({ passphrase: secret });
  await storage.put(recoveryType, { id: recoveryId, key });
  return key;
}

/** Only before anything was synced: what is deleted here now is deleted nowhere else. */
async function dropOwn(): Promise<void> {
  for (const type of syncedTypes) {
    if (type.collection === recoveryType.collection) continue;
    const ids = (await storage.ids(type.collection)).filter((id) => !type.sync?.only || type.sync.only.includes(id));
    await removeAll(type.collection, ids);
  }
}
const removeAll = async (collection: string, ids: readonly string[]) => {
  // Pictures are large, and all of one step is in memory at once.
  for (let from = 0; from < ids.length; from += 50) {
    const places = ids.slice(from, from + 50).map((id) => ({ collection, id }));
    await storage.edit(places, () => places.map((p) => ({ ...p, row: null })));
  }
};

function startSyncing(): void {
  set({ kind: "on", sync: { kind: "elsewhere" } });
  setProxy(hestiaWays, hestiaProxy(hestia, hostOf(connection!.server), connection!.secret));
  syncing = startSync(
    storage,
    hestiaRemote(hestia, connection!.secret),
    syncedTypes,
    (sync) => {
      set({ kind: "on", sync });
      if (sync.kind === "stopped" && sync.problem === "keyChanged") void letInAgain();
    },
    locks,
  );
}

/** Looks for news from the other devices and waits for it, though not for long. */
export async function syncedNow(ms = 5_000): Promise<void> {
  const syncs = () => {
    const { state } = useConnection.getState();
    return state.kind === "on" && state.sync.kind === "working";
  };
  syncAgain();
  if (!syncs()) return;
  await new Promise<void>((done) => {
    const end = () => {
      clearTimeout(timer);
      stop();
      done();
    };
    const timer = setTimeout(end, ms);
    const stop = useConnection.subscribe(() => !syncs() && end());
  });
}

/** Tries again at once. */
export const syncAgain = (): void => syncing?.again();

/** The key was changed on another device: asks for a new code. */
async function letInAgain(): Promise<void> {
  await syncing?.stop();
  await keepConnection({ outside: true });
  await proceed();
}

/** Makes the recovery key that all devices share open this one's lock as well. */
async function shareRecovery(passphrase: string): Promise<void> {
  const key = (await storage.get(recoveryType, recoveryId))?.key;
  if (key && (await opensWith(passphrase)) && !(await recoversWith(key))) await setLock(passphrase, readRecoveryKey(key));
}

/** The recovery key all devices share; undefined without a connection. */
export const sharedRecovery = async (): Promise<string | undefined> => (isConnected(useConnection.getState()) ? (await storage.get(recoveryType, recoveryId))?.key || undefined : undefined);

const opened = () => openVault(hestia, connection!.secret);

/** Why nothing came of a computer at home. `right`: this device's access doesn't cover it; `off`: the server has none. */
export type HomeTrouble = "wrong" | "offline" | "right" | "off" | "unreachable" | "failed";
export function homeTroubleOf(e: unknown): HomeTrouble {
  const { code, status } = errorOf(e) ?? {};
  if (code === "bad_code") return "wrong";
  if (code === "home_offline") return "offline";
  if (code === "unreachable") return "unreachable";
  if (status === 403) return "right";
  if (status === 404) return "off";
  console.warn(e);
  return "failed";
}

/** The person's computers at home, those included that Chatsuki isn't linked with. */
export async function homes(): Promise<Home[]> {
  await opened();
  return hestia.link.homes();
}

/** Takes the code the program at home shows, for all devices. The program has to be running. */
export async function linkHome(code: string): Promise<void> {
  await opened();
  await hestia.link.add(code);
  await loadWays();
}

export async function unlinkHome(id: string): Promise<void> {
  await opened();
  await hestia.link.remove(id);
  await loadWays();
}

/** Lets one more device in. The link works once, for ten minutes. */
export async function deviceLink(): Promise<Omit<DeviceCode, "code"> & { link: string }> {
  await opened();
  const { code, ...rest } = await hestia.vault.createDeviceCode({ passphrase: connection!.secret });
  return { ...rest, link: joinLink(code) };
}

/** Another recovery key in place of the one there was, on every device. */
export async function changeRecovery(passphrase: string): Promise<string> {
  await opened();
  const key = await newKey(connection!.secret);
  await setLock(passphrase, readRecoveryKey(key));
  return key;
}

/** For a lost device: ends the access of all others, changes the synced key, and makes another recovery key. */
export async function removeOthers(passphrase: string): Promise<string> {
  await opened();
  await hestia.vault.removeOtherDevices({ passphrase: connection!.secret });
  // The old one opens nothing any more, even if making another one should fail.
  await storage.put(recoveryType, { id: recoveryId, key: "" });
  return changeRecovery(passphrase);
}

/** Ends this device's access as far as the server can be reached. For when everything here is about to go. */
export async function signOut(): Promise<void> {
  await syncing?.stop();
  setProxy(hestiaWays, undefined);
  if (hestia) await hestia.signOut().catch(() => {});
}

async function forgetConnection(): Promise<void> {
  for (const c of connectionCollections) await removeAll(c, (await storage.rows(c)).map((r) => r.id));
  connection = undefined;
}

/** Everything stays here, and what is on the server stays there; neither hears of the other any more. */
export async function disconnect(): Promise<void> {
  await signOut();
  const space = connection?.space;
  await forgetConnection();
  // Should somebody else connect here, what is left mustn't become theirs unasked.
  if (space) await storage.put(formerType, { id: formerId, space });
  answers = {};
  useConnection.setState({ news: undefined, state: { kind: useConnection.getState().server ? "off" : "none" } });
  reopenOthers();
}
