// SPDX-License-Identifier: AGPL-3.0-or-later
// @vitest-environment node
import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { vaultType } from "../notes/note";
import { openStorage, type Vaulted } from "../storage/sealed";
import { FakeServer, offline } from "./fakeRemote";
import { RemoteError } from "./remote";
import { startSync, type SyncState } from "./runner";
import { syncedTypes } from "./types";

let server: FakeServer;
let storage: Vaulted;
let number = 0;
const stops: (() => void)[] = [];
beforeEach(async () => {
  server = new FakeServer();
  storage = (await openStorage(`runner-${++number}`, undefined, async () => new Uint8Array(32)))!;
});
afterEach(() => {
  stops.splice(0).forEach((s) => s());
  storage.close();
  vi.useRealTimers();
});

/** Web Locks, as far as they are needed: one after the other. */
function locks(): Pick<LockManager, "request"> {
  let last: Promise<unknown> = Promise.resolve();
  return { request: ((_: string, __: object, work: () => Promise<unknown>) => (last = last.then(work))) as LockManager["request"] };
}
function start(trouble?: (when: "before" | "after") => void, shared = locks()) {
  const states: SyncState[] = [];
  const sync = startSync(storage, server.connect(trouble), syncedTypes, (s) => states.push(s), shared);
  stops.push(sync.stop);
  return { states, last: () => states.at(-1), ...sync };
}
const vault = (id: string) => ({ ...vaultType.fresh(id), name: id });

describe("syncing by itself", () => {
  it("sends a change made here, and takes one made elsewhere", async () => {
    const a = start();
    await vi.waitFor(() => expect(a.last()?.kind).toBe("synced"));
    await storage.put(vaultType, vault("here"));
    await vi.waitFor(() => expect(server.stored.has("vaults/here")).toBe(true));
    await server.connect().write([{ collection: "vaults", key: "there", base: 0, seen: 0, value: vault("there") }]);
    await vi.waitFor(async () => expect(await storage.get(vaultType, "there")).toBeDefined());
    await vi.waitFor(() => expect(a.last()?.kind).toBe("synced"));
  });

  it("comes to rest", async () => {
    await storage.put(vaultType, vault("here"));
    let requests = 0;
    const a = start(() => void requests++);
    await vi.waitFor(() => expect(a.last()?.kind).toBe("synced"));
    await new Promise((done) => setTimeout(done, 50));
    const before = requests;
    await new Promise((done) => setTimeout(done, 100));
    expect(requests).toBe(before);
  });

  it("tries again by itself while the server is away, less and less often", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    let away = true;
    let tries = 0;
    const a = start((when) => {
      if (when === "before") tries++;
      if (away) offline();
    });
    await vi.waitFor(() => expect(a.last()).toEqual({ kind: "stopped", problem: "unreachable" }));
    expect(tries).toBe(1);
    await vi.advanceTimersByTimeAsync(5_000);
    await vi.waitFor(() => expect(tries).toBe(2));
    await vi.advanceTimersByTimeAsync(5_000);
    expect(tries).toBe(2);
    away = false;
    await vi.advanceTimersByTimeAsync(5_000);
    await vi.waitFor(() => expect(a.last()?.kind).toBe("synced"));
  });

  it("waits for the person where trying again wouldn't help", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    let out = true;
    const a = start(() => {
      if (out) throw new RemoteError("signedOut");
    });
    await vi.waitFor(() => expect(a.last()).toEqual({ kind: "stopped", problem: "signedOut" }));
    const before = a.states.length;
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(a.states).toHaveLength(before);
    out = false;
    a.again();
    await vi.waitFor(() => expect(a.last()?.kind).toBe("synced"));
  });

  it("is done by one tab, and by the next when that one ends", async () => {
    const shared = locks();
    const a = start(undefined, shared);
    const b = start(undefined, shared);
    await vi.waitFor(() => expect(a.last()?.kind).toBe("synced"));
    expect(b.states).toEqual([{ kind: "elsewhere" }]);
    a.stop();
    await vi.waitFor(() => expect(b.last()?.kind).toBe("synced"));
  });
});
