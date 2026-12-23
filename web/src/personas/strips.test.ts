// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { strips } from "./strips";

describe("the gallery's strips", () => {
  it("lays out everybody, two or three to a strip", () => {
    expect(strips(7, 3).map((s) => s.length)).toEqual([3, 3, 1]);
    expect(strips(4, 2).map((s) => s.length)).toEqual([2, 2]);
    expect(strips(0, 3)).toEqual([]);
  });

  it("fills each strip from edge to edge, neighbours overlapping only where the cut slants", () => {
    for (const per of [2, 3] as const)
      for (let count = 1; count < 13; count++)
        for (const strip of strips(count, per)) {
          expect(strip[0]!.left).toBe(0);
          const last = strip.at(-1)!;
          expect(last.left + last.width).toBeCloseTo(100);
          strip.slice(1).forEach((panel, k) => {
            const overlap = strip[k]!.left + strip[k]!.width - panel.left;
            expect(overlap).toBeGreaterThan(0);
            expect(overlap).toBeLessThan(10);
          });
        }
  });
});
