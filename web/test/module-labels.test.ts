// The header of a module in 3D: its pins stand up, and what is printed at them can be read with a wire on each.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { outlineOf, pinOn } from '../../core/src/beside.ts';
import { createCatalog } from '../../core/src/catalog.ts';
import { thingBox } from '../../core/src/module-board.ts';
import type { BesidePack } from '../../core/src/packages.ts';
import { loadCatalogEntries } from '../../core/test/helpers.ts';
import { BOARD_THICK } from '../src/scene/board-look.ts';
import { HEADER, LABEL_SIZE, LABEL_WIDE, labelSpot, PIN_WIDE, pinPose } from '../src/scene/module.ts';
import { WIRE_END } from '../src/scene/wires.ts';

const catalog = createCatalog(loadCatalogEntries(), { minReviews: 1 });
const headed = catalog.entries().filter((e) => e.module && e.package.board!.header !== 'none');
// Each of them, and each kind of it that is another board, with the pins that has.
const boards = headed.flatMap((e) => [e, ...e.module!.sets.flatMap((s) => (s.board ? [catalog.entry(e.id, s.id)!] : []))]);
const MM = 1 / 2.54;
// Half as high as a capital letter is, and half as wide as a label can be.
const [HIGH, WIDE] = [(LABEL_SIZE * 0.74) / 2, LABEL_WIDE / 2];

test('every header pin of a module stands up, and takes its wire from above', () => {
  assert.ok(headed.length > 30);
  for (const e of boards) for (const p of e.pins.filter((x) => !x.end)) assert.equal(pinPose(e.package as BesidePack, p.number).out, 'up', `${e.id} ${p.name}`);
});

test('the labels are on the board, clear of the header, the holes and what stands there', () => {
  assert.ok(boards.length > headed.length);
  for (const e of boards) {
    const pack = e.package as BesidePack;
    const board = pack.board!;
    if (board.hidden) continue;
    const { length } = outlineOf(pack);
    for (const p of e.pins.filter((x) => !x.end)) {
      const { u, v } = pinOn(pack, p.number);
      const spot = labelSpot(pack, p.number);
      const at = { x0: spot.u - WIDE, x1: spot.u + WIDE, y0: spot.v - HIGH, y1: spot.v + HIGH };
      const said = `${e.id} ${p.name}`;
      // In line with its pin, and no further from it than the next pin is.
      assert.equal(spot.u, u, said);
      assert.ok(v - spot.v <= 1 && v - HEADER.wide / 2 - at.y1 <= 0.35, `${said}: too far from its pin`);
      assert.ok(at.x0 >= 0 && at.x1 <= length && at.y0 >= 0, said);
      assert.ok(at.y1 < v - HEADER.wide / 2, `${said}: its header`);
      for (const h of board.holes ?? []) {
        const [dx, dy] = [Math.max(at.x0 - h.x * MM, 0, h.x * MM - at.x1), Math.max(at.y0 - h.y * MM, 0, h.y * MM - at.y1)];
        assert.ok(Math.hypot(dx, dy) > (h.across / 2 + (h.ring ? 0.45 : 0)) * MM, `${said}: a hole`);
      }
      for (const t of (board.holds ?? []).filter((x) => !x.under)) {
        const b = thingBox(t);
        assert.ok(at.x1 <= b.x0 * MM || at.x0 >= b.x1 * MM || at.y1 <= b.y0 * MM || at.y0 >= b.y1 * MM, `${said}: ${t.shape}`);
      }
      for (const t of (board.print ?? []).filter((x) => x.draw === 'text')) assert.ok(at.y0 >= (t.y + t.size / 2) * MM || at.y1 <= (t.y - t.size / 2) * MM, `${said}: "${t.text}"`);
    }
  }
});

test('tilted, the labels are seen between the plastic at the foot of the pins and the wires on them, but for the edge of the widest', () => {
  // How far behind something each pitch of its height hides the board: from where the tilted view looks (TILTED in
  // BoardScene.ts).
  const [across, behind] = [18 / 38, 55 / 38];
  const pack = headed[0].package as BesidePack;
  const seat = pinPose(pack, 1).y - BOARD_THICK;
  const far = pinOn(pack, 1).v - labelSpot(pack, 1).v;
  const from = HEADER.high * behind + HEADER.wide / 2;
  const to = (seat + WIRE_END.lift) * behind - WIRE_END.wide / 2;
  assert.ok(far - HIGH > from, `${far - HIGH} > ${from}`);
  assert.ok(far + HIGH < to, `${far + HIGH} < ${to}`);
  // A pin crosses that gap: it hides no more than a fifth of the widest label, at its right, and nothing of the next.
  const pin = (far / behind) * across;
  const half = (PIN_WIDE / 2) * (1 + across / behind);
  assert.ok(WIDE - (pin - half) <= LABEL_WIDE / 5 && -WIDE >= pin - 1 + half, `${WIDE}: ${pin} +- ${half}`);
});
