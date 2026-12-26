// What the picture shows at each step of the build: what the step is about, as large as is easy to see, with enough
// around it to find the place on the board. Worked out here with nothing drawn (BoardScene.ts moves the camera).

import { rowY } from '../../../core/src/board.ts';
import type { BoardProfile, Point } from '../../../core/src/board.ts';
import { boxOf } from '../../../core/src/beside.ts';
import type { Box } from '../../../core/src/beside.ts';
import type { PlacedBoard } from '../../../core/src/place.ts';
import type { BuildStep } from '../../../core/src/steps.ts';

// A place in hole pitches, as the scene has it: along the columns, up from the board, down the rows.
export type Spot = readonly [x: number, y: number, z: number];

// The step's own things, which are always in the picture, and what is around them, the most useful first. That comes
// in while it leaves the picture as large as is easy to read, or at least `least` of the size it has without it.
export interface About {
  must: Spot[];
  around: { spots: Spot[]; least: number }[];
}

// The same on the plane of the picture, in pitches, up being more.
export interface Area {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}
// The picture in pixels, and how much of its top and bottom something covers.
export interface Room {
  w: number;
  h: number;
  over: number;
  under: number;
}
// The middle of the whole picture, and how many pixels a hole pitch is.
export interface Shot {
  x: number;
  y: number;
  scale: number;
}

// Free columns beside the holes of a step: with these the printed numbers, five apart, tell which they are.
const COLUMNS = 3;
// From a pin to the far end of what is printed by it.
const LABEL = 2.5;
// The outer lines of the rails, with the board's edge.
const RAIL_EDGE = { top: -4.75, bottom: 15.75 };
// A thing further off than this from what a step is about does not help to find it.
const NEAR = 10;

// Room for a hole's ring and its name between what a step is about and the edge of the picture, in pixels.
const PAD = { x: 28, y: 28 };
// Air around everything there is, in pitches: the picture shows no more of the empty table than that.
const AIR = 1.2;
// As close as it goes: this many pitches across the shorter side, so that a small part keeps the board around it;
// and the size of a pitch in pixels that this comes to at least and at most.
const ACROSS = 12;
const PITCH = { min: 22, max: 44 };
// What is easy to see, as a part of that.
const EASY = 0.7;
// The size stays while it is within this of what the step would have on its own.
const ALIKE = 1.35;

const corners = (b: Box, low: number, high: number): Spot[] => [b.minX, b.maxX].flatMap((x) => [b.minZ, b.maxZ].flatMap((z) => [low, high].map((y): Spot => [x, y, z])));

// What the build has, for finding out what a step is about.
export interface Things {
  board: BoardProfile;
  beside: ReadonlyMap<string, PlacedBoard>;
  // Where a hole, a rail or a pin beside the breadboard is.
  at: (p: Point) => Spot;
  // The corners of the box around a thing of the build, by its key: `ic:U1`, `part:R1`, `jumper:w3`.
  box: (key: string) => readonly Spot[] | undefined;
  // What is in already.
  done: readonly string[];
  // Where the leads and the USB cables are.
  power: readonly Spot[];
}

