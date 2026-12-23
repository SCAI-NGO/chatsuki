// SPDX-License-Identifier: AGPL-3.0-or-later
/** Bytes with a buffer of their own, as WebCrypto takes them. */
export type Bytes = Uint8Array<ArrayBuffer>;

/** What was sealed can't be opened: another key, another place, or changed bytes. */
export class SealError extends Error {
  override name = "SealError";
}

export const utf8 = (text: string): Bytes => new TextEncoder().encode(text);

export function randomBytes(length: number): Bytes {
  return crypto.getRandomValues(new Uint8Array(length));
}

/**
 * Fields as bytes that no other list of fields can give: each is preceded by its length. Joined without them, the
 * collection "ab" with the id "c" and "a" with "bc" would be the same bytes, and a record could pass for another.
 */
export function framed(...fields: (string | number)[]): Bytes {
  const parts = fields.map((f) => utf8(String(f)));
  const out = new Uint8Array(parts.reduce((n, p) => n + 4 + p.length, 0));
  const view = new DataView(out.buffer);
  let at = 0;
  for (const part of parts) {
    view.setUint32(at, part.length, true);
    out.set(part, at + 4);
    at += 4 + part.length;
  }
  return out;
}

/** base64url (RFC 4648 §5) without padding. */
export function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

export function fromBase64Url(text: string): Bytes {
  const binary = atob(text.replaceAll("-", "+").replaceAll("_", "/"));
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}
