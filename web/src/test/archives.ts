// SPDX-License-Identifier: AGPL-3.0-or-later
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { crc32, deflateRawSync, gzipSync } from "node:zlib";

/** One of the files in import/fixtures. */
export const fixture = (name: string): File => new File([new Uint8Array(readFileSync(join(import.meta.dirname, "../import/fixtures", name)))], name);

type Content = Readonly<Record<string, unknown>>;
const bytes = (v: unknown) => (v instanceof Uint8Array ? Buffer.from(v) : Buffer.from(typeof v === "string" ? v : JSON.stringify(v)));

/** A gzipped tar; what isn't text or bytes goes in as JSON. */
export function tarGz(files: Content): File {
  const blocks = Object.entries(files).flatMap(([name, content]) => {
    const body = bytes(content);
    const head = Buffer.alloc(512);
    head.write(name, 0);
    head.write(body.length.toString(8).padStart(11, "0"), 124);
    head.write("0", 156);
    head.write("ustar\0", 257);
    return [head, body, Buffer.alloc((512 - (body.length % 512)) % 512)];
  });
  return new File([new Uint8Array(gzipSync(Buffer.concat([...blocks, Buffer.alloc(1024)])))], "export.tar.gz");
}

/** A zip; `large` writes its numbers the way files above 4 GB have to. */
export function zip(files: Content, { large = false, store = false } = {}): File {
  const parts: Buffer[] = [];
  const list: Buffer[] = [];
  let at = 0;
  for (const [name, content] of Object.entries(files)) {
    const body = bytes(content);
    const packed = store ? body : deflateRawSync(body);
    const title = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(title.length, 26);
    const extra = Buffer.alloc(large ? 28 : 0);
    if (large) {
      extra.writeUInt16LE(1, 0);
      extra.writeUInt16LE(24, 2);
      extra.writeBigUInt64LE(BigInt(body.length), 4);
      extra.writeBigUInt64LE(BigInt(packed.length), 12);
      extra.writeBigUInt64LE(BigInt(at), 20);
    }
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(store ? 0 : 8, 10);
    entry.writeUInt32LE(crc32(body), 16);
    entry.writeUInt32LE(large ? 0xffffffff : packed.length, 20);
    entry.writeUInt32LE(large ? 0xffffffff : body.length, 24);
    entry.writeUInt16LE(title.length, 28);
    entry.writeUInt16LE(extra.length, 30);
    entry.writeUInt32LE(large ? 0xffffffff : at, 42);
    list.push(entry, title, extra);
    parts.push(local, title, packed);
    at += 30 + title.length + packed.length;
  }
  const size = Buffer.concat(list).length;
  const count = Object.keys(files).length;
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(large ? 0xffff : count, 10);
  end.writeUInt32LE(large ? 0xffffffff : size, 12);
  end.writeUInt32LE(large ? 0xffffffff : at, 16);
  const second = Buffer.alloc(large ? 76 : 0);
  if (large) {
    second.writeUInt32LE(0x06064b50, 0);
    second.writeBigUInt64LE(BigInt(count), 32);
    second.writeBigUInt64LE(BigInt(size), 40);
    second.writeBigUInt64LE(BigInt(at), 48);
    second.writeUInt32LE(0x07064b50, 56);
    second.writeBigUInt64LE(BigInt(at + size), 64);
  }
  return new File([new Uint8Array(Buffer.concat([...parts, ...list, second, end]))], "export.zip");
}
