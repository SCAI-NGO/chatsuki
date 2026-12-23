// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Portrait } from "./persona";

export class PictureTooLarge extends Error {}
const largestFile = 20 * 1024 * 1024;
const longestSide = 1024;

/**
 * A chosen file as a portrait: drawn anew at the size it is shown, so that neither its camera data nor the place it was
 * taken comes along.
 */
export async function readPicture(file: File): Promise<Omit<Portrait, "id">> {
  if (file.size > largestFile) throw new PictureTooLarge();
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, longestSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const as = (type: string) => new Promise<Blob | null>((done) => canvas.toBlob(done, type, 0.9));
  // A browser that can't write WebP gives a PNG instead, several times the size.
  let blob = await as("image/webp");
  if (blob?.type !== "image/webp") blob = await as("image/jpeg");
  if (!blob) throw new Error("The browser can't write the picture.");
  return { type: blob.type, bytes: new Uint8Array(await blob.arrayBuffer()) };
}
