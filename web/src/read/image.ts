// Gets a photo or screenshot ready to be read: turned upright, shrunk to a size a vision
// model reads well (and cheaply), flattened onto white and saved as a JPEG. Everything
// happens in the browser.

import type { Turn } from '../../../core/src/read-flow.ts';

export interface PreparedImage {
  blob: Blob;
  url: string;
  width: number;
  height: number;
}

export class ImageError extends Error {}

const MAX_SIDE = 1600;
// A screenshot smaller than that is read better enlarged: the model then looks at each wire more closely.
const READ_SIDE = 2000;
const MAX_ENLARGED = 2.5;
const MIN_SIDE = 240;
const MAX_BYTES = 30 * 1024 * 1024;

async function turned(image: PreparedImage, turn: Turn): Promise<HTMLCanvasElement> {
  const bitmap = await createImageBitmap(image.blob);
  const canvas = document.createElement('canvas');
  const quarter = turn !== 180;
  canvas.width = quarter ? bitmap.height : bitmap.width;
  canvas.height = quarter ? bitmap.width : bitmap.height;
  const ctx = canvas.getContext('2d')!;
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((turn * Math.PI) / 180);
  ctx.drawImage(bitmap, -bitmap.width / 2, -bitmap.height / 2);
  bitmap.close();
  return canvas;
}

// A quarter turn clockwise, for a photo taken sideways.
export async function rotateImage(image: PreparedImage): Promise<Blob> {
  const canvas = await turned(image, 90);
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new ImageError("That image couldn't be turned."))), 'image/png'));
}

// The photo turned clockwise this far, for a page that lies turned in it.
export async function turnImage(image: PreparedImage, turn: Turn): Promise<PreparedImage> {
  const canvas = await turned(image, turn);
  const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new ImageError("That image couldn't be turned."))), 'image/jpeg', 0.88));
  return { blob, url: URL.createObjectURL(blob), width: canvas.width, height: canvas.height };
}

// The picture as the site's own reader gets it.
export async function forReading(image: PreparedImage): Promise<Blob> {
  const side = Math.max(image.width, image.height);
  if (side >= MAX_SIDE) return image.blob;
  const scale = Math.min(MAX_ENLARGED, READ_SIDE / side);
  const bitmap = await createImageBitmap(image.blob);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b ?? image.blob), 'image/jpeg', 0.9));
}

export async function prepareImage(file: Blob): Promise<PreparedImage> {
  if (!file.type.startsWith('image/')) throw new ImageError('That file is not an image. Use a photo or a screenshot (JPG, PNG or WebP), or an LTspice (.asc), KiCad (.kicad_sch) or SPICE netlist (.cir, .net, .sp) file.');
  if (file.size > MAX_BYTES) throw new ImageError('That image is over 30 MB. Try a smaller photo or a screenshot.');

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new ImageError(
      /hei[cf]/i.test(file.type)
        ? "HEIC photos can't be opened in this browser. Take a screenshot of the photo, or set the camera to JPG (Most Compatible)."
        : "That image couldn't be opened. Try a JPG or PNG.",
    );
  }

  const { width, height } = bitmap;
  if (Math.min(width, height) < MIN_SIDE) {
    bitmap.close();
    throw new ImageError('That image is too small to read. Use a photo or a screenshot of at least a few hundred pixels.');
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(width, height));
  const w = Math.round(width * scale);
  const h = Math.round(height * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();

  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new ImageError("That image couldn't be prepared. Try another one."))), 'image/jpeg', 0.88),
  );
  return { blob, url: URL.createObjectURL(blob), width: w, height: h };
}
