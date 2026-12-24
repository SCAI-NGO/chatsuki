// SPDX-License-Identifier: AGPL-3.0-or-later

/** The file isn't what it should be: cut off, damaged, or something else. */
export class UnreadableFile extends Error {}

export type Bytes = Uint8Array<ArrayBuffer>;
export type Files = Map<string, Bytes>;

const inflate = (from: Blob, format: CompressionFormat | "deflate-raw") => from.stream().pipeThrough(new DecompressionStream(format as CompressionFormat));

/** Takes a stream apart into pieces of a wanted length, without keeping what has been passed. */
function reader(stream: ReadableStream<Uint8Array>) {
  const from = stream.getReader();
  let rest: Uint8Array = new Uint8Array();
  const more = async () => {
    const { done, value } = await from.read();
    if (!done) rest = value;
    return !done;
  };
  return {
    /** The next `length` bytes; null: the stream has ended before them. */
    async take(length: number): Promise<Bytes | null> {
      const parts: Uint8Array[] = [];
      let got = 0;
      while (got < length) {
        if (rest.length === 0 && !(await more())) return null;
        const part = rest.subarray(0, length - got);
        rest = rest.subarray(part.length);
        parts.push(part);
        got += part.length;
      }
      // Only now: a damaged length must not claim memory for bytes that aren't there.
      const whole = new Uint8Array(length);
      let at = 0;
      for (const p of parts) {
        whole.set(p, at);
        at += p.length;
      }
      return whole;
    },
    async skip(length: number): Promise<boolean> {
      for (let left = length; left > 0; ) {
        if (rest.length === 0 && !(await more())) return false;
        const n = Math.min(left, rest.length);
        rest = rest.subarray(n);
        left -= n;
      }
      return true;
    },
    stop: () => from.cancel().catch(() => {}),
  };
}

const latin = new TextDecoder("latin1");
const utf8 = new TextDecoder();
const field = (block: Uint8Array, at: number, length: number, as = latin) => as.decode(block.subarray(at, at + length)).replace(/\0.*$/s, "");

/**
 * The wanted files of a gzipped tar. The others (films may be gigabytes) go past without being kept. Those that are only
 * looked at later, one by one, become Blobs, which a browser needn't hold in memory.
 */
