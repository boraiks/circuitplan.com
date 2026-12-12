import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nearSpan } from '../src/scene/follow.ts';

const all = { min: -0.5, max: 60.5 };
const inside = (s: { min: number; max: number }, ...holes: number[]) => holes.every((h) => h >= s.min && h <= s.max);

test('a circuit that fits, or nearly, is shown whole', () => {
  assert.equal(nearSpan({ min: -0.5, max: 18 }, [5], 17), undefined);
  assert.equal(nearSpan({ min: -0.5, max: 22 }, [5], 17), undefined);
});

test('a step without holes shows the whole circuit', () => {
  assert.equal(nearSpan(all, [], 17), undefined);
});

test('a long circuit is shown around the holes of the step', () => {
  const s = nearSpan(all, [35, 41], 17)!;
  assert.equal(s.max - s.min, 17);
  assert.ok(inside(s, 35, 41));
});

test('it never goes past the ends of the circuit', () => {
  assert.equal(nearSpan(all, [1], 17)!.min, all.min);
  assert.equal(nearSpan(all, [60], 17)!.max, all.max);
});

test('it stays where it is while it holds the step, and moves when it does not', () => {
  const s = nearSpan(all, [30], 17)!;
  assert.equal(nearSpan(all, [33], 17, s), s);
  const t = nearSpan(all, [45], 17, s)!;
  assert.notEqual(t, s);
  assert.ok(inside(t, 45));
});

test('a wire longer than the picture is shown from end to end', () => {
  const s = nearSpan(all, [8, 40], 17)!;
  assert.ok(inside(s, 8, 40));
});
