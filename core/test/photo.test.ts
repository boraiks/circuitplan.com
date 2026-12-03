import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { photoProblems, photoStats } from '../src/photo.ts';

// A white sheet with a grid of dark lines, and a blur to soften it: a box blur over and over
// comes close to what a lens out of focus does.
const W = 400;
const H = 300;
function sheet(paper = 240, ink = 30): Uint8Array {
  const g = new Uint8Array(W * H).fill(paper);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (x % 50 < 2 || y % 50 < 2) g[y * W + x] = ink;
  return g;
}
function blur(g: Uint8Array, r: number, times = 1): Uint8Array {
  if (times > 1) g = blur(g, r, times - 1);
  const pass = (src: Uint8Array, step: number) =>
    src.map((_, i) => {
      let sum = 0;
      let n = 0;
      for (let k = -r; k <= r; k++) {
        const v = src[i + k * step];
        if (v === undefined) continue;
        sum += v;
        n++;
      }
      return sum / n;
    });
  return pass(pass(g, 1), W);
}
const problems = (g: Uint8Array, minSide = 1200) => photoProblems(photoStats(g, W, H, minSide)).join(' ');

test('a sharp, bright, large sheet has nothing to complain about', () => {
  assert.equal(problems(sheet()), '');
});

test('a blurred sheet is called blurry, a slightly soft one is not', () => {
  assert.match(problems(blur(sheet(), 3, 3)), /blurry/);
  assert.equal(problems(blur(sheet(), 1)), '');
});

test('dark, faint and small photos each get their own advice', () => {
  assert.match(problems(sheet(60, 5)), /dark/);
  assert.match(problems(sheet(200, 175)), /hard to see/);
  assert.match(problems(sheet(), 320), /small/);
});

test('an empty sheet is faint, not a crash', () => {
  assert.match(problems(new Uint8Array(W * H).fill(255)), /hard to see/);
});