export async function readTarGz(file: Blob, wanted: (name: string) => boolean, later: (name: string) => boolean = () => false): Promise<{ files: Files; blobs: Map<string, Blob> }> {
  const files: Files = new Map();
  const blobs = new Map<string, Blob>();
  const from = reader(inflate(file, "gzip"));
  try {
    for (;;) {
      const header = await from.take(512);
      // Some writers leave out the two empty blocks at the end.
      if (!header || header.every((b) => b === 0)) return { files, blobs };
      if (field(header, 257, 5) !== "ustar") throw new UnreadableFile("Not a tar archive.");
      const prefix = field(header, 345, 155, utf8);
      const name = (prefix ? `${prefix}/` : "") + field(header, 0, 100, utf8);
      const size = parseInt(field(header, 124, 12).trim() || "0", 8);
      if (!Number.isSafeInteger(size) || size < 0) throw new UnreadableFile("A length in the archive is damaged.");
      const plain = header[156] === 0x30 || header[156] === 0;
      const padding = (512 - (size % 512)) % 512;
      const bytes = plain && wanted(name) ? await from.take(size) : (await from.skip(size)) && undefined;
      if (bytes === null || bytes === false || !(await from.skip(padding))) throw new UnreadableFile("The archive is cut off.");
      const plainName = name.replace(/^\.\//, "");
      if (bytes && later(plainName)) blobs.set(plainName, new Blob([bytes]));
      else if (bytes) files.set(plainName, bytes);
    }
  } catch (e) {
    // What a damaged gzip throws differs between browsers.
    throw e instanceof UnreadableFile ? e : new UnreadableFile(String(e));
  } finally {
    await from.stop();
  }
}

export interface Zipped {
  name: string;
  read: () => Promise<Bytes>;
}

/** The files in a zip, each read when somebody asks for it: only the list at the end is loaded. */
export async function listZip(file: Blob): Promise<Zipped[]> {
  const found: Zipped[] = [];
  const at = async (from: number, to: number) => new DataView(await file.slice(from, to).arrayBuffer());
  // The end's record, before a comment of any length.
  const tailFrom = Math.max(0, file.size - 65_557);
  const tail = await at(tailFrom, file.size);
  let end = tail.byteLength - 22;
  while (end >= 0 && tail.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new UnreadableFile("Not a whole zip file.");
  let [count, size, from] = [tail.getUint16(end + 10, true), tail.getUint32(end + 12, true), tail.getUint32(end + 16, true)];
  if (count === 0xffff || size === 0xffffffff || from === 0xffffffff) {
    // Zip64, for files above 4 GB: the numbers stand in a second record, which a third one leads to.
    const large = (view: DataView, offset: number) => Number(view.getBigUint64(offset, true));
    const locator = await at(tailFrom + end - 20, tailFrom + end);
    if (locator.byteLength < 20 || locator.getUint32(0, true) !== 0x07064b50) throw new UnreadableFile("The zip's list is missing.");
    const start = large(locator, 8);
    const record = await at(start, start + 56);
    if (record.byteLength < 56 || record.getUint32(0, true) !== 0x06064b50) throw new UnreadableFile("The zip's list is damaged.");
    [count, size, from] = [large(record, 32), large(record, 40), large(record, 48)];
  }
  const list = await at(from, from + size);
  for (let i = 0, p = 0; i < count; i++) {
    if (p + 46 > list.byteLength || list.getUint32(p, true) !== 0x02014b50) throw new UnreadableFile("The zip's list is damaged.");
    const [flags, method] = [list.getUint16(p + 8, true), list.getUint16(p + 10, true)];
    let [packed, full, start] = [list.getUint32(p + 20, true), list.getUint32(p + 24, true), list.getUint32(p + 42, true)];
    const [nameLength, extraLength, commentLength] = [list.getUint16(p + 28, true), list.getUint16(p + 30, true), list.getUint16(p + 32, true)];
    const next = p + 46 + nameLength + extraLength + commentLength;
    if (next > list.byteLength) throw new UnreadableFile("The zip's list is damaged.");
    const name = utf8.decode(new Uint8Array(list.buffer, p + 46, nameLength));
    for (let e = p + 46 + nameLength; e + 4 <= next - commentLength; ) {
      const [kind, length] = [list.getUint16(e, true), list.getUint16(e + 2, true)];
      if (kind === 1) {
        let v = e + 4;
        const large = () => {
          if (v + 8 > e + 4 + length) throw new UnreadableFile("The zip's list is damaged.");
          v += 8;
          return Number(list.getBigUint64(v - 8, true));
        };
        if (full === 0xffffffff) full = large();
        if (packed === 0xffffffff) packed = large();
        if (start === 0xffffffff) start = large();
      }
      e += 4 + length;
    }
    p = next;
    if (!name.endsWith("/")) found.push({ name, read: () => unpacked(file, { flags, method, packed, full, start }) });
  }
  return found;
}

async function unpacked(file: Blob, { flags, method, packed, full, start }: Record<"flags" | "method" | "packed" | "full" | "start", number>): Promise<Bytes> {
  if (flags & 1 || (method !== 0 && method !== 8)) throw new UnreadableFile("The zip is encrypted or packed in an unusual way.");
  const local = new DataView(await file.slice(start, start + 30).arrayBuffer());
  if (local.byteLength < 30 || local.getUint32(0, true) !== 0x04034b50) throw new UnreadableFile("The zip is damaged.");
  const body = start + 30 + local.getUint16(26, true) + local.getUint16(28, true);
  const raw = file.slice(body, body + packed);
  let bytes: Bytes;
  try {
    bytes = new Uint8Array(await new Response(method === 0 ? raw : inflate(raw, "deflate-raw")).arrayBuffer());
  } catch (e) {
    throw new UnreadableFile(String(e));
  }
  if (bytes.length !== full) throw new UnreadableFile("A file in the zip is cut off.");
  return bytes;
}

/** Reads JSON, of which nothing is known yet. */
export function parseJson(bytes: Uint8Array): unknown {
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    throw new UnreadableFile("A file isn't JSON.");
  }
}
