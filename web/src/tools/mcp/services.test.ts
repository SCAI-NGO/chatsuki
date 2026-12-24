// SPDX-License-Identifier: AGPL-3.0-or-later
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { direct } from "../../net/ways";
import { personaType } from "../../personas/persona";
import { deleteMcp, startData, useData } from "../../state/data";
import { memoryStorage } from "../../storage/memory";
import type { Storage } from "../../storage/records";
import { mcpServerType } from "./records";
import { changeMcp, connectMcp, useMcp } from "./services";

let storage: Storage;
let tools: string[];
beforeEach(async () => {
  tools = ["look"];
  vi.stubGlobal("fetch", async (_: string, init: RequestInit) => {
    const { id, method } = JSON.parse(init.body as string);
    if ((init.headers as Record<string, string>).Authorization !== "Bearer right") return new Response("", { status: 401 });
    return Response.json({ jsonrpc: "2.0", id, result: method === "tools/list" ? { tools: tools.map((name) => ({ name, inputSchema: {} })) } : { serverInfo: { name: "Harbour" } } });
  });
  storage = memoryStorage();
  await storage.put(personaType, { ...personaType.fresh("p"), tools: ["web"] });
  await startData(storage);
});
afterEach(() => vi.unstubAllGlobals());

it("a server is connected once it has said what it offers, and changed without losing what was chosen", async () => {
  const at = { name: "", address: "https://mcp.example/mcp", key: "wrong", way: direct, signIn: null };
  expect(await connectMcp(undefined, at)).toMatchObject({ trouble: "key" });
  expect(useMcp.getState().servers).toEqual([]);
  expect(await connectMcp(undefined, { ...at, key: "right" })).toBeUndefined();
  const [server] = useMcp.getState().servers;
  expect(server).toMatchObject({ name: "Harbour", asking: "always", tools: [{ name: "look", reads: false }] });
  await changeMcp(server!.id, { off: ["look"], asking: "changes" });
  tools = ["look", "move"];
  expect(await connectMcp(server, server!)).toBeUndefined();
  expect(await storage.list(mcpServerType)).toMatchObject([{ off: ["look"], asking: "changes", tools: [{ name: "look" }, { name: "move" }] }]);
});

it("nobody keeps a way to a server that is gone", async () => {
  await connectMcp(undefined, { name: "Mine", address: "https://mcp.example/mcp", key: "right", way: direct, signIn: null });
  const { id } = useMcp.getState().servers[0]!;
  const { changePersona } = await import("../../state/data");
  changePersona("p", { tools: ["web", id] });
  await deleteMcp(id);
  expect(useMcp.getState().servers).toEqual([]);
  expect(await storage.list(mcpServerType)).toEqual([]);
  expect(useData.getState().personas[0]!.tools).toEqual(["web"]);
});
