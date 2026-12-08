// The wire tracer on small drawings made here: lines that cross, with and without a dot or a
// bridge, and a line that ends on another.

import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { findInk } from '../src/ink.ts';
import type { Picture } from '../src/ink.ts';
import { bestPairs, legWires, traceWires } from '../src/trace.ts';
import type { Box } from '../src/trace.ts';

const W = 400;
const H = 400;
const paper = (): Picture => ({ width: W, height: H, data: new Uint8Array(W * H * 3).fill(235), channels: 3 });
const ink = (p: Picture, x: number, y: number) => {
  if (x < 0 || y < 0 || x >= W || y >= H) return;
  const i = (Math.round(y) * W + Math.round(x)) * 3;
  p.data[i] = 30;
  p.data[i + 1] = 40;
  p.data[i + 2] = 120;
};
// A pen stroke from one point to another, `t` pixels thick.
const line = (p: Picture, x0: number, y0: number, x1: number, y1: number, t = 4) => {
  const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0));
  for (let k = 0; k <= n; k++) {
    const x = x0 + ((x1 - x0) * k) / n;
    const y = y0 + ((y1 - y0) * k) / n;
    for (let dy = -t / 2; dy < t / 2; dy++) for (let dx = -t / 2; dx < t / 2; dx++) ink(p, x + dx, y + dy);
  }
};
const dot = (p: Picture, x: number, y: number, r: number) => {
  for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (dx * dx + dy * dy <= r * r) ink(p, x + dx, y + dy);
};
const box = (x: number, y: number, s = 30): Box => ({ x0: x - s / 2, y0: y - s / 2, x1: x + s / 2, y1: y + s / 2 });
// Four parts around the middle: north, south, west and east, each drawn as a filled block.
const four = (p: Picture) => {
  const at = { N: [200, 40], S: [200, 360], W: [40, 200], E: [360, 200] } as const;
  for (const [x, y] of Object.values(at)) for (let dy = -10; dy <= 10; dy++) line(p, x - 10, y + dy, x + 10, y + dy, 1);
  return new Map(Object.entries(at).map(([ref, [x, y]]) => [ref, [box(x, y)]]));
};
const joined = (exits: Map<string, Set<number>>, a: string, b: string) => [...exits.get(a)!].some((e) => exits.get(b)!.has(e));

test('two lines that cross without a dot are two wires', () => {
  const p = paper();
  const parts = four(p);
  line(p, 200, 55, 200, 345);
  line(p, 55, 200, 345, 200);
  const { exits, junctions } = traceWires(findInk(p), { parts });
  assert.ok(joined(exits, 'N', 'S') && joined(exits, 'W', 'E'));
  assert.ok(!joined(exits, 'N', 'E') && !joined(exits, 'N', 'W'));
  assert.ok(junctions.some((j) => j.kind === 'crossing'));
});

test('a dot where two lines cross joins them', () => {
  const p = paper();
  const parts = four(p);
  line(p, 200, 55, 200, 345);
  line(p, 55, 200, 345, 200);
  dot(p, 200, 200, 7);
  const { exits, junctions } = traceWires(findInk(p), { parts });
  assert.ok(joined(exits, 'N', 'E') && joined(exits, 'S', 'W'));
  assert.ok(junctions.some((j) => j.kind === 'dot'));
});

test('a line that ends on another joins it', () => {
  const p = paper();
  const parts = four(p);
  line(p, 200, 55, 200, 345);
  line(p, 55, 200, 200, 200);
  const { exits } = traceWires(findInk(p), { parts });
  assert.ok(joined(exits, 'N', 'W') && joined(exits, 'S', 'W'));
  assert.equal(exits.get('E')!.size, 0);
});

test('a line that bridges over another, touching it, crosses it', () => {
  const p = paper();
  const parts = four(p);
  line(p, 200, 55, 200, 345);
  // West to east, dipping under the vertical line in a half circle that touches it at the bottom.
  line(p, 55, 200, 180, 200);
  line(p, 220, 200, 345, 200);
  for (let a = 0; a <= 180; a += 2) {
    const r = (a * Math.PI) / 180;
    line(p, 200 - 20 * Math.cos(r), 200 + 20 * Math.sin(r), 200 - 20 * Math.cos(r + 0.035), 200 + 20 * Math.sin(r + 0.035));
  }
  const { exits } = traceWires(findInk(p), { parts });
  assert.ok(joined(exits, 'N', 'S') && joined(exits, 'W', 'E'));
  assert.ok(!joined(exits, 'N', 'W'));
});

test("a chip's pins take the wires that leave their side of the box, whatever the netlist says", () => {
  const exits = new Map([['U1', new Set([1, 2, 3, 5, 6])], ['R1', new Set([1])], ['R2', new Set([2])], ['R3', new Set([3])], ['BT1', new Set([5])], ['R4', new Set([6])]]);
  const spots = new Map([['U1', [
    { wire: 1, side: 'left' as const, along: 0.25 },
    { wire: 2, side: 'left' as const, along: 0.75 },
    { wire: 3, side: 'right' as const, along: 0.5 },
    { wire: 5, side: 'top' as const, along: 0.5 },
    { wire: 6, side: 'bottom' as const, along: 0.3 },
  ]]]);
  // The reading swapped TRIG and THRES; the ink puts them back.
  const sides = { U1: { left: ['TRIG', 'THRES'], right: ['OUT'] } };
  const legs = legWires([['U1.TRIG', 'R2.1'], ['U1.THRES', 'R1.1'], ['U1.OUT', 'R3.1']], exits, { spots, sides });
  assert.deepEqual([...legs.get('U1.TRIG')!], [1]);
  assert.deepEqual([...legs.get('U1.THRES')!], [2]);
  // RESET written at the top and the bottom: the top wire is the supply's, which VCC has, so
  // RESET is the one at the bottom.
  const twice = { U1: { top: ['RESET'], bottom: ['RESET', 'GND'] } };
  const both = legWires([['U1.VCC', 'BT1.+'], ['U1.RESET', 'BT1.+', 'R4.1']], exits, { spots, sides: twice });
  assert.deepEqual([...both.get('U1.VCC')!], [5]);
  assert.deepEqual([...both.get('U1.RESET')!], [6]);
});

test('legs are matched to exits as the netlist says, and the best pairs are found', () => {
  assert.deepEqual(bestPairs([[1, 5], [4, 2]]).sort(), [[0, 1], [1, 0]]);
  assert.deepEqual(bestPairs([[1, 5, 0]]), [[0, 1]]);
  const exits = new Map([['R1', new Set([1, 2])], ['R2', new Set([2, 3])], ['C1', new Set([1, 3])]]);
  const legs = legWires([['R1.2', 'R2.1'], ['R2.2', 'C1.1'], ['C1.2', 'R1.1']], exits);
  assert.deepEqual([...legs.get('R1.2')!], [2]);
  assert.deepEqual([...legs.get('R1.1')!], [1]);
  assert.deepEqual([...legs.get('C1.1')!], [3]);
});
