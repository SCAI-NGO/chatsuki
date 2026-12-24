// SPDX-License-Identifier: AGPL-3.0-or-later
import type { SignIn } from "@chatsuki/tools";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { memoryStorage } from "../../storage/memory";
import type { Storage } from "../../storage/records";
import { type McpServer, mcpServerType } from "./records";
import { callMcp, connectMcp, setSyncFirst, startMcp, useMcp } from "./services";

const tool = { name: "look", title: "Look", description: "", input: {}, reads: true };
const signIn: SignIn = { issuer: "https://id.example", token: "https://id.example/token", client: "c", secret: "", resource: "https://mcp.example/mcp", access: "a1", refresh: "r1", ends: null, at: 1 };
let storage: Storage;
let good: string;
let renewals: string[];
let answer: () => Response;
const never = new AbortController().signal;
const start = async (change: Partial<SignIn> = {}) => {
  await storage.put(mcpServerType, { ...mcpServerType.fresh("s"), name: "Harbour", address: "https://mcp.example/mcp", tools: [tool], signIn: { ...signIn, ...change } });
  await startMcp(storage);
};
const server = () => useMcp.getState().servers[0]!;
beforeEach(() => {
  storage = memoryStorage();
  good = "a2";
  renewals = [];
  answer = () => Response.json({ access_token: "a2", refresh_token: "r2", token_type: "Bearer", expires_in: 3600 });
  setSyncFirst(async () => {});
  vi.stubGlobal("fetch", async (to: string, init: RequestInit) => {
    if (to === signIn.token) {
      renewals.push(new URLSearchParams(init.body as string).get("refresh_token")!);
      return answer();
    }
    if ((init.headers as Record<string, string>).Authorization !== `Bearer ${good}`) return new Response("", { status: 401 });
    const { id, method } = JSON.parse(init.body as string);
    return Response.json({ jsonrpc: "2.0", id, result: method === "tools/list" ? { tools: [{ name: "look", inputSchema: {} }] } : { content: [{ type: "text", text: "seen" }] } });
  });
});
afterEach(() => vi.unstubAllGlobals());

it("renews an access that has ended, once, and keeps the new one", async () => {
  await start({ ends: Date.now() - 1 });
  const s = server();
  expect(await Promise.all([callMcp(s, tool, {}, never), callMcp(s, tool, {}, never)])).toEqual(Array(2).fill({ text: "seen", ok: true }));
  expect(renewals[0]).toBe("r1");
  expect((await storage.get(mcpServerType, "s"))!.signIn).toMatchObject({ access: "a2", refresh: "r2" });
  expect(server().signIn).toMatchObject({ access: "a2" });
});
it("renews one that the server refuses, though it should hold", async () => {
  await start();
  expect(await callMcp(server(), tool, {}, never)).toMatchObject({ ok: true });
  expect(renewals).toEqual(["r1"]);
});
it("takes what another device has renewed instead of asking again", async () => {
  await start({ ends: 1 });
  setSyncFirst(async () => void (await storage.change<McpServer>(mcpServerType, "s", { signIn: { ...signIn, access: "a2", at: 2 } })));
  expect(await callMcp(server(), tool, {}, never)).toMatchObject({ ok: true });
  expect(renewals).toEqual([]);
});
it("says when somebody has to sign in again, but not for a pause", async () => {
  await start({ ends: 1 });
  answer = () => new Response("", { status: 503 });
  await expect(callMcp(server(), tool, {}, never)).rejects.toMatchObject({ trouble: "busy" });
  expect(server().signIn!.refresh).toBe("r1");
  answer = () => Response.json({ error: "invalid_grant" }, { status: 400 });
  await expect(callMcp(server(), tool, {}, never)).rejects.toMatchObject({ name: "SignInNeeded" });
  expect(server().signIn).toMatchObject({ access: "", refresh: "" });
  expect(await connectMcp(server(), server())).toMatchObject({ trouble: "signIn" });
  good = "a3";
  expect(await connectMcp(server(), { ...server(), signIn: { ...signIn, access: "a3", at: 9 } })).toBeUndefined();
  expect(server().signIn).toMatchObject({ access: "a3" });
});
it("goes nowhere else than where it was allowed", async () => {
  await start({ access: "a2" });
  const asked = server();
  await storage.change<McpServer>(mcpServerType, "s", { address: "https://other.example/mcp" });
  await startMcp(storage);
  await expect(callMcp(asked, tool, {}, never)).rejects.toMatchObject({ trouble: "away" });
});
it("of two renewed ones the later is good", () => {
  const { settle } = mcpServerType.sync!;
  const row = (at: number) => ({ ...mcpServerType.fresh("s"), signIn: { ...signIn, at } });
  expect(settle!(new Set(["signIn"]), row(1), row(2))).toEqual({ signIn: row(2).signIn });
  expect(settle!(new Set(["name"]), row(1), row(2))).toEqual({});
});
