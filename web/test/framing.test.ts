// What the picture shows at each step: the step's own things, as large as is easy to see (framing.ts).
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { test } from 'node:test';
import * as THREE from 'three';
import { loadCatalogEntries, loadFixture } from '../../core/test/helpers.ts';
import { boxOf } from '../../core/src/beside.ts';
import { DEFAULT_RAIL_ORDER } from '../../core/src/board.ts';
import { createCatalog } from '../../core/src/catalog.ts';
import type { CatalogEntry } from '../../core/src/catalog.ts';
import { placeCircuit } from '../../core/src/place.ts';
import type { Placement } from '../../core/src/place.ts';
import { buildSteps } from '../../core/src/steps.ts';
import type { BuildStep } from '../../core/src/steps.ts';
import { aboutOf, areaOf, easy, fitting, largest, seenIn, shotOf } from '../src/scene/framing.ts';
import type { Area, Room, Shot, Spot, Things } from '../src/scene/framing.ts';
import { routesOf } from '../src/scene/wires.ts';

const catalog = createCatalog(loadCatalogEntries() as CatalogEntry[], { minReviews: 2 });
const fixtures = readdirSync(new URL('../../fixtures/circuits/', import.meta.url)).map((f) => f.replace('.json', ''));

const looking = (...from: Spot): [Spot, Spot] => {
  const m = new THREE.Matrix4().lookAt(new THREE.Vector3(...from), new THREE.Vector3(), new THREE.Vector3(0, 1, 0));
  return [0, 1].map((i) => new THREE.Vector3().setFromMatrixColumn(m, i).toArray()) as [Spot, Spot];
};
const VIEWS = { top: looking(0, 300, 0.1875), tilted: looking(-18, 38, 55) };
const ROOMS: Record<string, Room> = {
  'a desktop at 16:10': { w: 960, h: 600, over: 52, under: 52 },
  'a phone at 9:16': { w: 360, h: 640, over: 50, under: 18 },
  'what a phone leaves free of the card': { w: 375, h: 508, over: 50, under: 18 },
};

// The build as the scene has it, a part on the breadboard being a box over its feet.
function thingsOf(placement: Placement, steps: BuildStep[]): Omit<Things, 'done'> {
  const routes = routesOf(placement, DEFAULT_RAIL_ORDER);
  const at = (p: Parameters<Things['at']>[0]): Spot => routes.xzVec(p);
  const box = (spots: Spot[], air: number, high: number): Spot[] => {
    const [xs, zs] = [spots.map((s) => s[0]), spots.map((s) => s[2])];
    return [Math.min(...xs) - air, Math.max(...xs) + air].flatMap((x) => [Math.min(...zs) - air, Math.max(...zs) + air].flatMap((z) => [0, high].map((y): Spot => [x, y, z])));
  };
  const boxes = new Map<string, Spot[]>([
    ...placement.beside.map((b): [string, Spot[]] => {
      const { minX, maxX, minZ, maxZ } = boxOf(b.package, b.lies);
      return [`ic:${b.ref}`, box([[minX, 0, minZ], [maxX, 0, maxZ]], 0, 2)];
    }),
    ...placement.ics.map((i): [string, Spot[]] => [`ic:${i.ref}`, box(i.pins.map((p) => at(p.hole)), 0.5, 2)]),
    ...placement.parts.map((p): [string, Spot[]] => [`part:${p.ref}`, box(p.legs.map((l) => at(l.hole)), 1, 3)]),
    ...placement.jumpers.map((j): [string, Spot[]] => [`jumper:${j.id}`, box([at(j.from), at(j.to)], 0.1, 3)]),
  ]);
  return { board: placement.board, beside: new Map(placement.beside.map((b) => [b.ref, b])), at, box: (key) => boxes.get(key), power: steps.flatMap((s) => s.power?.leads ?? []).map((l) => at(l.at)) };
}

const holds = (outer: Area, a: Area) => a.minX >= outer.minX - 0.01 && a.maxX <= outer.maxX + 0.01 && a.minY >= outer.minY - 0.01 && a.maxY <= outer.maxY + 0.01;

for (const name of fixtures) {
  test(`${name}: every step shows what it is about, neither far away nor too close`, () => {
    const placement = placeCircuit(loadFixture(name), catalog);
    const steps = buildSteps(loadFixture(name), catalog, placement);
    const things = thingsOf(placement, steps);
    const everything: Spot[] = [[-0.6, 0, -4.75], [placement.board.columns + 1.5, 0, 15.75], ...placement.beside.flatMap((b) => [...things.box(`ic:${b.ref}`)!])];
    for (const [room, r] of Object.entries(ROOMS)) {
      for (const [view, [across, up]] of Object.entries(VIEWS)) {
        const done: string[] = [];
        let now: Shot | undefined;
        steps.forEach((step, i) => {
          const about = aboutOf(step, { ...things, done });
          if (step.item) done.push(`${step.item.type}:${step.item.id}`);
          const where = `step ${i + 1} (${step.title}), ${room}, ${view}`;
          if (!about) return assert.ok(!step.item && !step.targets.length, `${where}: nothing to look at`);
          const must = areaOf(about.must, across, up);
          const shot = shotOf(must, about.around.map((a) => ({ area: areaOf(a.spots, across, up), least: a.least })), areaOf(everything, across, up), r, now);
          assert.ok(holds(seenIn(shot, r, { x: 24, y: 24 }), must), `${where}: not all of it is in the picture`);
          assert.ok(shot.scale <= largest(r) + 0.01, `${where}: too close`);
          // What is around it never makes it small: only what is large in itself, or far apart, is.
          const least = Math.min(easy(r), 0.35 * fitting(must, r));
          assert.ok(shot.scale >= least, `${where}: ${shot.scale.toFixed(1)} px a hole, at least ${least.toFixed(1)}`);
          now = shot;
        });
      }
    }
  });
}

const room: Room = { w: 375, h: 508, over: 50, under: 18 };
const all: Area = { minX: -0.6, maxX: 64.5, minY: -15.75, maxY: 4.75 };
const at = (minX: number, maxX: number, minY: number, maxY: number): Area => ({ minX, maxX, minY, maxY });

test('the picture stays for a step that it shows well already', () => {
  const first = shotOf(at(20, 24, -4, -2), [], all, room);
  assert.equal(shotOf(at(21, 23, -5, -3), [], all, room, first), first);
});

test('it keeps its size when it moves a little further, and moves only that way', () => {
  const first = shotOf(at(20, 24, -4, -2), [], all, room);
  const next = shotOf(at(33, 36, -4, -2), [], all, room, first);
  assert.equal(next.scale, first.scale);
  assert.equal(next.y, first.y);
  assert.notEqual(next.x, first.x);
});

test('the size a student gives it is kept, unless the step does not fit', () => {
  const first = { ...shotOf(at(20, 24, -4, -2), [], all, room), scale: 60 };
  assert.equal(shotOf(at(30, 33, -4, -2), [], all, room, first, 60).scale, 60);
  const far = at(5, 45, -4, -2);
  const wide = shotOf(far, [], all, room, first, 60);
  assert.ok(wide.scale < 60 && holds(seenIn(wide, room), far));
});

test('two ends far apart are both in the picture, and no more than they need', () => {
  const far = at(2, 50, -12, 2);
  const shot = shotOf(far, [{ area: all, least: 1 }], all, room);
  assert.ok(holds(seenIn(shot, room), far));
  assert.ok(Math.abs(shot.scale - fitting(far, room)) < 1e-6);
});
