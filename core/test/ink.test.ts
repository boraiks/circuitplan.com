// The ink mask on small photos made here: a drawing on ruled paper whose ruling runs to the edge,
// a grainy table around the paper, a shadow across it, and squared paper under a red pen.

import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { findInk } from '../src/ink.ts';
import type { Picture } from '../src/ink.ts';

const W = 400;
const H = 300;

function photo(paint: (x: number, y: number) => [number, number, number]): Picture {
  const data = new Uint8Array(W * H * 3);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) data.set(paint(x, y), (y * W + x) * 3);
  return { width: W, height: H, data, channels: 3 };
}

// The outline of a box, 3 pixels thick.
const onBox = (x: number, y: number, x0 = 60, y0 = 60, x1 = 340, y1 = 240) =>
  x >= x0 && x <= x1 && y >= y0 && y <= y1 && (x < x0 + 3 || x > x1 - 3 || y < y0 + 3 || y > y1 - 3);

// Ink found in a small square around a point.
function inkAt(mask: Uint8Array, x: number, y: number, r = 2): boolean {
  for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (mask[(y + dy) * W + x + dx]) return true;
  return false;
}

function share(mask: Uint8Array, x0: number, y0: number, x1: number, y1: number): number {
  let n = 0;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) n += mask[y * W + x];
  return n / ((x1 - x0) * (y1 - y0));
}

test('a drawing on ruled paper stays, though the ruling joins it to the edge of the photo', () => {
  const picture = photo((x, y) => (onBox(x, y) ? [30, 30, 35] : y % 20 === 0 ? [170, 185, 230] : [235, 235, 232]));
  const { mask } = findInk(picture);
  assert.ok(inkAt(mask, 200, 61), 'the top wire');
  assert.ok(inkAt(mask, 61, 150), 'the left wire');
  assert.ok(!inkAt(mask, 380, 100, 0), 'ruling away from the drawing');
});

test('a grainy table around the paper is no ink; the drawing on the paper is', () => {
  let seed = 7;
  const noise = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const picture = photo((x, y) => {
    if (x < 50) {
      const v = 20 + Math.floor(noise() * 60);
      return [v, v, v];
    }
    return onBox(x, y) ? [30, 30, 35] : [235, 235, 232];
  });
  const { mask } = findInk(picture);
  assert.ok(share(mask, 0, 0, 45, H) < 0.02, 'the table is left out');
  assert.ok(inkAt(mask, 200, 61) && inkAt(mask, 61, 150), 'the drawing stays');
});

test('a shadow across the paper is no table: the strokes in it stay', () => {
  // The left part of the page in a deep, smooth shadow, a quarter as bright.
  const light = (x: number) => (x < 150 ? 0.25 : x < 190 ? 0.25 + (0.75 * (x - 150)) / 40 : 1);
  const picture = photo((x, y) => {
    const v = (onBox(x, y) ? 70 : 235) * light(x);
    return [v, v, v];
  });
  const { mask } = findInk(picture);
  assert.ok(inkAt(mask, 61, 150), 'the wire in the shadow');
  assert.ok(inkAt(mask, 100, 61), 'the top wire in the shadow');
  assert.ok(inkAt(mask, 300, 61), 'the top wire in the light');
});

test('squared paper under a red pen: the squares go, however short the photo shows them', () => {
  // Grey squares every 15 pixels, broken every few pixels as a photo shows them.
  const picture = photo((x, y) => {
    if (onBox(x, y)) return [200, 40, 45];
    const square = (x % 15 === 0 && y % 9 < 6) || (y % 15 === 0 && x % 9 < 6);
    return square ? [185, 185, 190] : [240, 240, 238];
  });
  const { mask } = findInk(picture);
  assert.ok(inkAt(mask, 200, 61) && inkAt(mask, 61, 150), 'the drawing stays');
  assert.ok(share(mask, 100, 100, 300, 200) < 0.01, 'the squares inside the drawing go');
});
