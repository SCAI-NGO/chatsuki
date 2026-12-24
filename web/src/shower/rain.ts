// SPDX-License-Identifier: AGPL-3.0-or-later
import { create } from "zustand";
import { lookNow } from "../theme/look";

export interface Drop {
  emoji: string;
  /** For the style sheet, which lets it fall. */
  style: Record<`--${string}`, string>;
}
/** What is falling now, by the shower's number. */
export const useRain = create<{ showers: ReadonlyMap<number, readonly Drop[]> }>(() => ({ showers: new Map() }));

const drops = 40;
const calmDrops = 4;
const begins = 2800;
const [fastest, slowest] = [2850, 3750];
/** A model that asks for it again and again doesn't fill the screen. */
const mostAtOnce = 2;

const between = (from: number, to: number) => from + Math.random() * (to - from);

const drop = (emoji: string, calm: boolean, n: number): Drop => ({
  emoji,
  style: {
    // Side by side where they stand still, anywhere where they fall.
    "--x": `${(calm ? (n + between(0.2, 0.7)) * (100 / calmDrops) : between(0, 95)).toFixed(1)}%`,
    "--y": `${between(20, 65).toFixed(1)}%`,
    "--size": `${between(22, 38).toFixed(0)}px`,
    "--drift": `${between(-60, 60).toFixed(0)}px`,
    "--turn": `${between(-220, 220).toFixed(0)}deg`,
    "--time": `${between(fastest, slowest).toFixed(0)}ms`,
    "--after": `${between(0, calm ? 600 : begins).toFixed(0)}ms`,
  },
});

let last = 0;

/** Lets these emojis fall, once, unless it is turned off on this device or nobody would see it. */
export function rain(emojis: readonly string[]): void {
  const { showers } = useRain.getState();
  if (emojis.length === 0 || !lookNow().shower || document.hidden || showers.size >= mostAtOnce) return;
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const number = ++last;
  const falling = Array.from({ length: calm ? calmDrops : drops }, (_, n) => drop(emojis[n % emojis.length]!, calm, n));
  useRain.setState({ showers: new Map(showers).set(number, falling) });
  setTimeout(() => {
    const left = new Map(useRain.getState().showers);
    left.delete(number);
    useRain.setState({ showers: left });
  }, begins + slowest + 100);
}
