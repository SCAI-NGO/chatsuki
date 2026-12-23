// SPDX-License-Identifier: AGPL-3.0-or-later
import { type Bytes, randomBytes, SealError } from "./bytes.ts";

/** 32 random bytes that open a vault when everything else is lost. */
export type RecoveryKey = Bytes;

export const newRecoveryKey = (): RecoveryKey => randomBytes(32);

// Crockford's base 32: no I, L, O or U, which are misread; its check symbol counts to 37.
const alphabet = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const checkSymbols = `${alphabet}*~$=U`;
const misread: Record<string, string> = { O: "0", I: "1", L: "1" };

const checkOf = (bytes: Uint8Array) => Number(bytes.reduce((n, b) => (n * 256n + BigInt(b)) % 37n, 0n));

/** As a person writes it down: 53 symbols in groups of four, the last a check on the others. */
export function writeRecoveryKey(key: RecoveryKey): string {
  const bits = [...key].map((b) => b.toString(2).padStart(8, "0")).join("");
  const symbols = bits.match(/.{1,5}/g)!.map((five) => alphabet[parseInt(five.padEnd(5, "0"), 2)]);
  return [...symbols, checkSymbols[checkOf(key)]].join("").match(/.{1,4}/g)!.join("-");
}

/** Reads it back, in either case, with or without the dashes, and with the usual misreadings (O for 0, I and L for 1). */
export function readRecoveryKey(text: string): RecoveryKey {
  const symbols = [...text.toUpperCase().replace(/[\s-]/g, "")].map((c) => misread[c] ?? c);
  const check = symbols.pop();
  const values = symbols.map((c) => alphabet.indexOf(c));
  if (values.length !== 52 || values.includes(-1)) throw new SealError("This is not a recovery key.");
  const bits = values.map((v) => v.toString(2).padStart(5, "0")).join("");
  const key = Uint8Array.from({ length: 32 }, (_, i) => parseInt(bits.slice(i * 8, i * 8 + 8), 2));
  if (checkSymbols[checkOf(key)] !== check) throw new SealError("The recovery key has a typing error.");
  return key;
}
