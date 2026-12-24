// SPDX-License-Identifier: AGPL-3.0-or-later
// @vitest-environment jsdom
import "fake-indexeddb/auto";
import type { Kdf } from "@chatsuki/crypto";
import { newRecoveryKey, readRecoveryKey, writeRecoveryKey } from "@chatsuki/crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { newPersona, personaType } from "../personas/persona";
import { allow, type HomeService, loadServices, loadWays, useWays, via } from "../net/ways";
import { openStorage, type PasskeyAnswer, type Vaulted } from "../storage/sealed";
import { type Arrival, codeIn, takeArrival } from "../sync/arrival";
import { FakeAccount, fakeHestia, recoveryKeys } from "../sync/fakeHestia";
import type { MakeHestia } from "../sync/hestia";
import { changeRecovery, connect, connectionType, deviceLink, disconnect, homes, homeTroubleOf, isConnected, linkHome, needsAttention, proceed, removeOthers, sharedRecovery, startConnection, unlinkHome, useConnection, wantsPassphrase } from "./connection";
import { recoveryId, recoveryType } from "../sync/recovery";
import { startData } from "./data";
import { startVault } from "./vault";

// jsdom has a Uint8Array of its own; the database hands out Node's, which the code would take for damaged.
vi.hoisted(() => {
  globalThis.Uint8Array = structuredClone(new Uint8Array()).constructor as Uint8ArrayConstructor;
});

const passphrase = "a synthetic passphrase";
const server = "https://hestia.example";
const nothing: Arrival = { signIn: "none", entries: new Map() };
// Argon2id takes its time on purpose; which passphrase it was is all that counts here.
const kdf: Kdf = async (typed, { salt }) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(typed + salt.join())));

let world: { signedIn: FakeAccount };
let make: MakeHestia;
let open: Device | undefined;
let made = 0;

/** A browser. Only one has its page open at a time, as the app's state is the page's. */
class Device {
  readonly name = `device-${++made}`;
  storage!: Vaulted;
  private stopVault = () => {};

  /** Loads the page: closes what was open, and opens with `typed` if there is a lock. */
  async load(arrival: Arrival = nothing, typed: string | PasskeyAnswer | undefined = passphrase, address: string | undefined = server): Promise<void> {
    await open?.close();
    open = this;
    let storage = await openStorage(this.name, undefined, kdf);
    const locked = !storage;
    storage ??= await openStorage(this.name, typed, kdf);
    if (!storage) throw new Error("locked");
    this.storage = storage;
    await startData(storage);
    this.stopVault = await startVault(storage, () => {});
    await startConnection(storage, address, arrival, locked && storage.openedBy === "passphrase" ? (typed as string) : undefined, make, { request: (async (_: string, __: unknown, work: () => unknown) => work()) as never });
  }
  async close(): Promise<void> {
    open = undefined;
    this.stopVault();
    // Everything that is on its way has to be done before the storage goes.
    await new Promise((done) => setTimeout(done, 30));
    this.storage.close();
  }

  /** To the server and back. */
  async signIn(code?: string): Promise<void> {
    if (code) await this.load({ ...nothing, code });
    await connect();
    window.history.replaceState(null, "", "/settings/devices?code=c&state=here");
    await this.load(await takeArrival(server, make));
    window.history.replaceState(null, "", "/");
  }

  async write(name: string): Promise<void> {
    await this.storage.put(personaType, { ...newPersona(), id: crypto.randomUUID(), name });
  }
  names = async () => (await this.storage.list(personaType)).map((p) => p.name).sort();
}

const state = () => useConnection.getState().state;
const asked = (question: object) => vi.waitFor(() => expect(state()).toMatchObject({ kind: "arriving", question }));
const synced = () => vi.waitFor(() => expect(state()).toMatchObject({ kind: "on", sync: { kind: "synced" } }));

