import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Glide, slideTime } from '../src/scene/motion.ts';

const speed = (g: Glide, now: number) => (g.at(now + 0.01)[0] - g.at(now - 0.01)[0]) / 0.02;

test('a move starts and ends at rest', () => {
  const g = new Glide([2, -1], [10, 3], 100, 500);
  assert.deepEqual(g.at(100), [2, -1]);
  assert.deepEqual(g.at(600), [10, 3]);
  assert.ok(Math.abs(speed(g, 101)) < 0.001);
  assert.ok(Math.abs(speed(g, 599)) < 0.001);
  assert.ok(!g.over(599) && g.over(600));
});

test('sent elsewhere on the way, it goes on from where it is at the speed it has', () => {
  const g = new Glide([0], [10], 0, 500);
  const on = g.turn([4], 200, 500);
  assert.equal(on.at(200)[0], g.at(200)[0]);
  assert.ok(Math.abs(speed(on, 200.02) - speed(g, 200)) < 0.001);
  assert.deepEqual(on.at(700), [4]);
});

test('sent on again and again, it never jumps', () => {
  let g = new Glide([0], [5], 0, 520);
  let [last, most] = [0, 0];
  for (let now = 0; now < 4000; now += 5) {
    if (now % 90 === 0 && now < 3000) g = g.turn([(now / 90) % 2 ? 40 : 0], now, 520);
    const at = g.at(now)[0];
    most = Math.max(most, Math.abs(at - last));
    last = at;
  }
  assert.ok(most < 1, `${most} in 5 ms`);
  assert.equal(last, (33 % 2) * 40);
});

test('without any time it is there at once', () => {
  assert.deepEqual(new Glide([1], [0], 50, 0).at(50), [0]);
  assert.deepEqual(new Glide([1], [0], 50, 500).at(Infinity), [0]);
});

test('a long slide takes longer than a short one, up to a point', () => {
  assert.ok(slideTime(0.4) < slideTime(1) && slideTime(1) < slideTime(2));
  assert.equal(slideTime(5), slideTime(10));
});
