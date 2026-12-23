// SPDX-License-Identifier: AGPL-3.0-or-later

const table = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
const crc = (bytes: Uint8Array) => ~bytes.reduce((c, b) => table[(c ^ b) & 255]! ^ (c >>> 8), 0xffffffff);
const number = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];

function chunk(name: string, data: Uint8Array): number[] {
  const body = Uint8Array.from([...new TextEncoder().encode(name), ...data]);
  return [...number(data.length), ...body, ...number(crc(body))];
}

/** A PNG of one colour, in Base64; made here, as there may be no canvas. */
export async function plainPicture([r, g, b]: readonly [number, number, number], size = 320): Promise<string> {
  const row = [0, ...Array.from({ length: size }, () => [r, g, b]).flat()];
  const raw = Uint8Array.from(Array.from({ length: size }, () => row).flat());
  const packed = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream("deflate"))).arrayBuffer());
  const png = [137, 80, 78, 71, 13, 10, 26, 10, ...chunk("IHDR", Uint8Array.from([...number(size), ...number(size), 8, 2, 0, 0, 0])), ...chunk("IDAT", packed), ...chunk("IEND", new Uint8Array())];
  return btoa(png.map((n) => String.fromCharCode(n)).join(""));
}
