// SPDX-License-Identifier: AGPL-3.0-or-later
// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { empty, evaluate, mostOutput } from "./evaluate";

const run = async (code: string) => {
  const real = globalThis.console;
  try {
    return await evaluate(code);
  } finally {
    globalThis.console = real;
  }
};
const out = async (code: string) => (await run(code)).output;

describe("a script", () => {
  it("gives the value of its last expression", async () => {
    expect(await run("const word = 'strawberry'; [...word].filter((c) => c === 'r').length")).toEqual({ output: "3", ok: true });
    expect(await out("17 * 23")).toBe("391");
    expect(await out("Promise.resolve(4)")).toBe("4");
  });
  it("gives what it writes, and then its value", async () => {
    expect(await out("console.log('a', { b: 1 }); console.error(2n); 'end'")).toBe('a {"b":1}\n2\nend');
    expect(await out("let quiet = 1;")).toBe("It ran and gave no output.");
  });
  it("may use return and await", async () => {
    expect(await out("const n = await Promise.resolve(2); return n * 2")).toBe("4");
    expect(await out("return 5")).toBe("5");
  });
  it("runs once, even where it ends with a syntax error of its own", async () => {
    expect(await out("console.log('once'); JSON.parse('{') // return")).toMatch(/^once\nSyntaxError: [^\n]*$/);
  });
  it("says what went wrong", async () => {
    expect(await run("console.log(1); nothing.here")).toEqual({ output: "1\nReferenceError: nothing is not defined", ok: false });
    expect(await run("1 +")).toMatchObject({ ok: false, output: expect.stringContaining("SyntaxError") });
    expect(await run("throw 'no'")).toEqual({ output: "Error: no", ok: false });
  });
  it("shows what JSON would hide", async () => {
    expect(await out("[NaN, 1n, new Set([1]), new Map([['a', 2]]), new Uint8Array(2)]")).toBe('["NaN","1",[1],{"a":2},[0,0]]');
    expect(await out("const a = {}; a.a = a; a")).toBe("[object Object]");
  });
  it("can't fill the chat", async () => {
    const said = await out("for (let i = 0; i < 1e5; i++) console.log('line ' + i)");
    expect(said.length).toBeLessThan(mostOutput + 100);
    expect(said).toContain("[Cut here");
  });
});

describe("what a script finds", () => {
  it("is the language alone: a browser's things go, also the inherited and the unknown ones", () => {
    const get = vi.fn();
    class Scope {
      fetch() {}
      get indexedDB() {
        return get();
      }
    }
    const global = Object.assign(new Scope(), { Math, Array, caches: {}, somethingNew: 1, [Symbol("hidden")]: 1 });
    Object.defineProperty(global, "importScripts", { value: () => {}, configurable: true });
    expect(empty(global)).toEqual([]);
    expect(Reflect.ownKeys(global)).toEqual(["Math", "Array"]);
    expect(["fetch", "indexedDB", "somethingNew"].some((k) => k in global)).toBe(false);
    expect(global.constructor).toBe(Object);
    expect(get).not.toHaveBeenCalled();
  });
  it("is said not to be clean where a thing can't be taken", () => {
    const global = {};
    Object.defineProperty(global, "indexedDB", { value: {} });
    Object.defineProperty(global, "TEMPORARY", { value: 0 });
    Object.defineProperty(global, "door", { get: () => 0 });
    expect(empty(global)).toEqual(["indexedDB", "door"]);
  });
});