// Nothing for a step that is about all of the board: the parts to get ready, the checks, the finished board.
export function aboutOf(step: BuildStep | undefined, { board, beside, at, box, done, power }: Things): About | undefined {
  if (!step || step.finish) return undefined;
  if (step.power) {
    const must = [...power, ...(step.power.batteries ?? []).flatMap((ref) => box(`ic:${ref}`) ?? [])];
    return must.length ? { must, around: step.power.usb.map((ref) => ({ spots: [...(box(`ic:${ref}`) ?? [])], least: 0.8 })) } : undefined;
  }
  const key = step.item && `${step.item.type}:${step.item.id}`;
  const wire = step.item?.type === 'jumper';
  const whole = (key ? box(key) : undefined) ?? [];
  const must: Spot[] = wire ? [] : [...whole];
  const holes: Spot[] = [];
  const modules = new Set<string>();
  for (const p of step.targets) {
    const spot = at(p);
    must.push(spot);
    const b = p.kind === 'socket' ? beside.get(p.ref) : undefined;
    if (!b) {
      holes.push(spot);
      continue;
    }
    modules.add(`ic:${b.ref}`);
    // What is printed by the pin, on its side towards the middle of the module.
    const { minX, maxX, minZ, maxZ } = boxOf(b.package, b.lies);
    const [x, , z] = spot;
    const [toX, toZ] = [Math.min(x - minX, maxX - x), Math.min(z - minZ, maxZ - z)];
    must.push(toX < toZ ? [x + (x - minX < maxX - x ? LABEL : -LABEL), spot[1], z] : [x, spot[1], z + (z - minZ < maxZ - z ? LABEL : -LABEL)]);
  }
  if (!must.length) return undefined;

  const [left, right] = [-0.5, board.columns + 1.5];
  const on = (x: number) => Math.min(right, Math.max(left, x));
  const xs = (holes.length ? holes : must).map((p) => p[0]);
  const zs = holes.map((p) => p[2]);
  const [from, to] = [on(Math.min(...xs) - COLUMNS), on(Math.max(...xs) + COLUMNS)];
  const strip = (minZ: number, maxZ: number) => corners({ minX: from, maxX: to, minZ, maxZ }, 0, 0);
  const middle = (rowY('e') + rowY('f')) / 2;
  const around: About['around'] = [];
  if (holes.length) {
    around.push({ spots: strip(Math.min(...zs), Math.max(...zs)), least: 0.8 });
    // The numbers are between the rows and the rails.
    around.push({ spots: strip(Math.min(...zs) < middle ? RAIL_EDGE.top : middle, Math.max(...zs) > middle ? RAIL_EDGE.bottom : middle), least: 0.8 });
  } else {
    // Beside the breadboard: its edge there, with its numbers.
    const side = beside.get(step.item?.id ?? '')?.lies.side ?? (Math.max(...must.map((p) => p[2])) < 0 ? 'above' : Math.min(...must.map((p) => p[2])) > 11 ? 'below' : 'left');
    const edge = side === 'left' ? corners({ minX: left, maxX: left + COLUMNS, minZ: rowY('a'), maxZ: rowY('j') }, 0, 0) : side === 'above' ? strip(RAIL_EDGE.top, rowY('a')) : strip(rowY('j'), RAIL_EDGE.bottom);
    around.push({ spots: edge, least: wire ? 0.8 : 0.6 });
  }
  for (const m of modules) around.push({ spots: [...(box(m) ?? [])], least: 0.9 });
  if (wire) around.push({ spots: [...whole], least: 0.9 });
  // The part that is in already and nearest to it.
  const next = done
    .filter((k) => k !== key && !k.startsWith('jumper:'))
    .flatMap((k) => (box(k)?.length ? [{ spots: [...box(k)!], away: apart(must, box(k)!) }] : []))
    .sort((a, b) => a.away - b.away)[0];
  if (next && next.away <= NEAR) around.push({ spots: next.spots, least: 1 });
  return { must, around };
}

// How far two things are from each other, seen from above.
function apart(a: readonly Spot[], b: readonly Spot[]): number {
  const gap = (i: 0 | 2) => Math.max(0, Math.min(...a.map((p) => p[i])) - Math.max(...b.map((p) => p[i])), Math.min(...b.map((p) => p[i])) - Math.max(...a.map((p) => p[i])));
  return Math.hypot(gap(0), gap(2));
}

export const areaOf = (spots: readonly Spot[], across: Spot, up: Spot): Area => {
  const dot = (p: Spot, q: Spot) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
  const [xs, ys] = [spots.map((p) => dot(p, across)), spots.map((p) => dot(p, up))];
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
};

const both = (a: Area, b: Area): Area => ({ minX: Math.min(a.minX, b.minX), maxX: Math.max(a.maxX, b.maxX), minY: Math.min(a.minY, b.minY), maxY: Math.max(a.maxY, b.maxY) });

