// The whole diagram laid out by itself, without the page: the board in the middle and every module beside it, as the
// screen has them on a computer. For the picture a student saves, which is the same on a phone.

import type { CatalogEntry } from '../../../core/src/catalog.ts';
import { arrange } from './arrange.ts';
import type { PinSpot } from './arrange.ts';
import { GROUND } from './bench.ts';
import type { BenchOf, Cable, Chip, Tile } from './bench.ts';
import { faceOf } from './face.ts';
import type { Face } from './face.ts';
import { EDGE, joinsOf, liftOf, loom, resistorRoom, resistorsOn, STEP } from './loom.ts';
import type { ChipEnd, PinEnd, Pt, ResistorsOn, Strand } from './loom.ts';

export interface Card {
  tile: Tile;
  side: 'left' | 'right';
  x: number;
  y: number;
  high: number;
  // Each label by the height of its middle.
  labels: { chip: Chip; place: boolean; y: number }[];
}
export interface Sheet {
  wide: number;
  high: number;
  board: { x: number; y: number; w: number; h: number };
  face: Face;
  cards: Card[];
  // All that go to one place are one: they join in dots.
  nets: { colour: string; joins: Pt[]; end: Pt; wires: { cable: Cable; points: Pt[] }[] }[];
  resistors: { cable: Cable; on: ResistorsOn }[];
  // The pins that have a wire.
  pins: PinEnd[];
  pitch: number;
}

export const CARD = 196;
const GAP = 10;
const LEAST_HIGH = 476;

export function sheetOf(bench: BenchOf, chip: CatalogEntry, wide = 1080): Sheet {
  const face = faceOf(chip.package, chip.pins);
  const spots = new Map<string, PinSpot>(chip.pins.map((p) => [`U1.${p.name}`, face.at.get(p.number)!]));
  const sides = arrange(bench.tiles, bench.cables, spots, new Map());
  const resisted = bench.cables.flatMap((c) => (c.by ? [{ ...c, by: c.by, tile: c.refs[0] }] : []));
  const pitchOf = (t: Tile) => (resisted.some((r) => r.tile === t.ref && r.split) ? 34 : 24);
  const labelsOf = (t: Tile) => [...t.chips.map((c) => ({ chip: c, place: false })), ...t.places.map((c) => ({ chip: c, place: true }))];
  const highOf = (t: Tile) => Math.max(112, labelsOf(t).length * pitchOf(t) + 14);
  const used = (side: 'left' | 'right') => sides[side].reduce((n, t) => n + highOf(t) + GAP, -GAP);
  const high = Math.max(LEAST_HIGH, used('left'), used('right'));
  const space = (side: 'left' | 'right') => resistorRoom(resisted.filter((r) => sides[side].some((t) => t.ref === r.tile)));
  const pad = (side: 'left' | 'right') => {
    const own = new Set(sides[side].map((t) => t.ref));
    const lanes = new Set(bench.cables.filter((c) => own.has(c.refs[0])).map((c) => c.to)).size;
    return own.size ? 2 * EDGE + STEP * Math.min(8, Math.max(4, lanes - 1)) + space(side) : 34;
  };
  const edge = { left: sides.left.length ? CARD : 0, right: wide - (sides.right.length ? CARD : 0) };
  const [from, to] = [edge.left + pad('left'), edge.right - pad('right')];
  const w = Math.min(face.wide * 2 * 19, (345 * face.wide) / face.high, to - from);
  const h = (w * face.high) / face.wide;

  const ends = new Map<string, ChipEnd>();
  const cards = (['left', 'right'] as const).flatMap((side) => {
    const list = sides[side];
    // What is left over is before the first that is not at the top, and before the first at the foot.
    const middle = list.findIndex((t) => t.pull === 'middle');
    const bottom = list.findIndex((t) => t.pull === 'bottom');
    const share = (high - used(side)) / Math.max(1, Number(middle >= 0) + Number(bottom >= 0 || middle >= 0));
    let y = 0;
    return list.map((tile, i): Card => {
      if (i === middle || i === bottom) y += share;
      const card: Card = { tile, side, x: side === 'left' ? 0 : wide - CARD, y, high: highOf(tile), labels: [] };
      const all = labelsOf(tile);
      card.labels = all.map((l, k) => ({ ...l, y: y + card.high / 2 + (k - (all.length - 1) / 2) * pitchOf(tile) }));
      for (const l of card.labels) ends.set(l.chip.key, { side, x: edge[side], y: l.y });
      y += card.high + GAP;
      return card;
    });
  });

  const x0 = (from + to - w) / 2;
  let y0 = (high - h) / 2;
  y0 += liftOf(bench.cables.flatMap((c) => {
    const [end, row] = [ends.get(c.from), spots.get(c.to)?.row];
    return end && row ? [{ side: end.side as 'left' | 'right', y: end.y, row }] : [];
  }), { y0, y1: y0 + h });
  const pitch = w / (face.wide * 2);
  const pinAt = new Map(chip.pins.map((p): [string, PinEnd] => {
    const at = face.at.get(p.number)!;
    return [`U1.${p.name}`, { pin: p.name, row: at.row, x: x0 + w / 2 + at.x * pitch, y: y0 + h / 2 + at.y * pitch }];
  }));
  const drawn = bench.cables.flatMap((cable) => {
    const [a, b] = [ends.get(cable.from), pinAt.get(cable.to) ?? ends.get(cable.to)];
    return a && b ? [{ cable, strand: { key: cable.key, from: a, to: b } satisfies Strand }] : [];
  });
  const lines = loom(drawn.map((d) => d.strand), {
    board: { x0, y0, x1: x0 + w, y1: y0 + h },
    left: [edge.left + space('left'), x0],
    right: [x0 + w, edge.right - space('right')],
    above: [Math.max(0, y0 - 84), y0],
    below: [y0 + h, Math.min(high, y0 + h + 84)],
  });
  const nets = [...new Set(drawn.map((d) => d.cable.to))].map((place) => {
    const wires = drawn.filter((d) => d.cable.to === place).map((d) => ({ cable: d.cable, points: lines.get(d.cable.key)! })).sort((a, b) => Number(a.cable.colour === GROUND) - Number(b.cable.colour === GROUND));
    return { colour: wires.at(-1)!.cable.colour, joins: joinsOf(wires.map((x) => x.points)), end: wires[0].points.at(-1)!, wires };
  });
  const chips = bench.tiles.flatMap((t) => t.chips.flatMap((c) => (ends.has(c.key) ? [{ tile: t.ref, at: ends.get(c.key)!, ground: c.colour === GROUND }] : [])));
  const on = resistorsOn(resisted.flatMap((r) => (ends.has(r.from) ? [{ ...r, from: ends.get(r.from)! }] : [])), chips);
  return {
    wide,
    high,
    board: { x: x0, y: y0, w, h },
    face,
    cards,
    nets,
    resistors: resisted.flatMap((r) => (on.has(r.key) ? [{ cable: r, on: on.get(r.key)! }] : [])),
    pins: [...new Set(drawn.map((d) => d.cable.to))].flatMap((p) => pinAt.get(p) ?? []),
    pitch,
  };
}
