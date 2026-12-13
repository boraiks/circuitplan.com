import assert from 'node:assert/strict';
import { test } from 'node:test';
import { OVER_LINE, sheetFor, UNDER_BUTTONS } from '../src/check/paper.ts';
import { inPlace, legsNear, liftOver, MOST_LEGS } from '../src/check/reach.ts';

// The left side of a chip: a leg every 20 units, as a 555 is drawn.
const chip = [1, 2, 3, 4].map((n) => ({ id: `U1.${n}`, at: { x: 0, y: n * 20 } }));
// Two legs of a resistor, 60 units apart.
const resistor = [
  { id: 'R1.1', at: { x: 100, y: 0 } },
  { id: 'R1.2', at: { x: 160, y: 0 } },
];
const legs = [...chip, ...resistor];

test('a tap near one leg only is that leg', () => {
  // Drawn at 1 pixel a unit, a tap 3 pixels off the resistor's leg.
  assert.deepEqual(legsNear(legs, { x: 103, y: 0 }, 1, 30), ['R1.1']);
  // Right on a chip's leg, drawn big enough: its neighbours are 20 pixels further.
  assert.deepEqual(legsNear(legs, { x: 0, y: 40 }, 1.1, 30), ['U1.2']);
});

test('a tap between two legs drawn close together is either of them, the nearer first', () => {
  // Drawn small, the legs are 13 pixels apart and a finger lands between two of them.
  const scale = 0.65;
  assert.deepEqual(legsNear(legs, { x: 0, y: 48 }, scale, 30), ['U1.2', 'U1.3']);
  // Nothing in reach, nothing meant.
  assert.deepEqual(legsNear(legs, { x: 400, y: 400 }, scale, 30), []);
  // So many at most, however small it is drawn.
  assert.ok(legsNear(legs, { x: 0, y: 50 }, 0.1, 30).length <= MOST_LEGS);
});

test('legs on one wire are one choice', () => {
  const net = (id: string) => (id === 'U1.2' || id === 'U1.3' ? 'N1' : undefined);
  assert.deepEqual(legsNear(legs, { x: 0, y: 48 }, 0.65, 30, net), ['U1.2']);
});

test('the legs are offered in the order they are drawn, from the top', () => {
  assert.deepEqual(inPlace(legs, ['U1.3', 'U1.1', 'U1.2']), ['U1.1', 'U1.2', 'U1.3']);
  assert.deepEqual(inPlace(legs, ['R1.2', 'R1.1']), ['R1.1', 'R1.2']);
});

test('the drawing moves up just enough for what is changed to be above the panel', () => {
  // A part from 500 to 560 pixels down, a panel from 450: up by 110 pixels and the room above it.
  const scale = 2;
  const lift = liftOver({ lift: 0, top: 500, bottom: 560, low: 450, high: 60, scale });
  assert.equal(lift, 55);
  // Asked again once it has moved, it stays where it is.
  assert.equal(liftOver({ lift, top: 390, bottom: 450, low: 450, high: 60, scale }), 55);
  // Not so far that its top goes under the buttons.
  assert.equal(liftOver({ lift: 0, top: 100, bottom: 600, low: 450, high: 60, scale }), 20);
  // Above the panel already: it is not moved, and a moved drawing comes back down.
  assert.equal(liftOver({ lift: 0, top: 200, bottom: 260, low: 450, high: 60, scale }), 0);
  assert.equal(liftOver({ lift: 55, top: 200, bottom: 260, low: 450, high: 60, scale }), 0);
});

test('a drawing has room above it for the buttons and below it for the line, however it is shown', () => {
  // The room a phone has, as the paper is at first: 1.1 pixels a unit.
  const size = { w: 360, h: 430 };
  const room = { minX: -164, maxX: 164, minY: -195, maxY: 195 };
  // Its names and supplies go up to 36 units past what the drawing says it is.
  const room36 = (view: { minX: number; maxX: number; minY: number; maxY: number }) => {
    const sheet = sheetFor(view, room, size);
    const scale = Math.min(size.w / (sheet.maxX - sheet.minX), size.h / (sheet.maxY - sheet.minY));
    return [(view.minY + 36 - sheet.minY) * scale, (sheet.maxY - view.maxY + 36) * scale];
  };
  // A tall drawing, a wide one, and one that is off to a side.
  for (const view of [
    { minX: -200, maxX: 200, minY: -400, maxY: 400 },
    { minX: -600, maxX: 600, minY: -100, maxY: 100 },
    { minX: -400, maxX: -100, minY: -200, maxY: 60 },
  ]) {
    const [above, below] = room36(view);
    assert.ok(above >= UNDER_BUTTONS - 0.5, String(above));
    assert.ok(below >= OVER_LINE - 0.5, String(below));
  }
  // A small drawing in the middle of a big window needs no more paper than the window has.
  const big = { minX: -312, maxX: 312, minY: -250, maxY: 250 };
  assert.deepEqual(sheetFor({ minX: -100, maxX: 100, minY: -60, maxY: 60 }, big, { w: 1000, h: 800 }), big);
});
