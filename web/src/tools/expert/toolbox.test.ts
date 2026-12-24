// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Profile } from "@chatsuki/models";
import { describe, expect, it, vi } from "vitest";
import { adultsOnly } from "../../prompt/texts";
import type { Step } from "../../chats/step";
import type { Asked } from "../../test/models";
import { no, type Toolbox } from "../toolbox";
import { type Doing, expertTool } from "./toolbox";

type Said = { thinking?: string; text?: string; call?: [string, Record<string, unknown>]; cut?: boolean };
const profile = { sends: { off: { think: false }, low: { think: "low" }, high: { think: "high" } }, trace: "field", tools: { thinking: "yes", plain: "yes" }, results: "yes", context: { model: null, served: null, room: 4096 } } as unknown as Profile;

/** An expert that says these things one after the other, the last one over and over. */
function expert(says: (Said | Response | (() => never))[], { web, looked = profile }: { web?: Toolbox; looked?: Profile | null } = {}) {
  const asked: Asked[] = [];
  const doing: (Doing | undefined)[] = [];
  const fetch = vi.fn(async (_: string, init: RequestInit) => {
    asked.push(JSON.parse(init.body as string));
    const said = says.length > 1 ? says.shift()! : says[0]!;
    if (typeof said === "function") return said();
    if (said instanceof Response) return said;
    const { thinking, text, call, cut } = said;
    return new Response([{ message: { thinking } }, { message: { content: text } }, ...(call ? [{ message: { tool_calls: [{ function: { name: call[0], arguments: call[1] } }] } }] : []), { done: true, done_reason: cut ? "length" : "stop" }].map((l) => JSON.stringify(l)).join("\n"));
  });
  const server = { address: "http://localhost:1", key: "", kind: "ollama", keepsNothing: true, fetch: fetch as unknown as typeof globalThis.fetch } as const;
  return { asked, doing, box: expertTool({ name: "sage", server, model: "big/sage", profile: looked, web }, (d) => doing.push(d)) };
}
const using = (change = {}) => ({ room: 5_000, signal: new AbortController().signal, args: {}, steps: [] as Step[], ...change });
const web = (use: Toolbox["use"] = async () => ({ result: "Rebuilt in autumn", ok: true, note: null })): Toolbox => ({ about: "", wanted: true, use, tools: [{ name: "search_web", description: "", input: {} }] });

describe("an expert", () => {
  it("gets the question and nothing else, thinks as long as it can, and says what it does", async () => {
    const { asked, doing, box } = expert([{ thinking: "Wedderburn", text: "Yes, it is." }]);
    const steps = [{ id: "s", tool: "read_note", input: {}, result: "MY SECRET", ok: true, note: null, at: 0 }];
    expect(await box.use("ask_expert", { question: " Is it commutative? " }, using({ steps, args: { question: "x", more: "MY SECRET" } }))).toEqual({ result: "Yes, it is.", ok: true, note: null, by: "sage" });
    expect(asked).toHaveLength(1);
    expect(asked[0]!.messages.map((m) => m.role)).toEqual(["system", "user"]);
    expect(asked[0]!.messages[1]!.content).toBe("Is it commutative?");
    expect(asked[0]!.messages[0]!.content.endsWith(adultsOnly)).toBe(true);
    expect(JSON.stringify(asked)).not.toContain("SECRET");
    expect(asked[0]).toMatchObject({ model: "big/sage", think: "high" });
    expect(asked[0]!.tools).toBeUndefined();
    expect(doing).toEqual(["thinks", "answers", undefined]);
  });
  it("is asked nothing without a question", async () => {
    const { asked, box } = expert([{ text: "?" }]);
    expect(await box.use("ask_expert", { question: "  " }, using())).toMatchObject({ ok: false });
    expect(asked).toEqual([]);
  });
  it("is cut off where the asking model has no more room, and says so", async () => {
    const long = await expert([{ text: "a".repeat(900) }]).box.use("ask_expert", { question: "?" }, using({ room: 500 }));
    expect(long.result.length).toBeLessThanOrEqual(500);
    expect(long.result).toContain("cut off");
    expect((await expert([{ text: "Half", cut: true }]).box.use("ask_expert", { question: "?" }, using())).result).toMatch(/^Half\n\n\[It was longer/);
  });
  it("that can't be reached, or says nothing, is no failure of the whole answer", async () => {
    const lost = () => {
      throw new TypeError("Failed to fetch");
    };
    expect(await expert([lost]).box.use("ask_expert", { question: "?" }, using())).toMatchObject({ ok: false, by: "sage", result: expect.stringContaining("can't be reached") });
    expect(await expert([Response.json({}, { status: 401 })]).box.use("ask_expert", { question: "?" }, using())).toMatchObject({ ok: false, result: expect.stringContaining("key") });
    const silent = expert([{ thinking: "Hm" }]);
    expect(await silent.box.use("ask_expert", { question: "?" }, using())).toMatchObject({ ok: false });
    expect(silent.doing.at(-1)).toBeUndefined();
  });
  it("ends when the answer is stopped", async () => {
    const stop = new AbortController();
    const { box, doing } = expert([
      () => {
        stop.abort();
        throw new DOMException("Aborted", "AbortError");
      },
    ]);
    await expect(box.use("ask_expert", { question: "?" }, using({ signal: stop.signal }))).rejects.toThrow();
    expect(doing.at(-1)).toBeUndefined();
  });
});

describe("an expert that may search", () => {
  it("does so before it answers, and what it looked up is kept", async () => {
    const use = vi.fn(web().use);
    const before: Step = { id: "s", tool: "create_note", input: {}, result: "Written", ok: true, note: null, at: 0 };
    const { asked, doing, box } = expert([{ thinking: "Look", call: ["search_web", { query: "pier" }] }, { text: "In autumn." }], { web: web(use) });
    expect(await box.use("ask_expert", { question: "When?" }, using({ steps: [before] }))).toMatchObject({ result: "In autumn.", looked: [{ tool: "search_web", what: "pier", ok: true }] });
    // The rule for pages needs to know what the persona did before.
    expect(use.mock.calls[0]![2].steps).toEqual([before]);
    expect(asked[1]!.messages.map((m) => m.role)).toEqual(["system", "user", "assistant", "tool"]);
    expect(asked[1]!.messages.at(-1)!.content).toBe("Rebuilt in autumn");
    expect(JSON.stringify(asked)).not.toContain("Written");
    expect(doing).toEqual(["thinks", "searches", "thinks", "answers", undefined]);
  });
  it("has to come to an answer in the end, and has no other tools", async () => {
    const use = vi.fn(web().use);
    const { asked, box } = expert([{ call: ["create_note", {}] }, { call: ["search_web", { query: "more" }] }], { web: web(use) });
    expect(await box.use("ask_expert", { question: "?" }, using())).toMatchObject({ ok: false });
    expect(asked[1]!.messages.at(-1)!.content).toBe(no('There is no tool "create_note".').result);
    expect(use).toHaveBeenCalledTimes(7);
    expect(asked).toHaveLength(10);
  });
  it("is offered no tools as long as nobody knows whether its model uses them", async () => {
    const { asked, box } = expert([{ text: "Yes." }], { web: web(), looked: null });
    expect(await box.use("ask_expert", { question: "?" }, using())).toEqual({ result: "Yes.", ok: true, note: null, by: "sage" });
    expect(asked[0]!.tools).toBeUndefined();
    expect(asked[0]!.think).toBeUndefined();
  });
});
