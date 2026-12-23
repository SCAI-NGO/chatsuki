// SPDX-License-Identifier: AGPL-3.0-or-later
/** A slanted panel, in percent of its strip; `clip` and the caption's sides in percent of the panel. */
export interface Panel {
  left: number;
  width: number;
  clip: string;
  caption: { left: string; right: string };
}

/** Where the cuts run, at the strip's top and bottom, by turns so that no two strips below each other match. */
const cuts = {
  2: [[[56, 48]], [[44, 52]], [[54, 50]]],
  3: [
    [[36, 33], [69, 64]],
    [[33, 37], [63, 68]],
  ],
} as const;

/** Lays `count` pictures out like a manga page: strips of two or three, cut at a slant. The last picture fills its strip. */
export function strips(count: number, per: 2 | 3): Panel[][] {
  const gap = per === 2 ? 0.9 : 0.45;
  return Array.from({ length: Math.ceil(count / per) }, (_, n) => {
    const inStrip = Math.min(per, count - n * per);
    const inner = cuts[per][n % cuts[per].length]!.slice(0, inStrip - 1);
    const edges: (readonly [number, number])[] = [[0, 0], ...inner, [100, 100]];
    return edges.slice(1).map(([topRight, bottomRight], k) => {
      const [topLeft, bottomLeft] = edges[k]!;
      const first = k === 0;
      const last = k === inStrip - 1;
      const left = Math.min(topLeft, bottomLeft);
      const width = Math.max(topRight, bottomRight) - left;
      const x = (at: number) => `${(((at - left) / width) * 100).toFixed(2)}%`;
      const [l, r] = [first ? 0 : gap, last ? 0 : gap];
      return {
        left,
        width,
        clip: `polygon(${x(topLeft + l)} 0,${x(topRight - r)} 0,${x(bottomRight - r)} 100%,${x(bottomLeft + l)} 100%)`,
        caption: { left: x(Math.max(topLeft, bottomLeft) + (first ? 2 : 2.5)), right: `${(100 - ((Math.min(topRight, bottomRight) - (last ? 2 : 2.5) - left) / width) * 100).toFixed(2)}%` },
      };
    });
  });
}
