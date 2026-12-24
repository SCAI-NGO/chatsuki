// SPDX-License-Identifier: AGPL-3.0-or-later
import { ServerError } from "@chatsuki/models";
import { expect, it, vi } from "vitest";
import { setUnseen, useAsking } from "./asking";
import { mcpServerType, type McpServer } from "./records";
import { mcpTools } from "./toolbox";

const tool = (name: string, reads = false) => ({ name, title: name.toUpperCase(), description: "Does it", input: { type: "object" }, reads });
const server = (change: Partial<McpServer> = {}): McpServer => ({ ...mcpServerType.fresh("s1"), name: "Harbour", address: "https://mcp.example/mcp", tools: [tool("look", true), tool("move")], ...change });
const using = (args: Record<string, unknown> = {}, signal = new AbortController().signal) => ({ room: 1_000, signal, steps: [], args });
let chats = 0;
const box = (s: McpServer, use = vi.fn(async () => ({ text: "done", ok: true })), chat = `c${++chats}`) => ({ use, chat, box: mcpTools([s], chat, ["search_web"], use)[0]! });
const asked = (chat: string) => useAsking.getState().open.get(chat);

it("offers what is switched on, under names that say whose it is", () => {
  expect(box(server({ off: ["move"] })).box.tools.map((t) => t.name)).toEqual(["harbour_look"]);
  expect(mcpTools([server({ off: ["look", "move"] })], "c", [], vi.fn())).toEqual([]);
  expect(mcpTools([server(), server({ id: "s2" })], "c", [], vi.fn()).flatMap((b) => b.tools.map((t) => t.name))).toEqual(["harbour_look", "harbour_move", "harbour_look_2", "harbour_move_2"]);
});

it("runs nothing before somebody has said yes", async () => {
  const { box: b, use, chat } = box(server());
  const done = b.use("harbour_move", {}, using({ to: 3 }));
  expect(use).not.toHaveBeenCalled();
  expect(asked(chat)).toMatchObject({ name: "Harbour", host: "mcp.example", title: "MOVE", input: { to: 3 } });
  asked(chat)!.answer("yes");
  expect(await done).toEqual({ result: "done", ok: true, note: null, by: "Harbour: MOVE" });
  expect(asked(chat)).toBeUndefined();
  // Once is once.
  const again = b.use("harbour_move", {}, using());
  asked(chat)!.answer("no");
  expect(await again).toMatchObject({ ok: false });
  expect(use).toHaveBeenCalledTimes(1);
});

it("doesn't ask again for what is allowed in the whole chat, but in others", async () => {
  const { box: b, chat } = box(server());
  const first = b.use("harbour_move", {}, using());
  asked(chat)!.answer("chat");
  await first;
  expect(await b.use("harbour_move", {}, using())).toMatchObject({ ok: true });
  void b.use("harbour_look", {}, using());
  expect(asked(chat)).toMatchObject({ tool: "look" });
  const other = box(server());
  void other.box.use("harbour_move", {}, using());
  expect(asked(other.chat)).toBeDefined();
});

it("asks only as often as was chosen", async () => {
  const changes = box(server({ asking: "changes" }));
  expect(await changes.box.use("harbour_look", {}, using())).toMatchObject({ ok: true });
  void changes.box.use("harbour_move", {}, using());
  expect(asked(changes.chat)).toBeDefined();
  expect(await box(server({ asking: "never" })).box.use("harbour_move", {}, using())).toMatchObject({ ok: true });
  // A word of a newer version counts as the strictest one.
  expect(mcpServerType.read({ id: "a", asking: "sometimes" }).asking).toBe("always");
});

it("stops waiting with the answer", async () => {
  const { box: b, use, chat } = box(server());
  const stop = new AbortController();
  const done = b.use("harbour_move", {}, using({}, stop.signal));
  stop.abort();
  await expect(done).rejects.toMatchObject({ name: "AbortError" });
  expect(asked(chat)).toBeUndefined();
  expect(use).not.toHaveBeenCalled();
});

it("runs nothing that had to be asked for while nobody looks at the screen", async () => {
  setUnseen(() => true);
  const { box: b, use } = box(server());
  expect(await b.use("harbour_move", {}, using())).toMatchObject({ ok: false, result: expect.stringContaining("screen") });
  expect(use).not.toHaveBeenCalled();
  setUnseen(() => false);
});

it("says what went wrong, and cuts what is too long", async () => {
  const s = server({ asking: "never" });
  expect(await box(s, vi.fn().mockRejectedValue(new ServerError("key", 401))).box.use("harbour_move", {}, using())).toMatchObject({ ok: false, result: expect.stringContaining("doesn't let the user in") });
  const { result } = await box(s, vi.fn().mockResolvedValue({ text: "a".repeat(5_000), ok: true })).box.use("harbour_move", {}, using());
  expect(result.length).toBeLessThanOrEqual(1_000);
  expect(result).toContain("cut off");
});
