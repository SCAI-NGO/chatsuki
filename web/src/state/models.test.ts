// SPDX-License-Identifier: AGPL-3.0-or-later
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { connectionType } from "../models/records";
import { type Proxy, setProxy, type Way } from "../net/ways";
import { memoryStorage } from "../storage/memory";
import type { Storage } from "../storage/records";
import { changeConnection, chooseWay, connect, loadOffers, useModels } from "./models";
import { startData } from "./data";

const hestia: Way = { by: "hestia" };
const address = "https://models.example.org";
let storage: Storage;
let called: string[];
let allowed: boolean;
let there: boolean;

const answer = async (by: string, to: string) => {
  called.push(`${by} ${to}`);
  if (!there) throw new TypeError("Failed to fetch");
  return Response.json({ data: [{ id: "tiny", owned_by: "vllm" }] });
};
const proxy: Proxy = {
  offered: async () => [{ way: hestia, name: "hestia.example", online: true, reads: true }],
  fetch: (_, input) => answer("hestia", String(input)),
  allow: async (_, origin) => (called.push(`allow ${origin}`), allowed),
};
const ways = () => new Set(called.map((c) => c.split(" ")[0]));

beforeEach(async () => {
  called = [];
  allowed = there = true;
  vi.stubGlobal("fetch", (to: string) => answer("browser", to));
  setProxy(["hestia"], proxy);
  storage = memoryStorage();
  await startData(storage);
});
afterEach(() => {
  setProxy(["hestia"], undefined);
  vi.unstubAllGlobals();
});

it("asks a new server only by the way that was chosen, and keeps the way", async () => {
  expect(await connect(address, "secret", hestia)).toMatchObject({ address, way: hestia });
  expect(called[0]).toBe(`allow ${address}`);
  expect(ways()).toEqual(new Set(["allow", "hestia"]));
  expect(await storage.list(connectionType)).toMatchObject([{ way: hestia }]);
});

it("connects nothing before the address is allowed", async () => {
  allowed = false;
  expect(await connect(address, "secret", hestia)).toEqual({ trouble: "forbidden", detail: address });
  expect(called).toEqual([`allow ${address}`]);
  expect(await storage.list(connectionType)).toEqual([]);
});

it("changes to another way, and stays on the old one where the new one may not", async () => {
  const { id } = (await connect(address, "")) as { id: string };
  expect(ways()).toEqual(new Set(["browser"]));
  allowed = false;
  expect(await chooseWay(id, hestia)).toMatchObject({ trouble: "forbidden" });
  expect(useModels.getState().connections[0]!.way).toEqual({ by: "direct" });
  allowed = true;
  called = [];
  expect(await chooseWay(id, hestia)).toBeUndefined();
  await loadOffers(id);
  expect(ways()).toEqual(new Set(["allow", "hestia"]));
  await changeConnection(id, { own: false });
  expect((await storage.get(connectionType, id))?.way).toEqual(hestia);
});

it("never goes directly because the chosen way is closed", async () => {
  const { id } = (await connect(address, "", hestia)) as { id: string };
  called = [];
  there = false;
  await loadOffers(id, true);
  setProxy(["hestia"], undefined);
  await loadOffers(id, true);
  expect(useModels.getState().offered.get(id)).toEqual({ trouble: "away", detail: "" });
  expect(ways()).toEqual(new Set(["hestia"]));
});

it("asks connections from before there was a choice directly", () => {
  expect(connectionType.read({ id: "a", address }).way).toEqual({ by: "direct" });
});
