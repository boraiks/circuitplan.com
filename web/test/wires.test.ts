// The wires as the 3D board draws them: none goes through the breadboard, or through anything that lies beside it.
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { test } from 'node:test';
import { loadCatalogEntries, loadFixture } from '../../core/test/helpers.ts';
import { createCatalog } from '../../core/src/catalog.ts';
import type { CatalogEntry } from '../../core/src/catalog.ts';
import { placeCircuit } from '../../core/src/place.ts';
import { closest, springPath } from '../src/scene/metal.ts';
import { bodiesOf, linesOf, passes, WIRE_RADIUS, WireRoutes } from '../src/scene/wires.ts';

const catalog = createCatalog(loadCatalogEntries() as CatalogEntry[], { minReviews: 2 });
const fixtures = readdirSync(new URL('../../fixtures/circuits/', import.meta.url)).map((f) => f.replace('.json', ''));

// Where a wire touches what it is on: within this far of its own ends, seen from above.
const HOLD = 1;

for (const name of fixtures) {
  test(`${name}: no wire goes through the breadboard or what lies beside it`, () => {
    const placement = placeCircuit(loadFixture(name), catalog);
    // The breadboard is in the way of every wire, whether a module is there or not.
    const bodies = [...bodiesOf(placement).filter((b) => b.ref), { minX: -0.6, maxX: placement.board.columns + 1.5, minZ: -4.75, maxZ: 15.75, top: 0 }];
    const through: string[] = [];
    for (const [id, w] of new WireRoutes(placement).shapes()) {
      if (w.flat) continue;
      const own = [[w.refA, w.pinA?.root ?? w.maleA ?? w.a], [w.refB, w.pinB?.root ?? w.maleB ?? w.b]] as const;
      for (const { points, radius } of linesOf(w)) {
        for (const body of bodies) {
          const hit = points.some((p, i) => {
            if (!i || !passes(points[i - 1], p, body, radius)) return false;
            return !own.some(([ref, at]) => ref && ref === body.ref && [points[i - 1], p].some((q) => Math.hypot(q.x - at.x, q.z - at.z) < HOLD));
          });
          if (hit) through.push(`${id} goes through ${body.ref ?? 'the breadboard'}`);
        }
      }
    }
    assert.deepEqual([...new Set(through)], []);
  });
}

test("a part's own wire goes on from its end in one line, with no kink", () => {
  let seen = 0;
  for (const name of fixtures) {
    for (const [id, w] of new WireRoutes(placeCircuit(loadFixture(name), catalog)).shapes()) {
      if (!w.limp || !w.refA) continue;
      seen++;
      const turn = (i: number) => w.points[i].clone().sub(w.points[i - 1]).angleTo(w.points[i + 1].clone().sub(w.points[i]));
      assert.ok(w.points[1].clone().sub(w.points[0]).angleTo(w.limp[0]) < 1e-3, `${name} ${id} leaves it straight`);
      for (let i = 1; i < w.points.length - 1; i++) assert.ok(turn(i) < 0.75, `${name} ${id} turns ${turn(i).toFixed(2)} at ${i}`);
    }
  }
  assert.ok(seen > 20);
});

test('a long wire to a board beside the breadboard is one arc: no flat stretch, no hard turn at its end, not too high', () => {
  let seen = 0;
  for (const name of fixtures) {
    for (const [id, w] of new WireRoutes(placeCircuit(loadFixture(name), catalog)).shapes()) {
      const run = Math.hypot(w.b.x - w.a.x, w.b.z - w.a.z);
      if (!w.springy || run < 12) continue;
      seen++;
      const points = springPath(w.points, w.side);
      const pieces = points.slice(1).map((p, i) => p.clone().sub(points[i]));
      const long = pieces.map((p) => p.length());
      const total = long.reduce((sum, l) => sum + l, 0);
      // How tight its tightest bend is, over a stretch of six pieces, and how much of it turns by less than 15 degrees.
      let [tight, flat] = [Infinity, 0];
      for (let i = 0; i < pieces.length; i++) {
        if (i >= 6) tight = Math.min(tight, long.slice(i - 6, i).reduce((sum, l) => sum + l, 0) / Math.max(1e-6, pieces[i].angleTo(pieces[i - 6])));
        let on = 0;
        for (let k = i; k < pieces.length && pieces[k].angleTo(pieces[i]) < Math.PI / 12; k++) on += long[k];
        flat = Math.max(flat, on / total);
      }
      assert.ok(tight > Math.min(0.12 * run, 5), `${name} ${id}, ${run.toFixed(1)} long, turns within ${tight.toFixed(2)}`);
      assert.ok(flat < 0.4, `${name} ${id}, ${run.toFixed(1)} long, runs flat for ${flat.toFixed(2)} of its way`);
      const high = Math.max(...points.map((p) => p.y)) - Math.max(w.a.y, w.b.y);
      assert.ok(high < 20, `${name} ${id} goes ${high.toFixed(1)} high`);
    }
  }
  assert.ok(seen > 200);
});

test('no jumper wire goes through another', () => {
  for (const name of fixtures) {
    const wires = [...new WireRoutes(placeCircuit(loadFixture(name), catalog)).shapes()].filter(([, w]) => !w.flat && !w.limp);
    wires.forEach(([id, w], i) => {
      for (const [other, o] of wires.slice(i + 1)) assert.ok(closest(w.points, o.points, 1).gap > 2 * WIRE_RADIUS, `${name}: ${id} and ${other}`);
    });
  }
});
