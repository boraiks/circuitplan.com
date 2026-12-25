// The pictures of the boards on the bench, seen straight from above: drawn when a board is first picked, for the size
// it has there, so that what is printed on it is sharp. Until one is there, or where there is no 3D, the bench shows
// the board's outline and its pins.

import { useEffect, useState } from 'react';
import type { LibraryItem } from '../parts/library.ts';
import type { Face } from './face.ts';

// Each with how many pixels of the screen it is wide.
const drawn = new Map<string, { src: string; pixels: number }>();
// It is drawn so many times larger, and then brought down to its size: small print stays whole.
const FINER = 2;

async function sized(url: string, width: number, height: number): Promise<string> {
  const image = new Image();
  image.src = url;
  await image.decode();
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [width, height];
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, 0, 0, width, height);
  return canvas.toDataURL('image/png');
}

// `width`: how wide it is on the page, once that is known.
export function useAbove(item: LibraryItem | undefined, face: Face | undefined, width: number | undefined): string | undefined {
  const [, redraw] = useState(0);
  const pixels = width && Math.round(width * Math.min(window.devicePixelRatio, 3));
  useEffect(() => {
    if (!item || !face || !pixels || drawn.get(item.id)?.pixels === pixels) return;
    let gone = false;
    const draw = async () => {
      try {
        const { createPainter } = await import('../scene/PartScene.ts');
        if (gone) return;
        const height = Math.round((pixels * face.high) / face.wide);
        // The painter draws at the density of the screen, up to two.
        const density = Math.min(window.devicePixelRatio, 2);
        const painter = createPainter((pixels * FINER) / density, (height * FINER) / density);
        const large = painter.above(item.model, face.wide * 2);
        painter.dispose();
        drawn.set(item.id, { src: await sized(large, pixels, height), pixels });
        if (!gone) redraw((n) => n + 1);
      } catch {
        // No 3D on this device: the outline will do, or the picture there was.
      }
    };
    // While the window is being resized the one there is will do.
    const wait = setTimeout(() => void draw(), drawn.has(item.id) ? 250 : 0);
    return () => {
      gone = true;
      clearTimeout(wait);
    };
  }, [item, face, pixels]);
  return item && drawn.get(item.id)?.src;
}