async function first(): Promise<Device> {
  const device = new Device();
  await device.load();
  await device.signIn();
  await asked({ ask: "passphrase" });
  await proceed({ passphrase });
  await asked({ ask: "saved" });
  await proceed({ saved: true });
  await synced();
  return device;
}
async function joined(link: string): Promise<Device> {
  const device = new Device();
  await device.signIn(codeIn(link));
  await asked({ ask: "passphrase" });
  await proceed({ passphrase });
  await synced();
  return device;
}

beforeEach(() => {
  world = { signedIn: new FakeAccount("one") };
  make = fakeHestia(world);
  sessionStorage.clear();
});
afterEach(async () => {
  await open?.close();
});

describe("an app that a passkey opened", () => {
  const giveItAPasskey = async (device: Device, words: string): Promise<PasskeyAnswer> => {
    const answer = { id: Uint8Array.of(1), secret: new Uint8Array(32).fill(7) };
    const { salt } = await device.storage.passkeys();
    expect(await device.storage.addPasskey(words, salt, answer, 1)).toBe(true);
    return answer;
  };

  it("needs the passphrase to connect, and a long enough one", async () => {
    const device = new Device();
    await device.load();
    await device.storage.lock("short one", newRecoveryKey());
    const answer = await giveItAPasskey(device, "short one");
    expect(await wantsPassphrase(device.storage, nothing)).toBe(false);
    expect(await wantsPassphrase(device.storage, { ...nothing, signIn: "done" })).toBe(true);
    await connect();
    window.history.replaceState(null, "", "/settings/devices?code=c&state=here");
    await device.load(await takeArrival(server, make), answer);
    window.history.replaceState(null, "", "/");
    expect(device.storage.openedBy).toBe("passkey");
    // Who said "later" is asked for one all the same.
    await asked({ ask: "passphrase" });
    expect(await wantsPassphrase(device.storage, nothing)).toBe(true);
    await proceed({ passphrase });
    await asked({ ask: "saved" });
    await proceed({ saved: true });
    await synced();
    expect(await device.storage.opens(passphrase)).toBe(true);
    expect(await wantsPassphrase(device.storage, nothing)).toBe(false);
  });

  it("needs it as well when the recovery key was changed on another device", async () => {
    const one = await first();
    const answer = await giveItAPasskey(one, passphrase);
    await one.load(nothing, answer);
    await synced();
    expect(await wantsPassphrase(one.storage, nothing)).toBe(false);
    // As it arrives by the sync.
    await one.storage.put(recoveryType, { id: recoveryId, key: writeRecoveryKey(newRecoveryKey()) });
    expect(await wantsPassphrase(one.storage, nothing)).toBe(true);
  });
});

describe("connecting", () => {
  it("offers nothing where no server is set", async () => {
    await new Device().load(nothing, undefined, "");
    expect(state()).toEqual({ kind: "none" });
  });

  it("the first device: a lock, a recovery key to be saved, and everything is sent", async () => {
    const device = new Device();
    await device.load();
    expect(state()).toEqual({ kind: "off" });
    await device.write("Akane");
    await device.signIn();
    await asked({ ask: "passphrase" });
    await proceed({ passphrase: "too short" });
    await asked({ ask: "passphrase" });
    await proceed({ passphrase });
    await asked({ ask: "saved", key: recoveryKeys[0] });
    expect(world.signedIn.server.stored.size).toBe(0);
    await proceed({ saved: true });
    await synced();
    expect(device.storage.locked).toBe(true);
    expect(await device.storage.recovers(recoveryKeys[0]!)).toBe(true);
    expect([...world.signedIn.server.stored.values()].map((s) => s.collection).sort()).toEqual(["personas", "recovery"]);
  });

  it("goes on where it was left, and shows the recovery key until it is saved", async () => {
    const device = new Device();
    await device.load();
    await device.signIn();
    await device.load();
    await asked({ ask: "passphrase" });
    await proceed({ passphrase });
    await asked({ ask: "saved", key: recoveryKeys[0] });
    await device.load();
    await asked({ ask: "passphrase" });
    await proceed({ passphrase });
    await asked({ ask: "saved", key: recoveryKeys[0] });
  });

  it("says so if somebody declined, or came back too late", async () => {
    const device = new Device();
    await device.load({ ...nothing, signIn: "declined" });
    expect(useConnection.getState()).toMatchObject({ news: "declined", state: { kind: "off" } });
    window.history.replaceState(null, "", "/settings/devices?code=c&state=here");
    await device.load(await takeArrival(server, make));
    expect(useConnection.getState().news).toBe("failed");
    expect(window.location.search).toBe("");
  });

  it("tries again once the server answers", async () => {
    const device = new Device();
    await device.load();
    await device.signIn();
    world.signedIn.reachable = false;
    await proceed({ passphrase });
    await asked({ ask: "again", problem: "unreachable" });
    world.signedIn.reachable = true;
    await proceed();
    await asked({ ask: "saved" });
  });
});

