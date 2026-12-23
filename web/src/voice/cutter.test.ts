// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { Cutter, frameMs, frameSize, Resampler, type Sensitivity } from "./cutter";

const frame = () => new Float32Array(frameSize);
function cutter(pauseMs = 576, sensitivity: Sensitivity = "medium") {
  const heard: string[] = [];
  const shares: number[] = [];
  const made = new Cutter({ onStart: () => heard.push("start"), onEnd: ({ seconds }) => heard.push(`end ${Math.round((seconds * 1000) / frameMs)}`), onMisfire: () => heard.push("misfire"), onPause: (s) => shares.push(s) }, sensitivity, pauseMs);
  const feed = (speech: number, times: number) => {
    for (let n = 0; n < times; n++) made.feed(frame(), speech);
  };
  return { made, heard, shares, feed };
}

describe("what somebody says", () => {
  it("ends after the pause, with a little of what was before", () => {
    const { heard, shares, feed } = cutter();
    feed(0, 40);
    feed(0.9, 10);
    feed(0, 4);
    expect(heard).toEqual(["start"]);
    expect(shares.at(-1)).toBeCloseTo(4 / 6);
    feed(0, 2);
    // 8 frames from before, 10 of speech, 6 of silence.
    expect(heard).toEqual(["start", "end 24"]);
  });

  it("goes on after a shorter pause", () => {
    const { heard, shares, feed } = cutter();
    feed(0.9, 10);
    feed(0, 4);
    feed(0.9, 3);
    expect(shares.at(-1)).toBe(0);
    feed(0, 5);
    expect(heard).toEqual(["start"]);
  });

  it("isn't over while it is unclear", () => {
    const { heard, feed } = cutter();
    feed(0.9, 10);
    feed(0.55, 30);
    expect(heard).toEqual(["start"]);
  });

  it("is nothing if it was a click", () => {
    const { heard, feed } = cutter();
    feed(0.9, 2);
    feed(0, 6);
    expect(heard).toEqual(["start", "misfire"]);
  });

  it("waits as long as it is told, also in the middle", () => {
    const { made, heard, feed } = cutter();
    feed(0.9, 10);
    feed(0, 3);
    made.pauseMs = 1920;
    feed(0, 16);
    expect(heard).toEqual(["start"]);
    feed(0, 1);
    expect(heard).toHaveLength(2);
  });

  it("is told as it is said, with what was before, but not before it is clear that it is speech", () => {
    let told = 0;
    const made = new Cutter({ onStart() {}, onEnd: () => (told += 1000), onMisfire: () => (told = -1), onSound: () => told++ }, "medium", 576);
    const feed = (speech: number, times: number) => {
      for (let n = 0; n < times; n++) made.feed(frame(), speech);
    };
    feed(0, 40);
    feed(0.9, 4);
    expect(told).toBe(0);
    feed(0.9, 1);
    expect(told).toBe(8 + 5);
    feed(0, 6);
    expect(told).toBe(1000 + 8 + 5 + 6);
    feed(0.9, 2);
    feed(0, 6);
    expect(told).toBe(-1);
  });

  it("comes at once when the microphone is closed, or not at all", () => {
    const { made, heard, feed } = cutter();
    feed(0.9, 10);
    made.end();
    expect(heard).toEqual(["start", "end 10"]);
    feed(0.9, 10);
    made.drop();
    made.end();
    expect(heard).toEqual(["start", "end 10", "start"]);
  });
});

describe("other rates", () => {
  const frames = (from: number, seconds: number) => {
    const found: Float32Array[] = [];
    const down = new Resampler(from);
    const all = Float32Array.from({ length: from * seconds }, (_, n) => Math.sin((2 * Math.PI * 200 * n) / from));
    for (let at = 0; at < all.length; at += 2048) down.feed(all.subarray(at, at + 2048), (f) => found.push(f));
    return { found, samples: found.length * frameSize + down.rest().length };
  };

  it("come down to 16 kHz without changing the sound", () => {
    for (const from of [16_000, 44_100, 48_000]) {
      const { found, samples } = frames(from, 1);
      expect(Math.abs(samples - 16_000)).toBeLessThanOrEqual(1);
      // 200 Hz crosses zero upwards 200 times a second.
      const first = found[0]!;
      const ups = first.filter((s, n) => n > 0 && s >= 0 && first[n - 1]! < 0).length;
      expect(Math.abs(ups - (200 * frameSize) / 16_000)).toBeLessThanOrEqual(1);
      expect(Math.max(...first)).toBeGreaterThan(0.95);
    }
  });
});
