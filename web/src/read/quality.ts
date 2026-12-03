// Measures the prepared photo in the browser and gives advice on it (core/src/photo.ts).

import { photoProblems, photoStats } from '../../../core/src/photo.ts';
import type { PreparedImage } from './image.ts';

const SIDE = 1000;

export async function checkPhoto(image: PreparedImage): Promise<string[]> {
  const bitmap = await createImageBitmap(image.blob);
  const scale = Math.min(1, SIDE / Math.max(bitmap.width, bitmap.height));
  const w = Math.round(bitmap.width * scale);
  const h = Math.round(bitmap.height * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  const { data } = ctx.getImageData(0, 0, w, h);
  const grey = new Uint8Array(w * h);
  for (let i = 0; i < grey.length; i++) grey[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
  return photoProblems(photoStats(grey, w, h, Math.min(image.width, image.height)));
}
