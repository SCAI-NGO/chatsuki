// SPDX-License-Identifier: AGPL-3.0-or-later
// Runs in the calculator's worker only (calculator.ts).

export interface Outcome {
  output: string;
  ok: boolean;
}

/** Letters of a result that are kept. */
export const mostOutput = 4_096;

/** What a script finds: the language itself, and a few conversions that reach nothing. */
const kept = new Set([
  ...["globalThis", "undefined", "NaN", "Infinity", "eval", "isFinite", "isNaN", "parseFloat", "parseInt", "decodeURI", "decodeURIComponent", "encodeURI", "encodeURIComponent", "escape", "unescape"],
  ...["Object", "Function", "Boolean", "Symbol", "Number", "BigInt", "Math", "Date", "String", "RegExp", "Array", "Map", "Set", "WeakMap", "WeakSet", "WeakRef", "FinalizationRegistry", "JSON", "Promise", "Proxy", "Reflect", "Iterator", "Intl", "Temporal"],
  ...["ArrayBuffer", "DataView", "Int8Array", "Uint8Array", "Uint8ClampedArray", "Int16Array", "Uint16Array", "Int32Array", "Uint32Array", "Float16Array", "Float32Array", "Float64Array", "BigInt64Array", "BigUint64Array"],
  ...["Error", "AggregateError", "SuppressedError", "EvalError", "RangeError", "ReferenceError", "SyntaxError", "TypeError", "URIError", "DisposableStack", "AsyncDisposableStack"],
  ...["atob", "btoa", "structuredClone", "TextEncoder", "TextDecoder"],
]);

/**
 * Takes everything off a global object and what it inherits, except for the language itself; gives back what couldn't
 * be taken. A list of what stays, not of what goes: a browser's next interface is gone before anybody has heard of it.
 */
export function empty(global: object): string[] {
  const left: string[] = [];
  for (let at: object | null = global; at !== null && at !== Object.prototype; at = Object.getPrototypeOf(at)) {
    // What it inherits leads to its interfaces by "constructor".
    const stays = (key: string | symbol) => (at === global ? typeof key === "string" && kept.has(key) : key === Symbol.toStringTag);
    for (const key of Reflect.ownKeys(at)) {
      if (stays(key) || Reflect.deleteProperty(at, key)) continue;
      // A constant number, such as Chrome's TEMPORARY, leads nowhere.
      if (typeof Reflect.getOwnPropertyDescriptor(at, key)!.value !== "number") left.push(String(key));
    }
  }
  return left;
}

const plain = (_: string, v: unknown): unknown => {
  if (typeof v === "bigint" || typeof v === "function" || typeof v === "symbol" || (typeof v === "number" && !Number.isFinite(v))) return String(v);
  if (v instanceof Map) return Object.fromEntries(v);
  if (v instanceof Set) return [...v];
  if (v instanceof Error) return `${v.name}: ${v.message}`;
  if (ArrayBuffer.isView(v) && !(v instanceof DataView)) return Array.from(v as Uint8Array);
  return v;
};
/** A value as a model can read it. */
export function written(v: unknown): string {
  if (typeof v === "string") return v;
  if (v instanceof Error) return `${v.name}: ${v.message}`;
  if (typeof v !== "object" || v === null) return String(v);
  try {
    return JSON.stringify(v, plain) ?? String(v);
  } catch {
    // It goes round in a circle.
    return String(v);
  }
}

const AsyncFunction = (async () => {}).constructor as new (code: string) => () => Promise<unknown>;
/** The value of the last expression; a script with `await` or `return` outside a function gives what it returns. */
async function valueOf(code: string, global: Record<string, unknown>): Promise<unknown> {
  let began = false;
  global.$began = () => {
    began = true;
    delete global.$began;
  };
  try {
    return await (0, eval)(`void $began();\n${code}`);
  } catch (e) {
    // Only what couldn't be read is tried the other way: nothing runs twice.
    if (began || !(e instanceof SyntaxError) || !/\b(await|return)\b/.test(code)) throw e;
    delete global.$began;
    return await new AsyncFunction(code)();
  }
}

/** Runs a script and says what it wrote with `console` and what came out. */
export async function evaluate(code: string, global: Record<string, unknown> = globalThis as unknown as Record<string, unknown>): Promise<Outcome> {
  const lines: string[] = [];
  let size = 0;
  const say = (line: string) => {
    if (size <= mostOutput) lines.push(line.slice(0, mostOutput + 1));
    size += line.length + 1;
  };
  const log = (...said: unknown[]) => say(said.map(written).join(" "));
  global.self = global;
  global.console = { log, info: log, warn: log, error: log, debug: log, table: log };
  let ok = true;
  try {
    const value = await valueOf(code, global);
    if (value !== undefined) say(written(value));
  } catch (e) {
    ok = false;
    say(e instanceof Error ? `${e.name}: ${e.message}` : `Error: ${written(e)}`);
  }
  const all = lines.join("\n");
  return { output: all.length > mostOutput ? `${all.slice(0, mostOutput)}\n[Cut here: the output is longer than ${mostOutput} letters.]` : all || "It ran and gave no output.", ok };
}
