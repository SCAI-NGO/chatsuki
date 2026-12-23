// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, it } from "vitest";
import { bandCount, bandsOf, loudnessOf, Meter } from "./levels";
import { tuning } from "./tuning";

const meter = tuning.meter;

it("measures loudness between silence and the loudest", () => {
  expect(loudnessOf(new Float32Array(512), meter)).toBe(0);
  expect(loudnessOf(new Float32Array(512).fill(1), meter)).toBe(1);
  const half = loudnessOf(new Float32Array(512).fill(10 ** ((meter.floor + meter.top) / 2 / 20)), meter);
  expect(half).toBeCloseTo(0.5);
});

it("puts a tone into its band, also where bins are wider than bands", () => {
  for (const bins of [128, 1024]) {
    const decibels = new Float32Array(bins).fill(-Infinity);
    decibels[Math.round(1_000 / (24_000 / bins))] = -30;
    const bands = new Float32Array(bandCount);
    bandsOf(decibels, 48_000, bands);
    expect(bands.every(Number.isFinite)).toBe(true);
    const loudest = bands.indexOf(Math.max(...bands));
    expect(90 * 100 ** (loudest / bandCount)).toBeGreaterThan(700);
    expect(90 * 100 ** (loudest / bandCount)).toBeLessThan(1_400);
  }
});

it("rises fast, falls slowly, and remembers the peak", () => {
  const m = new Meter(() => meter);
  for (let i = 0; i < 12; i++) m.follow(1, null, 1 / 60);
  expect(m.level).toBeGreaterThan(0.95);
  for (let i = 0; i < 12; i++) m.follow(0, null, 1 / 60);
  expect(m.level).toBeGreaterThan(0.4);
  expect(m.peak).toBeGreaterThan(0.95);
  for (let i = 0; i < 300; i++) m.follow(0, null, 1 / 60);
  expect(m.peak).toBeLessThan(0.01);
});
