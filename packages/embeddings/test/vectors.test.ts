// SPDX-License-Identifier: AGPL-3.0-or-later
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { packVectors, similarities } from "../src/vectors.ts";

const f32 = (...v: number[]) => Float32Array.from(v);

describe("packed vectors", () => {
  it("take one byte per dimension", () => {
    expect(packVectors([new Float32Array(768), new Float32Array(768)]).length).toBe(1536);
    expect(packVectors([]).length).toBe(0);
  });

  it("keep the direction: the cosine of like, unlike and opposite vectors", () => {
    const packed = packVectors([f32(3, 4), f32(30, 40), f32(-4, 3), f32(-3, -4), f32(0, 0)]);
    const scores = similarities(f32(0.6, 0.8), packed);
    [1, 1, 0, -1, 0].forEach((want, i) => expect(scores[i]).toBeCloseTo(want, 2));
  });

  it("are read wherever they lie in a larger buffer, as a decrypted record's are", () => {
    const packed = packVectors([f32(1, 0), f32(0, 1)]);
    const larger = new Uint8Array(9);
    larger.set(packed, 3);
    expect([...similarities(f32(0, 2), larger.subarray(3, 7))]).toEqual([0, 1]);
  });

  it("refuse what can't be compared", () => {
    expect(() => packVectors([f32(1, 2), f32(1)])).toThrow(RangeError);
    expect(() => packVectors([f32(1, NaN)])).toThrow(RangeError);
    expect(() => similarities(f32(1, 2, 3), new Uint8Array(4))).toThrow(RangeError);
  });
});

/** Real vectors of the model: 144 texts in several languages, unquantised, from Chatsundere's study. */
function corpus(): Float32Array[] {
  const file = readFileSync(join(import.meta.dirname, "corpus-vectors.f32.bin"));
  const all = new Float32Array(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength));
  const [count, size] = [all[0]!, all[1]!];
  return Array.from({ length: count }, (_, i) => all.slice(2 + i * size, 2 + (i + 1) * size));
}

function cosine(a: Float32Array, b: Float32Array): number {
  let [dot, aa, bb] = [0, 0, 0];
  a.forEach((x, i) => ((dot += x * b[i]!), (aa += x * x), (bb += b[i]! ** 2)));
  return dot / Math.sqrt(aa * bb);
}

const nearest = (scores: ArrayLike<number>, but: number, k: number) =>
  Array.from(scores, (score, i) => ({ score, i }))
    .filter((s) => s.i !== but)
    .sort((a, b) => b.score - a.score)
    .slice(0, k)
    .map((s) => s.i);

describe("search in 8 bits", () => {
  const vectors = corpus();

  // The 4-bit format it replaces found 97.3 % of them.
  it("finds 99 % of the ten nearest texts that unquantised vectors find", () => {
    const packed = packVectors(vectors);
    let found = 0;
    vectors.forEach((query, i) => {
      const truth = new Set(nearest(vectors.map((v) => cosine(query, v)), i, 10));
      found += nearest(similarities(query, packed), i, 10).filter((j) => truth.has(j)).length;
    });
    const recall = found / (vectors.length * 10);
    expect(vectors.length).toBe(144);
    expect(recall).toBeGreaterThanOrEqual(0.99);
  });
});