describe("another device", () => {
  it("gets everything with a link that works once", async () => {
    const one = await first();
    await one.write("Akane");
    await synced();
    const { link, used } = await deviceLink();
    expect(link).toMatch(/\/join#hestia-device:/);
    expect(await used()).toBe(false);
    await one.close();
    const two = await joined(link);
    expect(await used()).toBe(true);
    expect(await two.names()).toEqual(["Akane"]);
    expect(await two.storage.recovers(recoveryKeys[0]!)).toBe(true);
    expect(await two.storage.recovers(recoveryKeys[1]!)).toBe(false);

    const three = new Device();
    await three.signIn(codeIn(link));
    await proceed({ passphrase });
    await asked({ ask: "code", wrong: true });
    await proceed({ code: recoveryKeys[0]! });
    await synced();
    expect(await three.names()).toEqual(["Akane"]);
  });

  it("asks what to do with what it has itself", async () => {
    const one = await first();
    await one.write("Akane");
    await synced();
    for (const [own, names] of [["drop", ["Akane"]], ["add", ["Akane", "Ilse"]]] as const) {
      const other = new Device();
      await other.load();
      await other.write("Ilse");
      await other.signIn();
      await proceed({ passphrase });
      await asked({ ask: "code", wrong: false });
      await proceed({ code: recoveryKeys[0]! });
      await asked({ ask: "own" });
      await proceed({ own });
      await synced();
      expect(await other.names()).toEqual(names);
      const theirs = [...world.signedIn.server.stored.values()].filter((s) => s.collection === "personas");
      expect(theirs.map((s) => (s.value as { name: string }).name).sort()).toEqual(names);
    }
  });

  it("is out once another has signed out all others, keeps what it has, and can be let in again", async () => {
    const one = await first();
    const { link } = await deviceLink();
    const two = await joined(link);
    await two.write("Ilse");
    await synced();
    await one.load();
    await synced();
    const key = await removeOthers(passphrase);
    expect(key).toBe(recoveryKeys[1]);
    expect(await one.storage.recovers(key)).toBe(true);
    await vi.waitFor(() => expect([...world.signedIn.server.stored.values()].find((r) => r.collection === "recovery")?.value).toMatchObject({ key }));
    const again = await deviceLink();

    await two.load();
    await vi.waitFor(() => expect(state()).toMatchObject({ kind: "on", sync: { kind: "stopped", problem: "signedOut" } }));
    expect(needsAttention(useConnection.getState())).toBe(true);
    expect(await two.names()).toEqual(["Ilse"]);
    await two.signIn();
    await asked({ ask: "code", wrong: false });
    await proceed({ code: again.link });
    await synced();
    // Its lock takes the new recovery key the next time the passphrase is typed.
    await two.load();
    await vi.waitFor(async () => expect(await two.storage.recovers(key)).toBe(true));
  });

  it("takes over a recovery key that was changed elsewhere, the next time it is opened", async () => {
    const one = await first();
    const two = await joined((await deviceLink()).link);
    await one.load();
    await synced();
    const key = await changeRecovery(passphrase);
    await synced();
    await two.load();
    await synced();
    expect(await sharedRecovery()).toBe(key);
    await two.load();
    await vi.waitFor(async () => expect(await two.storage.recovers(key)).toBe(true));
  });
});

describe("somebody else in the same browser", () => {
  it("gets nothing and gives nothing", async () => {
    const device = await first();
    await device.write("Akane");
    await synced();
    const mine = world.signedIn;
    const sent = mine.server.stored.size;
    world.signedIn = new FakeAccount("two");
    await device.signIn();
    expect(useConnection.getState().news).toBe("stranger");
    await synced();
    expect(world.signedIn.server.stored.size).toBe(0);
    expect(world.signedIn.key).toBeUndefined();
    expect(mine.server.stored.size).toBe(sent);
  });

  it("is asked first when the one before has disconnected and left things here", async () => {
    const device = await first();
    await device.write("Akane");
    await synced();
    await disconnect();
    expect(useConnection.getState().state).toEqual({ kind: "off" });
    expect(await device.names()).toEqual(["Akane"]);
    expect(await device.storage.list(connectionType)).not.toContainEqual(expect.objectContaining({ id: "connection" }));
    world.signedIn = new FakeAccount("two");
    await device.signIn();
    await asked({ ask: "own" });
    await proceed({ own: "drop" });
    await asked({ ask: "saved" });
    await proceed({ saved: true });
    await synced();
    expect([...world.signedIn.server.stored.values()].map((s) => s.collection)).toEqual(["recovery"]);
  });
});

it("a server that whoever runs this has changed gets nothing", async () => {
  const device = await first();
  await device.load(nothing, passphrase, "https://other.example");
  expect(useConnection.getState()).toMatchObject({ news: "moved" });
  expect(isConnected(useConnection.getState())).toBe(true);
  await disconnect();
  expect(state()).toEqual({ kind: "off" });
});

it("a backup holds nothing of the connection", async () => {
  const device = await first();
  const text = new TextDecoder("latin1").decode(await (await device.storage.backup(1)).arrayBuffer());
  expect(text).not.toMatch(/"?(device|recovery|sync)"?.{0,8}[\w-]{20}/);
  expect(readRecoveryKey(recoveryKeys[1]!)).toHaveLength(32);
});

it("a link to join leaves the address at once", async () => {
  window.history.replaceState(null, "", "/join#hestia-device:1:abc:https://hestia.example");
  expect(await takeArrival(server, make)).toMatchObject({ code: "hestia-device:1:abc:https://hestia.example" });
  expect(window.location.pathname + window.location.hash).toBe("/settings/devices");
});

describe("calls through the server", () => {
  const address = "https://api.example.com";
  const way = { by: "hestia" } as const;
  it("are offered while the device is connected, for addresses somebody has allowed", async () => {
    const device = new Device();
    await device.load();
    await expect(via(way)(address)).rejects.toMatchObject({ trouble: "away" });
    await device.signIn();
    await proceed({ passphrase, saved: true });
    await synced();
    await loadWays();
    expect(useWays.getState().offered).toEqual([{ way, name: "hestia.example", online: true, reads: true }]);
    await expect(via(way)(address)).rejects.toMatchObject({ trouble: "forbidden", detail: address });
    await expect(allow(way, `${address}/v1`)).rejects.toMatchObject({ trouble: "forbidden", detail: address });
    expect([...world.signedIn.wanted]).toEqual([address]);
    world.signedIn.allowed.add(address);
    await allow(way, address);
    expect(await (await via(way)(`${address}/v1`)).text()).toBe(`hestia ${address}/v1`);

    world.signedIn.reachable = false;
    await expect(via(way)(address)).rejects.toMatchObject({ trouble: "unreachable" });
    world.signedIn.reachable = true;
    await disconnect();
    expect(useWays.getState().offered).toEqual([]);
    await expect(via(way)(address)).rejects.toMatchObject({ trouble: "away" });
  });

  it("go through a computer at home once it is linked, and nowhere else when it is off", async () => {
    const device = new Device();
    await device.load();
    await device.signIn();
    await proceed({ passphrase, saved: true });
    await synced();
    const attic = { name: "Attic", online: false, linked: false };
    world.signedIn.homes.set("k3", attic);
    world.signedIn.allowed.add(address);
    const home = { by: "home", id: "k3" } as const;
    const why = (work: Promise<unknown>) => work.then(() => undefined, homeTroubleOf);
    expect(await why(linkHome("hestia-link:other"))).toBe("wrong");
    expect(await why(linkHome("hestia-link:k3"))).toBe("offline");
    await expect(via(home)(address)).rejects.toMatchObject({ trouble: "away" });
    attic.online = true;

    // After the page was loaded the vault is locked, and opens for this.
    await device.load();
    await linkHome("hestia-link:k3");
    expect(await homes()).toMatchObject([{ id: "k3", linked: true }]);
    expect(useWays.getState().offered).toContainEqual({ way: home, name: "Attic", online: true, reads: false });
    expect(await (await via(home)(address)).text()).toBe(`k3 ${address}`);

    attic.online = false;
    await expect(via(home)(address)).rejects.toMatchObject({ trouble: "away" });
    attic.online = true;
    await unlinkHome("k3");
    expect(useWays.getState().offered.map((o) => o.way)).toEqual([way]);
    await expect(via(home)(address)).rejects.toMatchObject({ trouble: "away" });
  });

  it("reach a service at home only by its own computer, and nobody else when that is off", async () => {
    const device = new Device();
    await device.load();
    await device.signIn();
    await proceed({ passphrase, saved: true });
    await synced();
    const ollama = { id: "s1", name: "Ollama", classes: ["llm::ollama"] };
    const attic = { name: "Attic", online: true, linked: true, services: [ollama] };
    world.signedIn.homes.set("k3", attic);
    world.signedIn.homes.set("k4", { name: "Cellar", online: true, linked: true, services: [ollama] });
    world.signedIn.homes.set("k5", { name: "Shed", online: true, linked: false, services: [ollama] });
    await device.load();
    await loadServices();
    const { services } = useWays.getState();
    expect(services).toEqual(["Attic", "Cellar"].map((at, n) => ({ way: { by: "service", home: `k${n + 3}`, id: "s1", name: "Ollama", at }, address: "https://s1.home.invalid", speaks: ["llm::ollama"] })));
    const [, { way: cellar, address: there }] = services as [HomeService, HomeService];
    // Allowed at home already: nobody is asked again, and the server hears no address.
    await allow(cellar, there);
    expect([...world.signedIn.wanted]).toEqual([]);

    // Another visit, which has only what the record says.
    await device.load();
    expect(await (await via({ ...cellar })(`${there}/api/tags`)).text()).toBe("Cellar: Ollama /api/tags");
    const { way } = services[0]!;
    attic.online = false;
    await expect(via(way)(`${there}/api/tags`)).rejects.toMatchObject({ trouble: "away" });
    attic.online = true;
    expect(await (await via(way)(`${there}/api/tags`)).text()).toBe("Attic: Ollama /api/tags");
    attic.services = [];
    await expect(via(way)(`${there}/api/tags`)).rejects.toMatchObject({ trouble: "away" });
    await disconnect();
    expect(useWays.getState().services).toEqual([]);
    await expect(via(cellar)(there)).rejects.toMatchObject({ trouble: "away" });
  });

  it.each([
    [403, "right"],
    [404, "off"],
  ] as const)("still go through the server where computers at home are left out (%i)", async (status, trouble) => {
    const device = new Device();
    await device.load();
    await device.signIn();
    await proceed({ passphrase, saved: true });
    await synced();
    world.signedIn.noHomes = status;
    await loadWays();
    expect(useWays.getState().offered.map((o) => o.way)).toEqual([way]);
    expect(await homes().catch(homeTroubleOf)).toBe(trouble);
  });
});
