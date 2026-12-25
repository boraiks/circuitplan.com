// The wires as the 3D board draws them: none goes through the breadboard, or through anything that lies beside it.
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { test } from 'node:test';
import { loadCatalogEntries, loadFixture } from '../../core/test/helpers.ts';
import { createCatalog } from '../../core/src/catalog.ts';
import type { CatalogEntry } from '../../core/src/catalog.ts';
import { placeCircuit } from '../../core/src/place.ts';
import { bodiesOf, linesOf, passes, WireRoutes } from '../src/scene/wires.ts';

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
