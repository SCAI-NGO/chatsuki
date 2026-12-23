// SPDX-License-Identifier: AGPL-3.0-or-later
import { type Bytes, fromBase64Url, SealError, toBase64Url, utf8 } from "./bytes.ts";

const reserved = "$bytes";
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

/**
 * A row as JSON that keeps binary fields: `Uint8Array` becomes `{"$bytes": "…"}`. Plain JSON would turn one into an
 * object with a key per byte, and a Blob into `{}`, without a word; those that can't be written are refused.
 */
export function encodeRow(row: unknown): Bytes {
  return utf8(
    JSON.stringify(row, (_, value: unknown) => {
      if (value instanceof Uint8Array) return { [reserved]: toBase64Url(value) };
      if (value instanceof ArrayBuffer || value instanceof Blob) throw new SealError("A row holds Uint8Array for bytes, not ArrayBuffer or Blob.");
      if (isObject(value) && reserved in value) throw new SealError(`The key "${reserved}" is reserved.`);
      return value;
    }),
  );
}

export function decodeRow(bytes: Uint8Array): unknown {
  return JSON.parse(new TextDecoder().decode(bytes), (_, value: unknown) => {
    if (!isObject(value) || Object.keys(value).length !== 1) return value;
    const encoded = value[reserved];
    return typeof encoded === "string" ? fromBase64Url(encoded) : value;
  });
}

/** A row as plain JSON values, for who writes JSON themselves; bytes as in `encodeRow`. */
export const encodeJson = (row: unknown): unknown => JSON.parse(new TextDecoder().decode(encodeRow(row)));
export const decodeJson = (value: unknown): unknown => decodeRow(utf8(JSON.stringify(value)));
