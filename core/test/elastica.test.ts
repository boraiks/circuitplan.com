import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { elastica, smoothed } from '../src/elastica.ts';
import type { Point2 } from '../src/elastica.ts';

// A curve leaving one end straight up and going into the other straight down, as the 3D view
// guesses a wire to a board beside the breadboard.
const guess =
  (run: number, from: number, to: number, lean = 0.3 * Math.hypot(run, from - to)) =>
  (t: number): Point2 => [
    run * (3 * t * t - 2 * t ** 3),
    from * (1 - t) ** 3 + 3 * (1 - t) ** 2 * t * (from + lean) + 3 * (1 - t) * t * t * (to + lean) + t ** 3 * to,
  ];

const turns = (p: Point2[]) =>
  p.slice(1, -1).map((q, i) => {
    const a = Math.atan2(q[1] - p[i][1], q[0] - p[i][0]);
    const b = Math.atan2(p[i + 2][1] - q[1], p[i + 2][0] - q[0]);
    return Math.atan2(Math.sin(b - a), Math.cos(b - a));
  });

// The guess cut into equal lengths, for its bending energy.
function cut(f: (t: number) => Point2, n: number): Point2[] {
  const fine = Array.from({ length: 4001 }, (_, i) => f(i / 4000));
  const along = [0];
  for (let i = 1; i < fine.length; i++) along.push(along[i - 1] + Math.hypot(fine[i][0] - fine[i - 1][0], fine[i][1] - fine[i - 1][1]));
  const total = along[along.length - 1];
  return Array.from({ length: n + 1 }, (_, k) => fine[along.findIndex((d) => d >= (total * k) / n - 1e-9)]);
}

const CASES: [string, number, number, number][] = [
  ['from an ESP32 pin to the breadboard', 20, 7.5, 0.4],
  ['a short one, from high up', 4, 7.5, 0.4],
  ['a long one', 30, 7.5, 0.4],
  ['from an Uno socket', 16, 2.6, 0.4],
  ['between ends at one height', 8, 0.4, 0.4],
];

for (const [name, run, from, to] of CASES) {
  test(`a springy wire ${name} is held at both ends and bends no more than the guess`, () => {
    const f = guess(run, from, to);
    const wire = elastica(f, 32);
    assert.ok(wire, 'it settles');
    assert.equal(wire.length, 33);
    assert.deepEqual(wire[0], [0, from]);
    assert.deepEqual(wire[32], [run, to]);
    // Straight up out of the first end, straight down into the second.
    assert.ok(Math.abs(wire[1][0]) < 1e-9 && wire[1][1] > from);
    assert.ok(Math.abs(wire[31][0] - run) < 1e-6 && wire[31][1] > to);
    // Equal segments, as long in all as the guess.
    const lengths = wire.slice(1).map((p, i) => Math.hypot(p[0] - wire[i][0], p[1] - wire[i][1]));
    for (const l of lengths) assert.ok(Math.abs(l - lengths[0]) < 1e-6, `segment ${l} against ${lengths[0]}`);
    const guessed = cut(f, 32);
    const guessedLength = guessed.slice(1).reduce((sum, p, i) => sum + Math.hypot(p[0] - guessed[i][0], p[1] - guessed[i][1]), 0);
    assert.ok(Math.abs(lengths[0] * 32 - guessedLength) < 0.01 * guessedLength);
    // It bends one way all along, and less in all than the guess held the same way: its first and
    // last segments straight up from their ends.
    assert.ok(turns(wire).every((t) => t < 0));
    const step = lengths[0];
    guessed[1] = [0, from + step];
    guessed[31] = [run, to + step];
    const energy = (p: Point2[]) => turns(p).reduce((sum, t) => sum + t * t, 0);
    assert.ok(energy(wire) < energy(guessed), `${energy(wire)} against ${energy(guessed)}`);
  });
}

test('a springy wire drawn finer turns a little at a time, from the same end to the same end, and never the other way', () => {
  const wire = elastica(guess(16, 2.6, 0.4))!;
  const fine = smoothed(wire, 6);
  assert.equal(fine.length, 32 * 6 + 1);
  assert.deepEqual(fine[0], wire[0]);
  assert.ok(Math.hypot(fine[192][0] - wire[32][0], fine[192][1] - wire[32][1]) < 1e-9);
  const [coarse, finer] = [turns(wire), turns(fine)];
  assert.ok(finer.every((t) => t <= 1e-9));
  assert.ok(Math.max(...finer.map(Math.abs)) < Math.max(...coarse.map(Math.abs)) / 3);
  // It leaves the first end straight up, and it stays close to the coarse line.
  assert.ok(Math.abs(fine[1][0] - fine[0][0]) < 1e-3);
  for (const [i, p] of wire.entries()) assert.ok(Math.hypot(p[0] - fine[i * 6][0], p[1] - fine[i * 6][1]) < 0.1);
});

test('a guess no longer than the straight line between its ends gives no wire', () => {
  assert.equal(
    elastica((t) => [10 * t, 0]),
    undefined,
  );
});
