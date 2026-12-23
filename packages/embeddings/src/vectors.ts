// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Vectors in 8 bits: each is scaled so that its largest value becomes 127, and rounded. Only the direction of a vector
 * says anything about its text, so the scale isn't kept: it cancels out in the cosine, and comparing is whole-number
 * arithmetic with nothing to unpack.
 */
export const vectorFormat = "int8-v1";

/** `vectors` one after the other, one byte per dimension. */
export function packVectors(vectors: readonly Float32Array[]): Uint8Array<ArrayBuffer> {
  const size = vectors[0]?.length ?? 0;
  const packed = new Int8Array(vectors.length * size);
  vectors.forEach((vector, i) => {
    if (vector.length !== size) throw new RangeError(`A vector has ${vector.length} dimensions, the first has ${size}.`);
    let largest = 0;
    for (const x of vector) largest = Math.max(largest, Math.abs(x));
    if (!Number.isFinite(largest)) throw new RangeError("A vector holds a value that is no number.");
    if (largest > 0) for (let d = 0; d < size; d++) packed[i * size + d] = Math.round((vector[d]! / largest) * 127);
  });
  return new Uint8Array(packed.buffer);
}

const lengthOf = (v: ArrayLike<number>) => {
  let sum = 0;
  for (let i = 0; i < v.length; i++) sum += v[i]! * v[i]!;
  return Math.sqrt(sum);
};

/** How near each packed vector is to `query`, as the cosine: 1 for the same direction. The query stays unrounded. */
export function similarities(query: Float32Array, packed: Uint8Array): Float64Array {
  const size = query.length;
  if (size === 0 || packed.length % size !== 0) throw new RangeError(`${packed.length} bytes are no vectors of ${size} dimensions.`);
  const values = new Int8Array(packed.buffer, packed.byteOffset, packed.byteLength);
  const queryLength = lengthOf(query);
  const scores = new Float64Array(packed.length / size);
  for (let i = 0; i < scores.length; i++) {
    let dot = 0;
    let squares = 0;
    for (let d = 0, at = i * size; d < size; d++, at++) {
      const x = values[at]!;
      dot += query[d]! * x;
      squares += x * x;
    }
    const lengths = queryLength * Math.sqrt(squares);
    scores[i] = lengths === 0 ? 0 : dot / lengths;
  }
  return scores;
}
