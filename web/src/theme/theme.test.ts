// SPDX-License-Identifier: AGPL-3.0-or-later
import { beforeEach, describe, expect, it, vi } from "vitest";
import { contrast, luminance, mix, readable } from "./colour";
import { schemeFor, schemes } from "./schemes";
import { spotNames, spotOn } from "./spots";

describe("colours", () => {
  it("mix, and are compared as WCAG says", () => {
    expect(mix("#000000", "#ffffff", 0.5)).toBe("#808080");
    expect(contrast("#000000", "#ffffff")).toBeCloseTo(21);
    expect(contrast("#777777", "#ffffff")).toBeLessThan(4.5);
    expect(contrast("#767676", "#ffffff")).toBeGreaterThanOrEqual(4.5);
  });

  it("move until they read, and stay where they do", () => {
    expect(readable("#19161d", ["#ffffff"], true)).toBe("#19161d");
    expect(contrast(readable("#ffcc00", ["#ffffff"], true), "#ffffff")).toBeGreaterThanOrEqual(4.5);
    expect(contrast(readable("#202080", ["#000000", "#222222"], false), "#222222")).toBeGreaterThanOrEqual(4.5);
  });
});

describe("schemes", () => {
  it("begin with Chatsuki, the default for the day and for the night", () => {
    expect(schemeFor(undefined, true)).toMatchObject({ id: "chatsuki", name: "Chatsuki" });
    expect(schemeFor("dracula", true).id).toBe("chatsuki");
    expect(schemeFor("no such", false)).toMatchObject({ id: "chatsuki-night", name: "Chatsuki" });
  });

  it("have ids of their own", () => {
    expect(new Set(schemes.map((s) => s.id)).size).toBe(schemes.length);
    expect(schemes.length).toBe(29);
  });

  describe.each(schemes.map((s) => [s.id, s] as const))("%s", (_, s) => {
    const { bg, side, raise, soft, tint, ink, ink2, ink3, spot, danger } = s.colours;

    it("is complete, and light exactly when its ground is", () => {
      for (const colour of Object.values(s.colours)) expect(colour).toMatch(/^#[0-9a-f]{6}$/);
      expect(luminance(bg) > 0.4).toBe(s.light);
    });

    it("has text that reads on every ground", () => {
      const failing = Object.entries({ ink, ink2, ink3, spot, danger }).flatMap(([name, text]) =>
        Object.entries({ bg, side, raise, soft }).filter(([, ground]) => contrast(text, ground) < 4.5).map(([ground]) => `${name} on ${ground}`),
      );
      expect(failing).toEqual([]);
      expect(contrast(ink2, tint)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(spot, tint)).toBeGreaterThanOrEqual(4.5);
    });

    it.each(spotNames)("has a readable %s for personas", (name) => {
      const own = spotOn(name, s);
      for (const ground of [bg, side, raise, soft, own.tint]) expect(contrast(own.spot, ground)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(ink2, own.tint)).toBeGreaterThanOrEqual(4.5);
    });
  });
});

describe("the look", () => {
  let dark: boolean;
  let changed: (() => void) | undefined;
  const root = document.documentElement;

  beforeEach(() => {
    localStorage.clear();
    vi.resetModules();
    dark = false;
    vi.stubGlobal("matchMedia", () => ({ get matches() { return dark; }, addEventListener: (_: string, l: () => void) => (changed = l) }));
  });
  const started = async () => {
    const look = await import("./look");
    look.startLook();
    return look;
  };

  it("follows the system from the first moment on", async () => {
    await started();
    expect(root.style.getPropertyValue("--bg")).toBe("#ffffff");
    dark = true;
    changed!();
    expect(root.style.getPropertyValue("--bg")).toBe("#16141a");
    expect(root.style.colorScheme).toBe("dark");
  });

  it("keeps a scheme for the day and one for the night", async () => {
    const { setLook } = await started();
    setLook({ day: "washi", night: "nord" });
    expect(root.style.getPropertyValue("--bg")).toBe("#faf6ee");
    setLook({ mode: "dark" });
    expect(root.style.getPropertyValue("--bg")).toBe("#2e3440");
    vi.resetModules();
    await started();
    expect(root.style.getPropertyValue("--bg")).toBe("#2e3440");
  });

  it("scales the text", async () => {
    const { setLook } = await started();
    setLook({ textSize: "large", reading: "serif" });
    expect(root.style.fontSize).toBe("112.5%");
    expect(root.dataset.reading).toBe("serif");
  });

  it("takes nothing broken from storage", async () => {
    for (const kept of ["{", "null", "7", JSON.stringify({ mode: "blue", day: "nord", night: 3, textSize: [] })]) {
      localStorage.setItem("chatsuki.look", kept);
      vi.resetModules();
      await started();
      expect(root.style.getPropertyValue("--bg")).toBe("#ffffff");
      expect(root.style.fontSize).toBe("100%");
    }
  });
});