const free = (r: Room) => Math.max(1, r.h - r.over - r.under);
// As large as a pitch gets, and as large as is easy to see.
export const largest = (r: Room): number => Math.min(PITCH.max, Math.max(PITCH.min, Math.min(r.w, free(r)) / ACROSS));
export const easy = (r: Room): number => largest(r) * EASY;

// How large a pitch can be for the area to be in the picture with room around it.
export const fitting = (a: Area, r: Room): number =>
  Math.min(Math.max(r.w - 2 * PAD.x, r.w / 2) / Math.max(a.maxX - a.minX, 1e-6), Math.max(free(r) - 2 * PAD.y, free(r) / 2) / Math.max(a.maxY - a.minY, 1e-6));

// The part of the plane that is seen, less the room at the edges.
export function seenIn(s: Shot, r: Room, pad = { x: 0, y: 0 }): Area {
  return { minX: s.x - (r.w / 2 - pad.x) / s.scale, maxX: s.x + (r.w / 2 - pad.x) / s.scale, minY: s.y - (r.h / 2 - r.under - pad.y) / s.scale, maxY: s.y + (r.h / 2 - r.over - pad.y) / s.scale };
}
const SLACK = 1e-6;
const holds = (s: Area, a: Area) => a.minX >= s.minX - SLACK && a.maxX <= s.maxX + SLACK && a.minY >= s.minY - SLACK && a.maxY <= s.maxY + SLACK;

// Where the middle has to go along one side for `min` to `max` to be between `low` and `high`, which are from it.
const into = (at: number, min: number, max: number, low: number, high: number) => (max - min > high - low ? (min + max - low - high) / 2 : Math.min(min - low, Math.max(max - high, at)));

// The picture of a step. `all` is everything there is; `now` what is shown already, which stays as it is while it
// shows the step well enough; `held` the size the student has given it, which is kept wherever the step fits.
export function shotOf(must: Area, around: { area: Area; least: number }[], all: Area, r: Room, now?: Shot, held?: number): Shot {
  const alone = fitting(must, r);
  let area = must;
  let near = must;
  around.forEach((a, i) => {
    const with_ = both(area, a.area);
    if (fitting(with_, r) < Math.min(easy(r), a.least * alone)) return;
    area = with_;
    if (i === 0) near = with_;
  });
  const own = Math.min(fitting(area, r), largest(r));
  const alike = now && now.scale <= own * ALIKE && now.scale >= Math.max(own / ALIKE, Math.min(own, easy(r)));
  const scale = held ? Math.min(held, alone) : alike && now.scale <= fitting(near, r) ? now.scale : own;
  if (held && scale > fitting(near, r)) near = must;
  if (scale > fitting(area, r)) area = near;
  const pad = seenIn({ x: 0, y: 0, scale }, r, PAD);
  const stays = now && Math.abs(now.scale - scale) < SLACK;
  if (stays && holds(seenIn(now, r, PAD), near)) return now;

  // One way at a time, so that it does not go sideways for something further down.
  const middle = (a: Area) => ({ x: (a.minX + a.maxX - pad.minX - pad.maxX) / 2, y: (a.minY + a.maxY - pad.minY - pad.maxY) / 2 });
  let { x, y } = middle(area);
  if (stays) {
    const seen = seenIn(now, r, PAD);
    if (area.minX >= seen.minX && area.maxX <= seen.maxX) x = now.x;
    if (area.minY >= seen.minY && area.maxY <= seen.maxY) y = now.y;
  }
  // No more of the empty table than there has to be.
  const edge = seenIn({ x: 0, y: 0, scale }, r);
  const inside = (at: number, min: number, max: number, low: number, high: number) => (max - min <= high - low ? (min + max - low - high) / 2 : Math.max(min - low, Math.min(max - high, at)));
  x = inside(x, all.minX - AIR, all.maxX + AIR, edge.minX, edge.maxX);
  y = inside(y, all.minY - AIR, all.maxY + AIR, edge.minY, edge.maxY);
  return { x: into(x, must.minX, must.maxX, pad.minX, pad.maxX), y: into(y, must.minY, must.maxY, pad.minY, pad.maxY), scale };
}
