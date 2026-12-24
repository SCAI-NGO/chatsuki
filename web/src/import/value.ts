// SPDX-License-Identifier: AGPL-3.0-or-later
import { sha256 } from "@noble/hashes/sha2.js";

/** A row of somebody's export. Whatever is in it, it is only taken for what it is found to be. */
export type Row = Readonly<Record<string, unknown>>;

export const isRow = (v: unknown): v is Row => typeof v === "object" && v !== null && !Array.isArray(v);
export const row = (v: unknown): Row => (isRow(v) ? v : {});
export const rows = (v: unknown): Row[] => (Array.isArray(v) ? v.filter(isRow) : []);
export const text = (v: unknown): string => (typeof v === "string" ? v : "");
export const texts = (v: unknown): string[] => (Array.isArray(v) ? v.filter((s): s is string => typeof s === "string") : []);
export const number = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

/** A time as milliseconds or as ISO 8601. */
export function time(v: unknown): number | undefined {
  const at = typeof v === "string" ? Date.parse(v) : v;
  // Beyond these a Date is invalid, and showing it would throw.
  return typeof at === "number" && Math.abs(at) <= 8.64e15 ? Math.round(at) : undefined;
}

/** The same id for the same parts, every time: what was imported once is found again. */
export function idFrom(...parts: (string | number)[]): string {
  const hash = sha256(new TextEncoder().encode(JSON.stringify(parts))).slice(0, 16);
  hash[6] = (hash[6]! & 0x0f) | 0x80;
  hash[8] = (hash[8]! & 0x3f) | 0x80;
  const hex = [...hash].map((b) => b.toString(16).padStart(2, "0")).join("");
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
}

/** Minutes this device's clock was ahead of UTC then: the best guess for a message that doesn't say. */
export const offsetAt = (at: number): number => -new Date(at).getTimezoneOffset() || 0;
