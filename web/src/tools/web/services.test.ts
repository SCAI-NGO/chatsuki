// SPDX-License-Identifier: AGPL-3.0-or-later
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { startData } from "../../state/data";
import { direct } from "../../net/ways";
import { memoryStorage } from "../../storage/memory";
import type { Storage } from "../../storage/records";
import { speechKeyType } from "../../voice/records";
import { webKeyType } from "./records";
import { chooseSearcher, connectWeb, disconnectWeb, searcherNow, startWeb } from "./services";

let storage: Storage;
let keys: string[];
beforeEach(async () => {
  keys = [];
  vi.stubGlobal("fetch", async (to: string, init: RequestInit) => {
    const key = (init.headers as Record<string, string>).Authorization ?? "";
    keys.push(key);
    return key === "Bearer wrong" ? Response.json({ error: "no" }, { status: 401 }) : Response.json(to.includes("nano-gpt") ? { data: [] } : { results: [] });
  });
  storage = memoryStorage();
  await storage.put(speechKeyType, { ...speechKeyType.fresh("nano-gpt"), key: "of the voice" });
  await startData(storage);
});
afterEach(() => vi.unstubAllGlobals());

it("a service is connected once it has answered, and is kept", async () => {
  expect(await connectWeb("ollama", " wrong ", direct)).toMatchObject({ trouble: "key" });
  expect(searcherNow()).toBeUndefined();
  expect(await connectWeb("ollama", "right", direct)).toBeUndefined();
  await startWeb(storage);
  expect(searcherNow()).toMatchObject({ searcher: { id: "ollama" }, access: { key: "right" } });
  await disconnectWeb("ollama");
  expect(searcherNow()).toBeUndefined();
  expect(await storage.list(webKeyType)).toEqual([]);
});
it("uses the key given for a voice there, and what was chosen", async () => {
  expect(await connectWeb("nano-gpt", "", direct)).toBeUndefined();
  expect(keys).toEqual(["Bearer of the voice"]);
  await connectWeb("ollama", "right", direct);
  await chooseSearcher("nano-gpt/brave");
  await startWeb(storage);
  expect(searcherNow()).toMatchObject({ searcher: { provider: "brave" }, access: { key: "of the voice" } });
  // What was chosen is gone: another one takes its place.
  await disconnectWeb("nano-gpt");
  expect(searcherNow()).toMatchObject({ searcher: { id: "ollama" } });
});
