// SPDX-License-Identifier: AGPL-3.0-or-later
import { type Bytes, SealError } from "./bytes.ts";

const smallest = 1024;
const doublingEnds = 1024 * 1024;
const stepAbove = 256 * 1024;

function bucket(length: number): number {
  if (length > doublingEnds) return Math.ceil(length / stepAbove) * stepAbove;
  let size = smallest;
  while (size < length) size *= 2;
  return size;
}

/**
 * The content with its length before it, filled with zeroes to one of a few sizes: 1 KiB doubling up to 1 MiB, then
 * steps of 256 KiB. The size of a sealed record otherwise tells how long the text in it is.
 */
export function pad(content: Uint8Array): Bytes {
  const out = new Uint8Array(bucket(4 + content.length));
  new DataView(out.buffer).setUint32(0, content.length, true);
  out.set(content, 4);
  return out;
}

export function unpad(padded: Bytes): Bytes {
  const length = padded.length < 4 ? Infinity : new DataView(padded.buffer, padded.byteOffset).getUint32(0, true);
  if (4 + length > padded.length) throw new SealError("The padded content is damaged.");
  return padded.slice(4, 4 + length);
}
