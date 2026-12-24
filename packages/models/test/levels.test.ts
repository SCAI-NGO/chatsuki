// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { isSends, levels, nearest } from "../src/effort.ts";
import { effortsFrom, type Renders } from "../src/levels.ts";

const same = (prompt: string | null) => Object.fromEntries(levels.map((l) => [l, prompt]));

describe("the efforts a model really has", () => {
  it("are none where nothing changes the prompt", () => {
    expect(effortsFrom({ on: "p", off: "p", nonsense: "p", named: same("p") })).toEqual([]);
  });
  it("are off and default where only thinking itself can be switched", () => {
    expect(effortsFrom({ on: "p<think>", off: "p", nonsense: "p<think>", named: same("p<think>") })).toEqual(["off", "default"]);
  });
  it("merge names that make the same prompt", () => {
    const named = { minimal: "a", low: "a", medium: "b", high: "b", xhigh: "c", max: "c" };
    expect(effortsFrom({ on: "z", off: "o", nonsense: null, named })).toEqual(["off", "default", "low", "medium", "max"]);
  });
  it("leave out an off that is another effort in disguise", () => {
    const named: Renders["named"] = { minimal: null, low: "l", medium: "m", high: "h", xhigh: "x", max: null };
    expect(effortsFrom({ on: "x", off: "l", nonsense: null, named }, { levels: ["low", "medium", "high", "xhigh"], usual: "xhigh" })).toEqual(["default", "low", "medium", "high", "xhigh"]);
  });
  it("go by the server's list where a template prints any word it is given", () => {
    const named = Object.fromEntries(levels.map((l) => [l, `Reasoning: ${l}`]));
    const renders = { on: "Reasoning: medium", off: "Reasoning: none", nonsense: "Reasoning: banana", named };
    expect(effortsFrom(renders, { levels: ["low", "high"] })).toEqual(["off", "default", "low", "high"]);
    expect(effortsFrom(renders)).toEqual(["off", "default", "low", "medium", "high"]);
  });
  it("don't count a level that does what an unknown word does", () => {
    expect(effortsFrom({ on: "t", off: "o", nonsense: "t", named: { ...same("t"), low: "l" } })).toEqual(["off", "default", "low"]);
  });
});

it("falls back to the next lower level, then to the default", () => {
  const sends = { default: {}, low: {}, high: {} };
  expect(nearest(sends, "high")).toBe("high");
  expect(nearest(sends, "medium")).toBe("low");
  expect(nearest(sends, "max")).toBe("high");
  expect(nearest(sends, "minimal")).toBe("default");
  expect(nearest(sends, "off")).toBe("default");
  expect(nearest({}, "high")).toBeUndefined();
});

it("lets nothing but fields about thinking into a request", () => {
  expect(isSends({ off: { think: false }, low: { think: "low" }, high: { reasoning_effort: "high", chat_template_kwargs: { enable_thinking: true } }, max: { reasoning: { effort: "max" } }, default: { reasoning: { enabled: true } } })).toBe(true);
  for (const bad of [{ off: { model: "other" } }, { huge: {} }, { off: { think: "lots" } }, { off: { chat_template_kwargs: { enable_thinking: true, x: 1 } } }, { off: { reasoning: { enabled: true, max_tokens: 9 } } }, []]) expect(isSends(bad)).toBe(false);
});
