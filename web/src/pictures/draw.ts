// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Drawn } from "./picture";

export class PictureTooLarge extends Error {}

const written = (canvas: HTMLCanvasElement, type: string, quality: number) => new Promise<Blob | null>((done) => canvas.toBlob(done, type, quality));

function onCanvas(bitmap: ImageBitmap, longestSide: number, ground?: string): HTMLCanvasElement {
  const scale = Math.min(1, longestSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext("2d")!;
  if (ground) {
    context.fillStyle = ground;
    context.fillRect(0, 0, canvas.width, canvas.height);
  }
  context.imageSmoothingQuality = "high";
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/**
 * A chosen file as a portrait: drawn anew at the size it is shown, so that neither its camera data nor the place it was
 * taken comes along.
 */
export async function drawPortrait(file: File): Promise<Drawn> {
  if (file.size > 20 * 1024 * 1024) throw new PictureTooLarge();
  const bitmap = await createImageBitmap(file);
  const canvas = onCanvas(bitmap, 1024);
  bitmap.close();
  // A browser that can't write WebP gives a PNG instead, several times the size.
  let blob = await written(canvas, "image/webp", 0.9);
  if (blob?.type !== "image/webp") blob = await written(canvas, "image/jpeg", 0.9);
  if (!blob) throw new Error("The browser can't write the picture.");
  return { type: blob.type, bytes: new Uint8Array(await blob.arrayBuffer()) };
}

/** What a picture may take, so that it fits into one record that can be synced. */
export const mostPictureBytes = 700_000;
const largestFile = 50 * 1024 * 1024;

/** A picture for a chat, likewise drawn anew: as large as models look at, as JPEG, which all of them read (ADR 0032). */
export async function drawPicture(file: Blob): Promise<Drawn & { width: number; height: number }> {
  if (file.size > largestFile) throw new PictureTooLarge();
  const bitmap = await createImageBitmap(file);
  try {
    for (const side of [1568, 1280, 1024, 768]) {
      // JPEG knows no transparency, and what is drawn on nothing is nearly always meant for white.
      const canvas = onCanvas(bitmap, side, "#fff");
      for (const quality of [0.86, 0.76, 0.64]) {
        const blob = await written(canvas, "image/jpeg", quality);
        if (blob && blob.size <= mostPictureBytes) return { type: blob.type, bytes: new Uint8Array(await blob.arrayBuffer()), width: canvas.width, height: canvas.height };
      }
    }
  } finally {
    bitmap.close();
  }
  throw new Error("The browser can't write the picture.");
}
