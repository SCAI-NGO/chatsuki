// SPDX-License-Identifier: AGPL-3.0-or-later
const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** `share` of `b` in `a`, both six-digit hex colours. */
export function mix(a: string, b: string, share: number): string {
  const [from, to] = [channels(a), channels(b)];
  return `#${from.map((v, i) => Math.round(v + (to[i]! - v) * share).toString(16).padStart(2, "0")).join("")}`;
}

export function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

/** WCAG's contrast, from 1 to 21. Text needs 4.5. */
export function contrast(a: string, b: string): number {
  const [dark, light] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (light! + 0.05) / (dark! + 0.05);
}

/** The colour, moved towards black (on light grounds) or white in steps of 2 % until text in it reads on every ground. */
export function readable(colour: string, grounds: readonly string[], light: boolean): string {
  for (let share = 0; share < 1; share += 0.02) {
    const moved = mix(colour, light ? "#000000" : "#ffffff", share);
    if (grounds.every((g) => contrast(moved, g) >= 4.5)) return moved;
  }
  return light ? "#000000" : "#ffffff";
}

export type Rgb = readonly [number, number, number];
/** The colour as light on a dark ground: at 0 as it is, at 1 as strong as a neon tube of its hue. */
export function neon(hex: string, vivid: number): Rgb {
  const rgb = channels(hex);
  const [high, low] = [Math.max(...rgb), Math.min(...rgb)];
  if (high === low) return rgb as unknown as Rgb;
  // The same hue with nothing of white in it but a little, so that it still shines.
  const pure = rgb.map((v) => 40 + ((v - low) / (high - low)) * 215);
  return rgb.map((v, i) => Math.round(v + (pure[i]! - v) * vivid)) as unknown as Rgb;
}
