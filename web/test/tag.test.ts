import assert from 'node:assert/strict';
import { test } from 'node:test';
import { tagAt } from '../src/scene/tag.ts';

const tag = { w: 70, h: 32 };

test('the hover card is just above the pointer, to the side with more room', () => {
  const frame = { w: 800, h: 500 };
  assert.deepEqual(tagAt({ x: 200, y: 300 }, { x: 0, y: 0 }, frame, tag), { x: 214, y: 256 });
  assert.deepEqual(tagAt({ x: 600, y: 300 }, { x: 0, y: 0 }, frame, tag), { x: 516, y: 256 });
});

test('a scene that begins outside its frame does not move it away from the pointer', () => {
  // How it works, modules: the picture is wider and higher than its panel, and cut by it.
  const frame = { w: 360, h: 214 };
  const scene = { x: -71, y: -30 };
  const at = tagAt({ x: 100 + 71, y: 120 + 30 }, scene, frame, tag);
  assert.deepEqual(at, tagAt({ x: 100, y: 120 }, { x: 0, y: 0 }, frame, tag));
  assert.deepEqual(at, { x: 114, y: 76 });
});

test('near the top it is under the pointer', () => {
  assert.equal(tagAt({ x: 50, y: 20 }, { x: 0, y: 0 }, { w: 360, h: 214 }, tag).y, 42);
});

test('in a small frame it stays inside, wherever the pointer is', () => {
  const frame = { w: 170, h: 176 };
  for (const w of [50, 95, 140])
    for (let x = 0; x <= frame.w; x += 5)
      for (let y = 0; y <= frame.h; y += 5) {
        const at = tagAt({ x, y }, { x: 0, y: 0 }, frame, { w, h: 32 });
        assert.ok(at.x >= 0 && at.x + w <= frame.w && at.y >= 0 && at.y + 32 <= frame.h, `${w} at ${x},${y}`);
      }
});
