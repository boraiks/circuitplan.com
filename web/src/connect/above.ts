// The pictures of the boards on the bench, seen straight from above. They were drawn ahead (web/stills.ts).
// A board with none, or whose picture doesn't come, is drawn when it is first picked, for the size it has there, so that
// what is printed on it is sharp. Until one is there, or where there is no 3D, the bench shows its outline and its pins.

import { useEffect, useState } from 'react';
import type { LibraryItem } from '../parts/library.ts';
import type { Face } from './face.ts';

// Each with how many pixels of the screen it is wide.
const drawn = new Map<string, { src: string; pixels: number }>();
// It is drawn so many times larger, and then brought down to its size: small print stays whole.
const FINER = 2;
let ahead: Readonly<Record<string, string>> = {};
export const giveAbove = (stills: typeof ahead): void => void (ahead = stills);
// Of those, the ones that have come, and the ones that didn't.
const came = new Map<string, boolean>();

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

// The board so many pixels wide.
export async function paintAbove(item: Pick<LibraryItem, 'model'>, face: Face, pixels: number, still = () => true): Promise<string> {
  const { createPainter } = await import('../scene/PartScene.ts');
  if (!still()) throw new Error('No longer wanted.');
  const height = Math.round((pixels * face.high) / face.wide);
  // The painter draws at the density of the screen, up to two.
  const density = Math.min(window.devicePixelRatio, 2);
  const painter = createPainter((pixels * FINER) / density, (height * FINER) / density);
  const large = painter.above(item.model, face.wide * 2);
  painter.dispose();
  return sized(large, pixels, height);
}

// `width`: how wide it is on the page, once that is known.
export function useAbove(item: LibraryItem | undefined, face: Face | undefined, width: number | undefined): string | undefined {
  const [, redraw] = useState(0);
  const pixels = width && Math.round(width * Math.min(window.devicePixelRatio, 3));
  const still = item && came.get(item.id) !== false ? ahead[item.id] : undefined;
  useEffect(() => {
    if (!item || !still || came.has(item.id)) return;
    const image = new Image();
    let gone = false;
    const is = (there: boolean) => () => {
      came.set(item.id, there);
      if (!gone) redraw((n) => n + 1);
    };
    image.onload = is(true);
    image.onerror = is(false);
    image.src = still;
    return () => {
      gone = true;
    };
  }, [item, still]);
  useEffect(() => {
    if (still) return;
    const had = item && drawn.get(item.id)?.pixels;
    // Drawing it takes a while: a tenth more or less is made up for by the page.
    if (!item || !face || !pixels || (had && pixels <= had * 1.06 && pixels >= had * 0.88)) return;
    let gone = false;
    const draw = async () => {
      try {
        drawn.set(item.id, { src: await paintAbove(item, face, pixels, () => !gone), pixels });
        if (!gone) redraw((n) => n + 1);
      } catch {
        // No 3D on this device: the outline will do, or the picture there was.
      }
    };
    // While the window is being resized the one there is will do.
    const wait = setTimeout(() => void draw(), drawn.has(item.id) ? 600 : 0);
    return () => {
      gone = true;
      clearTimeout(wait);
    };
  }, [item, face, pixels, still]);
  return still ? (came.get(item!.id) ? still : undefined) : item && drawn.get(item.id)?.src;
}
