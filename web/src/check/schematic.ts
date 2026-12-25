// Turns a circuit (with the layout read from the image) into a clean schematic drawing:
// part symbols where they sat in the image, supply pins as +V / ground marks, and every
// other net drawn as straight wires along a minimum spanning tree of its pins. Chips drawn
// gate by gate keep their gates; the pins that belong to no gate go in a box underneath.
// Units are schematic units: one grid step = 10.

import { leftOpen, SAME_ENDS } from '../../../core/src/circuit.ts';
import type { Circuit, Part, SchematicLayout } from '../../../core/src/circuit.ts';
import { namesOf } from '../../../core/src/called.ts';
import type { Names } from '../../../core/src/called.ts';
import { inUnit, roleOf } from '../../../core/src/chip-units.ts';
import { symbolOf } from '../../../core/src/devices.ts';
import type { DeviceSymbol } from '../../../core/src/devices.ts';
import { labelOn } from '../../../core/src/catalog.ts';
import type { Catalog, CatalogEntry, Gate } from '../../../core/src/catalog.ts';
import { firstPlaces, legReach, legsOf, onGrid, sideCounts, straighten, wiresOf } from '../../../core/src/places.ts';
import type { Piece } from '../../../core/src/places.ts';
import { seenAll, seenAt } from './seen.ts';

export interface Pt {
  x: number;
  y: number;
}

type Side = 'left' | 'right' | 'top' | 'bottom';
const SIDE_OUT: Record<Side, Pt> = { left: { x: -1, y: 0 }, right: { x: 1, y: 0 }, top: { x: 0, y: -1 }, bottom: { x: 0, y: 1 } };

export interface Box {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface PinGeo {
  id: string; // "R1.1", "U1.VCC"
  at: Pt; // end of the pin, where wires attach
  out: Pt; // unit direction pointing away from the body
  name: string;
  number?: number;
}

export interface PartGeo {
  key: string;
  part: Part;
  name: string; // "R1", "U1A"
  value?: string;
  x: number;
  y: number;
  rot: number;
  pins: PinGeo[];
  box: Box;
  // Chips only: the symbol's box (unrotated, centred on x, y) and pins per side, and where its
  // name and value are written (chipLabels).
  chip?: { w: number; h: number; sides: Partial<Record<Side, PinGeo[]>> };
  labels?: { name: Label; value?: Label };
  gate?: Gate;
  symbol?: DeviceSymbol;
  mirror?: boolean;
  // For a part that works either way round with legs that look alike: whether it is drawn the
  // other way round from how it was placed (untangle).
  swapped?: boolean;
}

// Where a piece of text is written: its baseline, and the end it starts from.
export interface Label {
  x: number;
  y: number;
  anchor: 'start' | 'middle' | 'end';
}

// About how wide a letter is, in schematic units, in each kind of text (the sizes in styles.css).
const PIN_LETTER = 5.2; // .sch-pin, 8.5px mono
const NUMBER_LETTER = 4.6; // .sch-num, 8px
const NAME_LETTER = 6.6; // .sch-ref, 11px
const VALUE_LETTER = 7.3; // .sch-value, 12px mono

// Each kind of text: how wide a letter is, how high the letters stand above the line they are
// written on, and how far below it they go (a value is underlined, 3px under its line), as a browser
// draws them: a little wider than the letters alone.
const TEXT = {
  name: { letter: 6.9, up: 8, down: 1.5 },
  value: { letter: 7.4, up: 8.6, down: 4 },
  pin: { letter: 5.5, up: 6.2, down: 1.5 },
  num: { letter: 5, up: 5.8, down: 1 },
  terminal: { letter: 7.4, up: 8.6, down: 2.5 }, // .sch-terminal, 12px mono, bold
  supply: { letter: 6.1, up: 7.2, down: 1.5 }, // .sch-supply, 10px mono
} as const;
export type TextKind = keyof typeof TEXT;

// What a piece of text written at `l` takes up.
function textBox(text: string, l: Label, kind: TextKind): Box {
  const { letter, up, down } = TEXT[kind];
  const wide = text.length * letter;
  const from = l.anchor === 'start' ? l.x : l.anchor === 'end' ? l.x - wide : l.x - wide / 2;
  return { minX: from, maxX: from + wide, minY: l.y - up, maxY: l.y + down };
}

// A long name printed at a wire goes on lines of at most NAME_LINE letters, word by word, so that it
// doesn't make the drawing much wider than the circuit.
const NAME_LINE = 16;
const nameLines = (name: string): string[] =>
  name.length <= NAME_LINE
    ? [name]
    : name.split(' ').reduce<string[]>((all, word) => {
        const last = all.at(-1);
        if (last !== undefined && last.length + 1 + word.length <= NAME_LINE) all[all.length - 1] = `${last} ${word}`;
        else all.push(word);
        return all;
      }, []);

// Names printed at a wire, at the end of a short stub, a long one on more than one line.
export interface TerminalMark {
  pin: string;
  names: string[];
  points: [Pt, Pt];
  out: Pt;
  // At the end of a stub going up or down, the names are written beside the end, to the right (1)
  // or the left (-1), instead of past it.
  beside?: 1 | -1;
}

export interface Wire {
  net: string;
  pins: [string, string]; // the two pins this wire joins
  points: Pt[];
  doubt?: number; // index into circuit.doubts
}

export interface SupplyMark {
  pin: string;
  at: Pt;
  kind: 'pos' | 'gnd' | 'neg';
  label: string;
  dir: 1 | -1; // drawn downwards or upwards from the pin
  side?: 1 | -1; // drawn sideways instead, to the right or left
}

// Room around what is drawn, in the view of a drawing.
export const VIEW_MARGIN = 50;

export interface Drawing {
  parts: PartGeo[];
  pins: PinGeo[];
  wires: Wire[];
  dots: Pt[];
  supplies: SupplyMark[];
  terminals: TerminalMark[];
  // The ends of the legs left open.
  open: Pt[];
  view: Box;
  // All that is drawn, roughly, with no room around it: the parts, their legs and labels, the wires,
  // the marks and the names. What shape the drawing is.
  ink: Box;
}

// Pin layout of two-legged symbols, drawn along +x before rotation.
const TWO_PIN: Record<string, { names: [string, string]; half: number; body: Box }> = {
  resistor: { names: ['1', '2'], half: legReach('resistor'), body: { minX: -20, maxX: 20, minY: -8, maxY: 8 } },
  capacitor: { names: ['1', '2'], half: legReach('capacitor'), body: { minX: -5, maxX: 5, minY: -12, maxY: 12 } },
  'capacitor-polarized': { names: ['+', '-'], half: legReach('capacitor-polarized'), body: { minX: -8, maxX: 5, minY: -12, maxY: 12 } },
  inductor: { names: ['1', '2'], half: legReach('inductor'), body: { minX: -20, maxX: 20, minY: -7, maxY: 4 } },
  photoresistor: { names: ['1', '2'], half: legReach('photoresistor'), body: { minX: -20, maxX: 20, minY: -18, maxY: 8 } },
  thermistor: { names: ['1', '2'], half: legReach('thermistor'), body: { minX: -20, maxX: 20, minY: -14, maxY: 14 } },
  led: { names: ['A', 'K'], half: legReach('led'), body: { minX: -9, maxX: 9, minY: -10, maxY: 10 } },
  diode: { names: ['A', 'K'], half: legReach('diode'), body: { minX: -9, maxX: 9, minY: -10, maxY: 10 } },
  zener: { names: ['A', 'K'], half: legReach('zener'), body: { minX: -9, maxX: 13, minY: -13, maxY: 13 } },
  diac: { names: ['1', '2'], half: legReach('diac'), body: { minX: -7, maxX: 7, minY: -13, maxY: 13 } },
  photodiode: { names: ['A', 'K'], half: legReach('photodiode'), body: { minX: -9, maxX: 15, minY: -22, maxY: 10 } },
  phototransistor: { names: ['C', 'E'], half: legReach('phototransistor'), body: { minX: -12, maxX: 12, minY: -10, maxY: 24 } },
  microphone: { names: ['+', '-'], half: legReach('microphone'), body: { minX: -17, maxX: 11, minY: -12, maxY: 12 } },
  battery: { names: ['+', '-'], half: legReach('battery'), body: { minX: -12, maxX: 4, minY: -19, maxY: 12 } },
  lamp: { names: ['1', '2'], half: legReach('lamp'), body: { minX: -10, maxX: 10, minY: -10, maxY: 10 } },
};

const rotate = (p: Pt, rot: number): Pt => {
  switch (((rot % 360) + 360) % 360) {
    case 90:
      return { x: -p.y, y: p.x };
    case 180:
      return { x: -p.x, y: -p.y };
    case 270:
      return { x: p.y, y: -p.x };
    default:
      return { x: p.x, y: p.y };
  }
};

const boxOf = (pts: Pt[]): Box => ({
  minX: Math.min(...pts.map((p) => p.x)),
  maxX: Math.max(...pts.map((p) => p.x)),
  minY: Math.min(...pts.map((p) => p.y)),
  maxY: Math.max(...pts.map((p) => p.y)),
});

// Where pins go along one side of a chip, in order and `gap` apart: each as near as it can be to
// the stretch it aims at, and the rest near the middle. Offsets from the middle, on the grid, at
// most `reach` out unless there are too many pins for that.
export function spaced(aims: (readonly [number, number] | undefined)[], gap: number, [from, to]: readonly [number, number]): number[] {
  const n = aims.length;
  if (!n) return [];
  // Room for them all, whatever is in the way.
  const short = Math.max(0, (n - 1) * gap - (to - from));
  const [lo, hi] = [from - Math.ceil(short / 20) * 10, to + Math.ceil(short / 20) * 10];
  const spots: number[] = [];
  for (let c = Math.ceil(lo / 10) * 10; c <= hi; c += 10) spots.push(c);
  const cost = (i: number, c: number) => {
    const a = aims[i];
    // Near the middle, evenly about it where nothing says otherwise.
    return (a ? Math.max(0, a[0] - c, c - a[1]) : 0) + 1e-4 * c * c;
  };
  const step = gap / 10;
  let best = spots.map((c) => cost(0, c));
  // For each pin after the first, the best spot of the one before it at or before each spot.
  const back: number[][] = [];
  for (let i = 1; i < n; i++) {
    const at: number[] = [];
    best.forEach((v, k) => (at[k] = k > 0 && best[at[k - 1]] <= v ? at[k - 1] : k));
    back.push(at);
    best = spots.map((c, k) => (k >= step ? best[at[k - step]] + cost(i, c) : Infinity));
  }
  let k = best.indexOf(Math.min(...best));
  const out = [spots[k]];
  for (let i = n - 1; i > 0; i--) {
    k = back[i - 1][k - step];
    out.unshift(spots[k]);
  }
  return out;
}

// Where the pins of a chip drawn as in a photo aim (photoChip): for each pin, a stretch along its
// side, and what was around the chip there, both from its middle.
interface Aims {
  at: Readonly<Record<string, readonly [number, number]>>;
  around: Box[];
}

// A chip, or what is left of it, as a box with its pins around it. With `aims`, each pin goes as near
// as it can to where it aims, and the box grows to hold them, but not into what was around it.
function chipGeometry(part: Part, entry: CatalogEntry | undefined, place: Pt, given: Partial<Record<Side, string[]>>, show: (pin: string) => boolean, min: { w: number; h: number }, aims?: Aims): PartGeo {
  const names = entry?.pins.filter((p) => p.type !== 'nc' && show(p.name)).map((p) => p.name) ?? [];
  // A module's pins have labels, and no numbers.
  // They are drawn as the student's board has them.
  // Two wires that are alike by the names a schematic gives them.
  const shown = (n: string) => (entry?.module && entry.module.wires !== 'alike' ? labelOn(entry, n, part.labels) : n);
  const numberOf = (n: string) => (entry?.module ? undefined : entry?.pins.find((p) => p.name === n)?.number);
  // Pins the layout doesn't place go by type: supplies up, ground down, inputs left, outputs right.
  const sides: Record<Side, string[]> = { left: [...(given.left ?? [])], right: [...(given.right ?? [])], top: [...(given.top ?? [])], bottom: [...(given.bottom ?? [])] };
  const placed = new Set(Object.values(sides).flat());
  // A controller board is drawn as Arduino symbols are: digital pins right, in order, the analog
  // ones and the rest left. An ESP32's GPIO2 and a Pico's GP2 count as digital pins.
  const board = entry?.family === 'controller';
  const digital = (name: string) => /^(?:D|GP|GPIO)\d+$/.test(name);
  for (const p of entry?.pins ?? []) {
    if (p.type === 'nc' || placed.has(p.name)) continue;
    const side: Side = p.type === 'supply' ? 'top' : p.type === 'ground' || p.type === 'negative-supply' ? 'bottom' : board ? (digital(p.name) ? 'right' : 'left') : p.type === 'output' ? 'right' : 'left';
    sides[side].push(p.name);
  }
  const number = (name: string) => Number(name.replace(/^\D+/, ''));
  if (board && !given.right) sides.right.sort((a, b) => number(a) - number(b));
  for (const side of ['left', 'right', 'top', 'bottom'] as const) sides[side] = sides[side].filter((n) => names.includes(n));
  // As Altium and KiCad draw one: every pin's name inside the box, the names on the left and on the
  // right with room between them, those at the top and bottom side by side; the chip's name and
  // value go outside (chipLabels). Pins stay on the grid: the box is a whole number of 20s.
  const wide = (list: string[]) => Math.max(0, ...list.map((n) => shown(n).length)) * PIN_LETTER;
  const apart = Math.max(40, Math.ceil((wide([...sides.top, ...sides.bottom]) + 10) / 20) * 20);
  const twenties = (n: number) => Math.ceil(n / 20) * 20;
  const w = Math.max(min.w, twenties(Math.max(Math.max(sides.top.length, sides.bottom.length) * apart + 40, 12 + wide(sides.left) + 16 + wide(sides.right))));
  let h = Math.max(min.h, Math.max(sides.left.length, sides.right.length) * 20 + 20);
  // A name at the top or bottom keeps clear of the side names in the row nearest it, or the box
  // grows a row.
  const meetsRow = (band: 'top' | 'bottom') =>
    sides[band].some((n, i) => {
      const x = (i - (sides[band].length - 1) / 2) * apart;
      const half = (shown(n).length * PIN_LETTER) / 2 + 4;
      const [from, to] = [x - half, x + half];
      return (['left', 'right'] as const).some((side) => {
        const list = sides[side];
        const row = list.length ? shown(band === 'top' ? list[0] : list.at(-1)!) : undefined;
        if (row === undefined || h / 2 - ((list.length - 1) / 2) * 20 >= 24) return false;
        const [a, b] = side === 'left' ? [-w / 2 + 6, -w / 2 + 6 + row.length * PIN_LETTER] : [w / 2 - 6 - row.length * PIN_LETTER, w / 2 - 6];
        return a < to && b > from;
      });
    });
  // Offsets of the pins along each side, and the edges of the box, from `place`.
  const offsets = {} as Record<Side, number[]>;
  const edge = { left: 0, right: 0, top: 0, bottom: 0 };
  if (!aims) {
    if (meetsRow('top') || meetsRow('bottom')) h += 20;
    for (const side of ['left', 'right', 'top', 'bottom'] as const) offsets[side] = sides[side].map((_, i) => (i - (sides[side].length - 1) / 2) * (side === 'top' || side === 'bottom' ? 40 : 20));
    Object.assign(edge, { left: -w / 2, right: w / 2, top: -h / 2, bottom: h / 2 });
  } else {
    // How far each edge may go: a leg's length and a step short of what was beside it, above or below
    // it, and never past CHIP_REACH; never in from the box it would have anyway.
    const free = (side: Side, band: readonly [number, number]) => {
      const out = SIDE_OUT[side];
      const most = Math.min(
        CHIP_REACH,
        ...aims.around.flatMap((b) => {
          const [lo, hi] = out.x !== 0 ? [b.minY, b.maxY] : [b.minX, b.maxX];
          const near = out.x < 0 ? -b.maxX : out.x > 0 ? b.minX : out.y < 0 ? -b.maxY : b.minY;
          return lo < band[1] && hi > band[0] && near > 0 ? [Math.floor((near - 30) / 10) * 10] : [];
        }),
      );
      const least = out.x !== 0 ? w / 2 : h / 2;
      return Math.max(least, most);
    };
    const top = free('top', [-w / 2 - 20, w / 2 + 20]);
    const bottom = free('bottom', [-w / 2 - 20, w / 2 + 20]);
    const left = free('left', [-top - 20, bottom + 20]);
    const right = free('right', [-top - 20, bottom + 20]);
    for (const side of ['left', 'right'] as const) offsets[side] = spaced(sides[side].map((n) => aims.at[n]), 20, [-top + 20, bottom - 20]);
    for (const side of ['top', 'bottom'] as const) offsets[side] = spaced(sides[side].map((n) => aims.at[n]), apart, [-left + apart / 2 + 10, right - apart / 2 - 10]);
    const upright = [...offsets.left, ...offsets.right];
    const flat = [...offsets.top, ...offsets.bottom];
    Object.assign(edge, {
      left: Math.min(-w / 2, ...flat.map((x) => x - apart / 2 - 10)),
      right: Math.max(w / 2, ...flat.map((x) => x + apart / 2 + 10)),
      top: Math.min(-h / 2, ...upright.map((y) => y - 20)),
      bottom: Math.max(h / 2, ...upright.map((y) => y + 20)),
    });
    // A name at the top or bottom keeps clear of the side names in the row nearest it, or that edge
    // moves out a row.
    for (const band of ['top', 'bottom'] as const) {
      const clash = sides[band].some((n, i) => {
        const half = (shown(n).length * PIN_LETTER) / 2 + 4;
        const [from, to] = [offsets[band][i] - half, offsets[band][i] + half];
        return (['left', 'right'] as const).some((side) => {
          const ys = offsets[side];
          const k = band === 'top' ? 0 : ys.length - 1;
          if (!ys.length || Math.abs(ys[k] - edge[band]) >= 24) return false;
          const row = shown(sides[side][k]);
          const [a, b] = side === 'left' ? [edge.left + 6, edge.left + 6 + row.length * PIN_LETTER] : [edge.right - 6 - row.length * PIN_LETTER, edge.right - 6];
          return a < to && b > from;
        });
      });
      // Not into what was around the chip, though.
      if (clash && Math.abs(edge[band]) + 20 <= (band === 'top' ? top : bottom)) edge[band] += band === 'top' ? -20 : 20;
    }
  }
  const chipSides: Partial<Record<Side, PinGeo[]>> = {};
  const pins: PinGeo[] = [];
  for (const side of ['left', 'right', 'top', 'bottom'] as const) {
    chipSides[side] = sides[side].map((name, i) => {
      const offset = offsets[side][i];
      const local = side === 'left' || side === 'right' ? { x: edge[side] + SIDE_OUT[side].x * 20, y: offset } : { x: offset, y: edge[side] + SIDE_OUT[side].y * 20 };
      const pin: PinGeo = { id: `${part.ref}.${name}`, at: { x: place.x + local.x, y: place.y + local.y }, out: SIDE_OUT[side], name: shown(name), number: numberOf(name) };
      pins.push(pin);
      return pin;
    });
  }
  return {
    key: part.ref,
    part,
    name: part.ref,
    value: part.part,
    x: place.x,
    y: place.y,
    rot: 0,
    pins,
    box: { minX: place.x + edge.left, maxX: place.x + edge.right, minY: place.y + edge.top, maxY: place.y + edge.bottom },
    chip: { w: edge.right - edge.left, h: edge.bottom - edge.top, sides: chipSides },
  };
}

// How far from its middle a pin of a chip drawn as in a photo may go to meet its wire.
const CHIP_REACH = 150;
// How near the middle of a chip a part must have been in the photo for a pin wired to it to go on
// the side facing it.
const BESIDE_CHIP = 200;

// A chip's name above its box and its value below, at the left corner as on most schematics. Where a
// pin and its number are in the way it moves to the right corner, or to the other side, or a line
// further out; with pins all round, as on a controller board, into the middle of the box.
function chipLabels(g: PartGeo): NonNullable<PartGeo['labels']> {
  const { box } = g;
  const sides = g.chip!.sides;
  // What the pins at the top and bottom take up: the leg, its number beside it and the mark at its end.
  const legs = (side: 'top' | 'bottom') => (sides[side] ?? []).map((p) => [p.at.x - 14, p.at.x + Math.max(14, 8 + String(p.number ?? '').length * NUMBER_LETTER)] as const);
  const rows = [
    { side: 'top' as const, y: box.minY - 5 },
    { side: 'bottom' as const, y: box.maxY + 14 },
    { side: 'top' as const, y: box.minY - 19 },
    { side: 'bottom' as const, y: box.maxY + 28 },
  ];
  const taken: { y: number; from: number; to: number }[] = [];
  const place = (length: number, order: number[]): Label | undefined => {
    for (const r of order.map((i) => rows[i])) {
      for (const anchor of ['start', 'end'] as const) {
        const [from, to] = anchor === 'start' ? [box.minX, box.minX + length] : [box.maxX - length, box.maxX];
        if (legs(r.side).some(([a, b]) => a < to && b > from)) continue;
        if (taken.some((t) => t.y === r.y && t.from < to && t.to > from)) continue;
        taken.push({ y: r.y, from, to });
        return { x: anchor === 'start' ? box.minX : box.maxX, y: r.y, anchor };
      }
    }
    return undefined;
  };
  const name = place(g.name.length * NAME_LETTER, [0, 1, 2, 3]);
  const value = g.value ? place(g.value.length * VALUE_LETTER, [1, 0, 3, 2]) : undefined;
  if (name && (value || !g.value)) return { name, value };
  // Inside, between the names on the left and on the right and those at the top and bottom.
  const names = (side: Side) => Math.max(0, ...(sides[side] ?? []).map((p) => p.name.length)) * PIN_LETTER;
  const x = (box.minX + 12 + names('left') + box.maxX - 12 - names('right')) / 2;
  const y = (box.minY + (sides.top?.length ? 16 : 0) + box.maxY - (sides.bottom?.length ? 16 : 0)) / 2;
  const middle = (dy: number): Label => ({ x, y: y + dy, anchor: 'middle' });
  return name ? { name, value: middle(4) } : { name: middle(-4), value: g.value ? middle(10) : undefined };
}

// Legs of the parts with a symbol of their own, before rotation.
const leg = (x: number, y: number, ox: number, oy: number) => ({ at: { x, y }, out: { x: ox, y: oy } });
const ROUND = { minX: -18, maxX: 20, minY: -18, maxY: 18 };
const DEVICE: Record<Exclude<DeviceSymbol, 'display'>, { pins: Record<string, { at: Pt; out: Pt }>; body: Box }> = {
  npn: { pins: { B: leg(-30, 0, -1, 0), C: leg(10, -30, 0, -1), E: leg(10, 30, 0, 1) }, body: ROUND },
  // Drawn with its emitter up, towards plus.
  pnp: { pins: { B: leg(-30, 0, -1, 0), E: leg(10, -30, 0, -1), C: leg(10, 30, 0, 1) }, body: ROUND },
  // The same for the others: source down, or up for a P-channel one.
  nmos: { pins: { G: leg(-30, 0, -1, 0), D: leg(10, -30, 0, -1), S: leg(10, 30, 0, 1) }, body: ROUND },
  pmos: { pins: { G: leg(-30, 0, -1, 0), S: leg(10, -30, 0, -1), D: leg(10, 30, 0, 1) }, body: ROUND },
  // The gate of a JFET is drawn nearer to its source.
  njf: { pins: { G: leg(-30, 10, -1, 0), D: leg(10, -30, 0, -1), S: leg(10, 30, 0, 1) }, body: ROUND },
  pjf: { pins: { G: leg(-30, -10, -1, 0), S: leg(10, -30, 0, -1), D: leg(10, 30, 0, 1) }, body: ROUND },
  potentiometer: { pins: { 1: leg(-30, 0, -1, 0), 3: leg(30, 0, 1, 0), W: leg(0, 30, 0, 1) }, body: { minX: -20, maxX: 20, minY: -8, maxY: 8 } },
  button: { pins: { 1: leg(-30, 0, -1, 0), 3: leg(30, 0, 1, 0), 2: leg(-30, 10, -1, 0), 4: leg(30, 10, 1, 0) }, body: { minX: -16, maxX: 16, minY: -16, maxY: 5 } },
  switch: { pins: { COM: leg(-30, 0, -1, 0), 1: leg(30, -10, 1, 0), 3: leg(30, 10, 1, 0) }, body: { minX: -16, maxX: 18, minY: -14, maxY: 14 } },
  buzzer: { pins: { '+': leg(-30, -10, -1, 0), '-': leg(-30, 10, -1, 0) }, body: { minX: -14, maxX: 14, minY: -18, maxY: 18 } },
  speaker: { pins: { 1: leg(-30, -10, -1, 0), 2: leg(-30, 10, -1, 0) }, body: { minX: -10, maxX: 16, minY: -22, maxY: 22 } },
  // Anode up, towards plus, the gate beside the cathode.
  scr: { pins: { A: leg(0, -30, 0, -1), K: leg(0, 30, 0, 1), G: leg(-30, 20, -1, 0) }, body: { minX: -12, maxX: 12, minY: -10, maxY: 12 } },
  // MT2 up, the gate beside MT1.
  triac: { pins: { MT2: leg(0, -30, 0, -1), MT1: leg(0, 30, 0, 1), G: leg(-30, 20, -1, 0) }, body: { minX: -13, maxX: 13, minY: -10, maxY: 12 } },
  // Like an SCR, with the gate on the anode side.
  put: { pins: { A: leg(0, -30, 0, -1), K: leg(0, 30, 0, 1), G: leg(-30, -20, -1, 0) }, body: { minX: -12, maxX: 12, minY: -12, maxY: 10 } },
  // Base 2 up, towards plus; the emitter comes in from the side.
  ujt: { pins: { E: leg(-30, 10, -1, 0), B2: leg(10, -30, 0, -1), B1: leg(10, 30, 0, 1) }, body: ROUND },
  // The coil on the left; each pole's moving contact down, the contacts it switches between up.
  relay: {
    pins: {
      COIL1: leg(-30, -30, 0, -1),
      COIL2: leg(-30, 30, 0, 1),
      NC1: leg(-10, -30, 0, -1),
      NO1: leg(10, -30, 0, -1),
      COM1: leg(0, 30, 0, 1),
      NC2: leg(20, -30, 0, -1),
      NO2: leg(40, -30, 0, -1),
      COM2: leg(30, 30, 0, 1),
    },
    body: { minX: -36, maxX: 44, minY: -14, maxY: 14 },
  },
};

// Parts that only their part number tells apart, drawn with it beside them.
export const byPartNumber = (symbol: DeviceSymbol | undefined): boolean => !!symbol && /^(npn|pnp|[np]mos|[np]jf|scr|triac|put|ujt|relay)$/.test(symbol);

// Such a part is drawn the way its legs point at their wires: turned as it was read, unless
// another way is clearly better, and mirrored if need be. One that the student placed stays
// turned as it is. A speaker's two legs are alike and it looks the same mirrored, so it may be
// mirrored as well, when `swap` says so (see untangle). A transistor read from a photo (`photo`)
// turned right round still lies the way it was read, flat or upright, and the reading doesn't say
// which side its base was drawn on: its wires decide that more freely.
function deviceGeometry(circuit: Circuit, part: Part, symbol: Exclude<DeviceSymbol, 'display'>, place: { x: number; y: number; rot?: number }, whereIs: (pin: string) => Pt | undefined, drawn: boolean, swap = false, photo = false): PartGeo {
  const def = DEVICE[symbol];
  const read = place.rot ?? 0;
  const wired = new Set([...circuit.nets.flatMap((n) => n.pins), ...(circuit.terminals ?? []).map((t) => t.pin)]);
  // A button's second leg on each side is only drawn when it has a wire. So is the second way of
  // a switch, unless it is there to be wired.
  // So is a relay's second pole.
  const always = (name: string) =>
    symbol === 'button' ? name === '1' || name === '3' : symbol === 'relay' ? drawn || !/^(COM|NC|NO)2$/.test(name) : symbol !== 'switch' || drawn || name !== '3';
  const names = Object.keys(def.pins).filter((name) => always(name) || wired.has(`${part.ref}.${name}`));
  const others = Object.entries(circuit.layout?.parts ?? {}).filter(([ref]) => ref !== part.ref).map(([, at]) => at);
  const point = (p: Pt, rot: number, mirror: boolean) => rotate({ x: p.x, y: mirror ? -p.y : p.y }, rot);

  const cost = (rot: number, mirror: boolean) => {
    let c = rot === read ? 0 : (rot - read + 360) % 360 === 180 ? (photo && /^(npn|pnp|[np]mos|[np]jf)$/.test(symbol) ? 10 : 50) : 110;
    if (mirror) c += 4;
    for (const name of names) {
      const pin = `${part.ref}.${name}`;
      const local = point(def.pins[name].at, rot, mirror);
      const out = point(def.pins[name].out, rot, mirror);
      const at = { x: place.x + local.x, y: place.y + local.y };
      const net = circuit.nets.find((n) => n.pins.includes(pin));
      const supply = circuit.supplies.find((x) => x.net === net?.name);
      if (supply) {
        // Towards plus is up, towards ground is down; so is a plus pin above a ground pin.
        const up = out.y * 30 + local.y * 0.3;
        c += supply.volts > 0 ? up : -up;
        continue;
      }
      const ends = net?.pins.filter((x) => !x.startsWith(`${part.ref}.`)).flatMap((x) => whereIs(x) ?? []) ?? [];
      if (ends.length) c += Math.min(...ends.map((e) => Math.abs(e.x - at.x) + Math.abs(e.y - at.y)));
      // A name at the end of a wire wants room on that side.
      if (circuit.terminals?.some((t) => t.pin === pin)) {
        const spot = { x: at.x + out.x * 70, y: at.y + out.y * 40 };
        if (others.some((o) => Math.abs(o.x - spot.x) < 90 && Math.abs(o.y - spot.y) < 50)) c += 80;
      }
    }
    return c;
  };
  let best = { rot: read, mirror: false, c: cost(read, false) };
  for (const turn of drawn ? [0] : [0, 90, 180, 270]) {
    for (const mirror of drawn ? [false] : [false, true]) {
      const c = cost((read + turn) % 360, mirror);
      if (c < best.c - 1e-9) best = { rot: (read + turn) % 360, mirror, c };
    }
  }

  const at = (p: Pt) => ({ x: place.x + p.x, y: place.y + p.y });
  const end = (name: string) => at(point(def.pins[name].at, best.rot, best.mirror));
  const swapped = symbol === 'speaker' ? swap : undefined;
  if (swapped) best = { ...best, mirror: !best.mirror };
  const pins = names.map((name): PinGeo => ({ id: `${part.ref}.${name}`, at: end(name), out: point(def.pins[name].out, best.rot, best.mirror), name }));
  const b = def.body;
  const corners = [b.minX, b.maxX].flatMap((x) => [b.minY, b.maxY].map((y) => at(point({ x, y }, best.rot, best.mirror))));
  const value = byPartNumber(symbol) ? part.part : symbol === 'potentiometer' ? part.value : undefined;
  return { key: part.ref, part, name: part.ref, value, x: place.x, y: place.y, rot: best.rot, mirror: best.mirror, pins, box: boxOf(corners), symbol, swapped };
}

// What a supply mark covers, as Supply in Schematic.tsx draws it: its stem, its bars and its label.
export function markBoxes(s: SupplyMark): Box[] {
  const { x, y } = s.at;
  const wide = s.label.length * 6;
  const span = (x1: number, y1: number, x2: number, y2: number) => boxOf([{ x: x1, y: y1 }, { x: x2, y: y2 }]);
  if (s.side) {
    const m = s.side;
    const stem = span(x, y - 1.5, x + 10 * m, y + 1.5);
    if (s.kind === 'gnd') return [stem, span(x + 10 * m, y - 9, x + 18 * m, y + 9)];
    return [stem, span(x + 9 * m, y - 8, x + 11 * m, y + 8), span(x + 14 * m, y - 4.5, x + (14 + wide) * m, y + 4.5)];
  }
  const d = s.dir;
  const stem = span(x - 1.5, y, x + 1.5, y + 10 * d);
  if (s.kind === 'gnd') return [stem, span(x - 9, y + 10 * d, x + 9, y + 18 * d)];
  const base = y + (d < 0 ? -15 : 24);
  return [stem, span(x - 8, y + 9 * d, x + 8, y + 11 * d), span(x - wide / 2, base - 8, x + wide / 2, base + 1)];
}

// A pin's leg, and the start of the wire that leaves it.
export const legBox = (p: PinGeo): Box => {
  const box = boxOf([{ x: p.at.x - p.out.x * 10, y: p.at.y - p.out.y * 10 }, { x: p.at.x + p.out.x * 6, y: p.at.y + p.out.y * 6 }]);
  return { minX: box.minX - 1.5, maxX: box.maxX + 1.5, minY: box.minY - 1.5, maxY: box.maxY + 1.5 };
};

// Two boxes closer than a line's width apart.
export const meets = (a: Box, b: Box, gap = 1.5): boolean => a.maxX > b.minX - gap && a.minX < b.maxX + gap && a.maxY > b.minY - gap && a.minY < b.maxY + gap;

const isPower = (type: string) => type === 'supply' || type === 'ground' || type === 'negative-supply';

// A gate or op-amp: inputs on the left, output on the right, before rotation.
export const GATE_REACH = 40;
const letter = (unit: number) => String.fromCharCode(64 + unit);

type GatePin = { name: string; type: string; number?: number; unit?: number; optional?: true };

// What is known of a gate whose chip isn't in the catalog: the ends that have wires.
function readPins(circuit: Circuit, ref: string): GatePin[] {
  const ids = [...circuit.nets.flatMap((n) => n.pins), ...(circuit.terminals ?? []).map((t) => t.pin)].filter((id) => id.startsWith(`${ref}.`));
  return [...new Set(ids)].map((id) => id.slice(ref.length + 1)).map((name) => ({ name, type: name === 'OUT' ? 'output' : name.startsWith('IN') ? 'input' : /^(V\+|VCC\+?|VDD)$/.test(name) ? 'supply' : /^(V-|VCC-|VEE|VSS|GND)$/.test(name) ? 'negative-supply' : 'input' }));
}

// A chip that isn't in the catalog, as far as the circuit tells: the legs its wires (or the sides the
// reading kept) name, typed by name so chipGeometry puts them where a catalog chip would have them:
// supplies up, ground down, outputs right, inputs left. Legs whose name says nothing, such as bare
// numbers, go round as on the package: the first half down the left, the rest up the right.
// `named`: the sides the names say, which hold even where a photo would put a leg elsewhere, as
// a regulator's do.
function readChip(circuit: Circuit, ref: string): { entry: CatalogEntry; named: Partial<Record<Side, string[]>> } {
  const read = circuit.layout?.sides?.[ref] ?? {};
  const wired = [...circuit.nets.flatMap((n) => n.pins), ...(circuit.terminals ?? []).map((t) => t.pin)].filter((id) => id.startsWith(`${ref}.`)).map((id) => id.slice(ref.length + 1));
  const names = [...new Set([...wired, ...Object.values(read).flat()])].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const typeOf = (name: string) =>
    /^(V\+|VCC|VDD|VS\+?|VBAT|VPP)$/i.test(name)
      ? 'supply'
      : /^(GND|[AD]GND|PGND|VSS|0V|ADJ|ADJUST)$/i.test(name)
        ? 'ground'
        : /^(V-|VEE|VS-)$/i.test(name)
          ? 'negative-supply'
          : /^(OUT\w*|\w*OUT|VO|Q\d*|~?Q|Y\d*|TXD?|DO)$/i.test(name)
            ? 'output'
            : /^(IN\w*|\w*IN|VI|[+-]IN\w*|RXD?|DI|EN|CLK)$/i.test(name)
              ? 'input'
              : undefined;
  const told = new Set(Object.values(read).flat());
  const plain = names.filter((n) => !told.has(n) && !typeOf(n));
  const half = Math.ceil(plain.length / 2);
  const pins = [
    ...names.filter((n) => told.has(n) || typeOf(n)).map((name) => ({ name, type: typeOf(name) ?? 'input' })),
    ...plain.slice(0, half).map((name) => ({ name, type: 'input' })),
    ...plain.slice(half).reverse().map((name) => ({ name, type: 'output' })),
  ];
  const named: Partial<Record<Side, string[]>> = {};
  for (const name of names.filter((n) => !told.has(n))) {
    const type = typeOf(name);
    if (!type) continue;
    const side: Side = type === 'supply' ? 'top' : type === 'output' ? 'right' : type === 'input' ? 'left' : 'bottom';
    (named[side] ??= []).push(name);
  }
  return { entry: { pins } as CatalogEntry, named };
}

function gateGeometry(circuit: Circuit, part: Part, all: GatePin[], drawn: NonNullable<NonNullable<SchematicLayout['units']>[string]>[number], meanY: (pin: string) => number): PartGeo {
  const several = all.some((p) => p.unit !== undefined);
  const mine = all.filter((p) => !p.optional && p.type !== 'nc' && !isPower(p.type) && (!several || p.unit === drawn.unit));
  const flat = drawn.rot === undefined || drawn.rot === 0 || drawn.rot === 180;
  // The input whose wire comes from higher up is drawn on top.
  const turned = drawn.rot === 180 ? -1 : 1;
  const inputs = mine.filter((p) => p.type === 'input').sort((p, q) => Number(p.name.endsWith('+')) - Number(q.name.endsWith('+')) || p.name.localeCompare(q.name));
  if (flat) inputs.sort((p, q) => turned * (meanY(`${part.ref}.${p.name}`) - meanY(`${part.ref}.${q.name}`)));
  const outputs = mine.filter((p) => p.type === 'output');
  const rot = drawn.rot ?? 0;
  const pin = (p: GatePin, local: Pt, out: Pt, turn = rot): PinGeo => {
    const at = rotate(local, turn);
    return { id: `${part.ref}.${p.name}`, at: { x: drawn.x + at.x, y: drawn.y + at.y }, out: rotate(out, turn), name: p.name, number: p.number };
  };
  const pins = [
    ...inputs.map((p, i) => pin(p, { x: -GATE_REACH, y: (i - (inputs.length - 1) / 2) * 20 }, { x: -1, y: 0 })),
    ...outputs.map((p) => pin(p, { x: GATE_REACH, y: 0 }, { x: 1, y: 0 })),
  ];
  // An op-amp that lies flat has its supply above and below.
  const first = Math.min(...(circuit.layout?.units?.[part.ref] ?? []).map((u) => u.unit));
  if (drawn.gate === 'opamp' && flat && drawn.unit === first) {
    for (const p of all) {
      if (p.type === 'supply') pins.push(pin(p, { x: 0, y: -GATE_REACH }, { x: 0, y: -1 }, 0));
      else if (isPower(p.type)) pins.push(pin(p, { x: 0, y: GATE_REACH }, { x: 0, y: 1 }, 0));
    }
  }
  const half = drawn.gate === 'opamp' ? { x: 24, y: 26 } : { x: 26, y: Math.max(18, inputs.length * 10 + 2) };
  const size = flat ? half : { x: half.y, y: half.x };
  return {
    key: `${part.ref}/${drawn.unit}`,
    part,
    name: several ? `${part.ref}${letter(drawn.unit)}` : part.ref,
    x: drawn.x,
    y: drawn.y,
    rot,
    pins,
    box: { minX: drawn.x - size.x, maxX: drawn.x + size.x, minY: drawn.y - size.y, maxY: drawn.y + size.y },
    gate: drawn.gate,
  };
}

// One flip-flop of a chip, drawn as a box of its own with its pins named as on any of them: J (or
// D), the clock and K on the left, Q and Q' on the right, set above and reset below.
function pieceGeometry(part: Part, entry: CatalogEntry, drawn: NonNullable<NonNullable<SchematicLayout['units']>[string]>[number]): PartGeo {
  const mine = entry.pins.filter((p) => p.unit === drawn.unit && p.type !== 'nc');
  const role = (p: CatalogEntry['pins'][number]) => roleOf(inUnit(p));
  const names = (list: CatalogEntry['pins']) => list.map((p) => p.name);
  const rank = (p: CatalogEntry['pins'][number]) => (role(p) === 'clock' ? 1 : /^K/.test(inUnit(p)) ? 2 : 0);
  const sides = {
    top: names(mine.filter((p) => role(p) === 'set')),
    bottom: names(mine.filter((p) => role(p) === 'reset')),
    left: names(mine.filter((p) => p.type === 'input' && role(p) !== 'set' && role(p) !== 'reset').sort((p, q) => rank(p) - rank(q))),
    right: names(mine.filter((p) => p.type === 'output').sort((p, q) => Number(inUnit(p).endsWith("'")) - Number(inUnit(q).endsWith("'")))),
  };
  const g = chipGeometry(part, { ...entry, pins: mine }, { x: drawn.x, y: drawn.y }, sides, () => true, { w: 80, h: 70 });
  for (const pin of g.pins) pin.name = inUnit(mine.find((p) => p.name === pin.name)!);
  return { ...g, key: `${part.ref}/${drawn.unit}`, name: `${part.ref}${letter(drawn.unit)}`, value: undefined };
}

// Where the rest of a pin's wire is, as far as the layout knows: up for a supply, down for ground.
function wireHeight(circuit: Circuit, catalog: Catalog): (pin: string) => number {
  const heightOf = (pin: string): number | undefined => {
    const dot = pin.indexOf('.');
    const ref = pin.slice(0, dot);
    const part = circuit.parts.find((p) => p.ref === ref);
    const unit = part?.part ? catalog.entry(part.part)?.pins.find((p) => p.name === pin.slice(dot + 1))?.unit : undefined;
    const drawn = circuit.layout?.units?.[ref];
    return drawn?.find((d) => d.unit === (unit ?? 1))?.y ?? circuit.layout?.parts[ref]?.y;
  };
  return (pin) => {
    const here = heightOf(pin) ?? 0;
    const net = circuit.nets.find((n) => n.pins.includes(pin));
    if (!net) return here;
    const supply = circuit.supplies.find((s) => s.net === net.name);
    if (supply) return here + (supply.volts > 0 ? -1 : 1);
    const others = net.pins.filter((p) => p !== pin).flatMap((p) => heightOf(p) ?? []);
    return others.length ? others.reduce((t, y) => t + y, 0) / others.length : here;
  };
}

// What is known of a circuit read from a photo: where each piece of it sat there, in schematic units
// as the layout first put it, whichever part has been moved since.
export interface Photo {
  // A ref, or "U1/2" for a piece of a chip drawn piece by piece.
  at: (key: string) => Pt | undefined;
  // About where the end of a leg was: the end of its part's symbol, turned as it was read, or for a
  // chip, whose legs aren't known yet, the middle of it (`end` false).
  leg: (pin: string) => { at: Pt; end: boolean } | undefined;
  // About what each part took up there, but for the part named.
  around: (ref: string) => Box[];
}

function photoOf(circuit: Circuit, catalog: Catalog): Photo | undefined {
  const layout = circuit.layout;
  const scale = layout?.scale;
  if (!layout?.seen || !scale || !Number.isFinite(scale.x) || !Number.isFinite(scale.y)) return undefined;
  // Where each piece was first put, as the reading laid it out (places.ts), from where it was seen.
  const first = new Map<string, Pt>();
  const pieces: (Piece & { key: string })[] = [];
  for (const part of circuit.parts) {
    const spots = seenAll(layout, part.ref);
    const units = layout.units?.[part.ref];
    if (units?.length) units.forEach((u, i) => spots[i] && pieces.push({ key: `${part.ref}/${u.unit}`, ...spots[i], room: u.gate ? 'gate' : 'chip' }));
    else if (spots.length) {
      const symbol = layout.symbols?.[part.ref];
      const rot = layout.parts[part.ref]?.rot;
      const room = symbol && symbol !== 'display' ? 'gate' : part.kind === 'ic' ? 'chip' : rot === 90 || rot === 270 ? 'upright' : 'flat';
      const entry = part.part ? catalog.entry(part.part) : undefined;
      const chip = room === 'chip' ? (entry ?? (symbol === 'display' ? undefined : readChip(circuit, part.ref).entry)) : undefined;
      pieces.push({ key: part.ref, ...spots[0], room, ...(chip ? { sides: sideCounts(chip.pins, layout.sides?.[part.ref], chip.family === 'controller') } : {}) });
    }
  }
  // As the reading lined them up (straighten); a file's are where the file has them.
  const legs = pieces.map((p) => {
    const part = p.key.includes('/') ? undefined : circuit.parts.find((x) => x.ref === p.key);
    return part && legsOf(part.ref, part.kind, layout.parts[part.ref]?.rot);
  });
  const placed = firstPlaces(pieces, scale).places;
  (layout.sheet ? placed : straighten(pieces, placed, legs, wiresOf(circuit.nets, circuit.supplies))).forEach((p, i) => first.set(pieces[i].key, p));
  const at = (key: string) => {
    const placed = first.get(key);
    if (placed) return placed;
    const s = seenAt(layout, key);
    return s && onGrid(s, scale);
  };
  const supplyOf = (pin: string) => {
    const net = circuit.nets.find((n) => n.pins.includes(pin));
    return circuit.supplies.find((s) => s.net === net?.name);
  };
  const symbolFor = (part: Part) => {
    const entry = part.part ? catalog.entry(part.part) : undefined;
    const symbol = layout.symbols?.[part.ref] ?? (entry && symbolOf(entry));
    return { entry, symbol: symbol === 'display' ? undefined : symbol };
  };
  const leg = (pin: string): { at: Pt; end: boolean } | undefined => {
    const dot = pin.indexOf('.');
    const [ref, name] = [pin.slice(0, dot), pin.slice(dot + 1)];
    const part = circuit.parts.find((p) => p.ref === ref);
    const centre = at(ref);
    if (!part || !centre) return undefined;
    const rot = layout.parts[ref]?.rot ?? 0;
    const end = (p: Pt) => ({ at: { x: centre.x + p.x, y: centre.y + p.y }, end: true });
    if (part.kind !== 'ic') {
      const def = TWO_PIN[part.kind];
      let i = def?.names.indexOf(name) ?? -1;
      if (!def || i < 0) return { at: centre, end: false };
      const ends = [rotate({ x: -def.half, y: 0 }, rot), rotate({ x: def.half, y: 0 }, rot)];
      // A part that works either way round is drawn with its leg on a supply towards it: plus up, the
      // others down (untangle), so this leg is at the other end.
      const other = SAME_ENDS.has(part.kind) && ends[0].y !== ends[1].y ? supplyOf(`${ref}.${def.names[1 - i]}`) : undefined;
      if (other) {
        const upper = ends[0].y < ends[1].y ? 0 : 1;
        i = other.volts > 0 ? 1 - upper : upper;
      }
      return end(ends[i]);
    }
    const { entry, symbol } = symbolFor(part);
    if (symbol) {
      const def = DEVICE[symbol].pins[name];
      return def ? end(rotate(def.at, rot)) : { at: centre, end: false };
    }
    const unit = entry?.pins.find((p) => p.name === name)?.unit;
    return { at: (unit !== undefined && layout.units?.[ref]?.length ? at(`${ref}/${unit}`) : undefined) ?? centre, end: false };
  };
  // What each part took up in the photo, roughly: its symbol where it sat, turned as it was read.
  let taken: { ref: string; box: Box }[] | undefined;
  const around = (ref: string) => {
    taken ??= circuit.parts.flatMap((part) => {
      const rot = layout.parts[part.ref]?.rot ?? 0;
      const near = (c: Pt | undefined, b: Box) => (c ? [{ ref: part.ref, box: boxOf([rotate({ x: b.minX, y: b.minY }, rot), rotate({ x: b.maxX, y: b.maxY }, rot)].map((p) => ({ x: c.x + p.x, y: c.y + p.y }))) }] : []);
      if (part.kind !== 'ic') {
        const def = TWO_PIN[part.kind];
        return def ? near(at(part.ref), { minX: -def.half, maxX: def.half, minY: def.body.minY, maxY: def.body.maxY }) : [];
      }
      const { symbol } = symbolFor(part);
      // Such a part may be drawn turned or mirrored any way (deviceGeometry): as far as it reaches
      // any way round.
      if (symbol) {
        const def = DEVICE[symbol];
        const reach = Math.max(...[...Object.values(def.pins).map((p) => p.at), { x: def.body.minX, y: def.body.minY }, { x: def.body.maxX, y: def.body.maxY }].map((p) => Math.max(Math.abs(p.x), Math.abs(p.y))));
        return near(at(part.ref), { minX: -reach, maxX: reach, minY: -reach, maxY: reach });
      }
      const units = layout.units?.[part.ref];
      if (units?.length) return units.flatMap((u) => near(at(`${part.ref}/${u.unit}`), { minX: -GATE_REACH, maxX: GATE_REACH, minY: -26, maxY: 26 }));
      return near(at(part.ref), { minX: -70, maxX: 70, minY: -40, maxY: 40 });
    });
    return taken.filter((t) => t.ref !== ref).map((t) => t.box);
  };
  return { at, leg, around };
}

// How a chip read from a photo is drawn: each pin on the side of the box that faces, in the photo,
// the nearest part its wire goes to, unless the reading said which side it was drawn on; a pin on
// a supply goes up, and on ground down, towards the line or mark it hangs from. The pins on a side go
// in the order of those parts, each aiming at where they are (offsets from the chip's middle), so
// that its wire can run straight. Pins with no wire go by type, as on any chip.
function photoChip(circuit: Circuit, part: Part, entry: CatalogEntry, given: Partial<Record<Side, string[]>>, photo: Photo): { sides: Partial<Record<Side, string[]>>; aims?: Aims } | undefined {
  const centre = photo.at(part.ref);
  if (!centre) return undefined;
  const found: Record<Side, { name: string; key: number }[]> = { left: [], right: [], top: [], bottom: [] };
  const aims: Record<string, [number, number]> = {};
  for (const p of entry.pins) {
    if (p.type === 'nc') continue;
    const net = circuit.nets.find((n) => n.pins.includes(`${part.ref}.${p.name}`));
    if (!net) continue;
    const supply = circuit.supplies.find((s) => s.net === net.name);
    const legs = supply ? [] : net.pins.filter((q) => !q.startsWith(`${part.ref}.`)).flatMap((q) => photo.leg(q) ?? []);
    const others = legs.map((l) => l.at);
    const far = (q: Pt) => Math.hypot(q.x - centre.x, q.y - centre.y);
    // A part far away says little about the side: its wire may come round from anywhere.
    const near = others.filter((q) => far(q) <= BESIDE_CHIP).reduce<Pt | undefined>((m, q) => (m && far(m) <= far(q) ? m : q), undefined);
    const told = (Object.keys(given) as Side[]).find((s) => given[s]?.includes(p.name));
    const side: Side | undefined =
      told ??
      (supply
        ? supply.volts > 0
          ? 'top'
          : 'bottom'
        : near
          ? Math.abs(near.x - centre.x) >= Math.abs(near.y - centre.y)
            ? near.x < centre.x
              ? 'left'
              : 'right'
            : near.y < centre.y
              ? 'top'
              : 'bottom'
          : // As any chip has it (chipGeometry).
            p.type === 'supply'
            ? 'top'
            : p.type === 'ground' || p.type === 'negative-supply'
              ? 'bottom'
              : p.type === 'output'
                ? 'right'
                : 'left');
    // The ends of the legs its wire goes to, on that side of the chip; the middle of a chip whose legs
    // aren't placed yet only says which side.
    const u = side === 'left' || side === 'right' ? 'y' : 'x';
    const out = SIDE_OUT[side];
    const facing = legs.filter((l) => (l.at.x - centre.x) * out.x + (l.at.y - centre.y) * out.y > 0);
    const spots = (facing.length ? facing : legs).map((l) => l.at[u] - centre[u]);
    const ends = (facing.length ? facing : legs).filter((l) => l.end).map((l) => l.at[u] - centre[u]);
    // Pins the reading placed are drawn evenly, in its order, as drawn on the box in the photo.
    if (ends.length && !told) aims[p.name] = [Math.min(...ends), Math.max(...ends)];
    if (!told) found[side].push({ name: p.name, key: spots.length ? (Math.min(...spots) + Math.max(...spots)) / 2 : 0 });
  }
  const sides: Partial<Record<Side, string[]>> = {};
  for (const side of ['left', 'right', 'top', 'bottom'] as const) {
    const list = [...(given[side] ?? []), ...found[side].sort((a, b) => a.key - b.key).map((f) => f.name)];
    if (list.length) sides[side] = list;
  }
  // With nothing to aim at, the pins go evenly, as on any chip.
  if (!Object.keys(aims).length) return { sides };
  const around = photo.around(part.ref).map((b) => ({ minX: b.minX - centre.x, maxX: b.maxX - centre.x, minY: b.minY - centre.y, maxY: b.maxY - centre.y }));
  return { sides, aims: { at: aims, around } };
}

// `swap`: a part that works either way round is drawn the other way round from how it was placed.
// `photo`: the circuit was read from a photo, and its chips are drawn the way they were there.
function partGeometry(circuit: Circuit, catalog: Catalog, part: Part, index: number, whereIs: (pin: string) => Pt | undefined, drawn: boolean, swap = false, photo?: Photo): PartGeo {
  // Parts the reader gave no position get a spot in a row underneath.
  const place = circuit.layout?.parts[part.ref] ?? { x: 100 + index * 90, y: 420 };
  const swapped = SAME_ENDS.has(part.kind) ? swap : undefined;
  const rot = ((place.rot ?? 0) + (swapped ? 180 : 0)) % 360;
  const at = (p: Pt) => ({ x: place.x + p.x, y: place.y + p.y });

  if (part.kind === 'ic') {
    const entry = part.part ? catalog.entry(part.part) : undefined;
    const symbol = circuit.layout?.symbols?.[part.ref] ?? (entry && symbolOf(entry));
    if (symbol && symbol !== 'display') return deviceGeometry(circuit, part, symbol, place, whereIs, drawn, swap, !!photo);
    if (symbol === 'display') {
      const used = new Set([...circuit.nets.flatMap((n) => n.pins), ...(circuit.terminals ?? []).map((t) => t.pin)]);
      const all = entry?.pins ?? readPins(circuit, part.ref).map((p, i) => ({ ...p, number: i + 1, type: 'terminal' as const }));
      // Only the segments in use, in their order, unless it is there to be wired.
      const segments = all.map((p) => p.name).filter((n) => !n.startsWith('COM')).sort((a, b) => Number(a === 'dp') - Number(b === 'dp') || a.localeCompare(b));
      const box = chipGeometry(part, { pins: all } as CatalogEntry, place, { left: segments, top: ['COM', 'COM2'], ...circuit.layout?.sides?.[part.ref] }, (n) => drawn || used.has(`${part.ref}.${n}`), { w: 120, h: 80 });
      if (!entry) for (const p of box.pins) delete p.number;
      return box;
    }
    const read = circuit.layout?.sides?.[part.ref] ?? {};
    // A regulator passes the current on from left to right.
    const regulator = entry?.family === 'regulator';
    // One that isn't in the catalog is drawn the same way, with the legs the circuit names.
    const unknown = entry ? undefined : readChip(circuit, part.ref);
    const chip = entry ?? unknown!.entry;
    const given = regulator
      ? { left: ['IN', 'INPUT'], right: ['OUT', 'OUTPUT'], bottom: ['GND', 'ADJUST'], ...read }
      : unknown
        ? Object.fromEntries((['left', 'right', 'top', 'bottom'] as const).flatMap((s) => (read[s] || unknown.named[s] ? [[s, [...(read[s] ?? []), ...(unknown.named[s] ?? [])]]] : [])))
        : read;
    const plan = photo && (!chip.family || regulator) ? photoChip(circuit, part, chip, given, photo) : undefined;
    if (regulator) return chipGeometry(part, chip, place, plan?.sides ?? given, () => true, { w: 140, h: 60 }, plan?.aims);
    // A kind of module with fewer pins is drawn with those, and with one it doesn't have only while a
    // wire goes there.
    // Nor is a pin drawn that is never wired.
    const own = chip.module ? catalog.entry(part.part!, part.labels)?.pins.filter((p) => !p.leave) : undefined;
    const has = (n: string) => !own || own.some((p) => p.name === n) || circuit.nets.some((x) => x.pins.includes(`${part.ref}.${n}`));
    return chipGeometry(part, chip, place, plan?.sides ?? given, has, chip.family ? { w: 120, h: 60 } : { w: 140, h: 80 }, plan?.aims);
  }

  const def = TWO_PIN[part.kind];
  const pins: PinGeo[] = def.names.map((name, i) => {
    const local = rotate({ x: i === 0 ? -def.half : def.half, y: 0 }, rot);
    const out = rotate({ x: i === 0 ? -1 : 1, y: 0 }, rot);
    return { id: `${part.ref}.${name}`, at: at(local), out, name };
  });
  const b = def.body;
  const corners = [
    { x: b.minX, y: b.minY },
    { x: b.maxX, y: b.minY },
    { x: b.minX, y: b.maxY },
    { x: b.maxX, y: b.maxY },
  ].map((p) => at(rotate(p, rot)));
  return { key: part.ref, part, name: part.ref, value: part.value, x: place.x, y: place.y, rot, pins, box: boxOf(corners), ...(swapped !== undefined ? { swapped } : {}) };
}

// By the name of the part where that has one, which says what its value or number would.
const withName = (g: PartGeo, names: Names): PartGeo => (names.on ? { ...g, name: names.of(g.part.ref), value: undefined } : g);

// Does an axis-aligned segment pass through the inside of a box?
function crosses(a: Pt, b: Pt, box: Box): boolean {
  if (a.y === b.y) {
    return a.y > box.minY && a.y < box.maxY && Math.max(a.x, b.x) > box.minX && Math.min(a.x, b.x) < box.maxX;
  }
  return a.x > box.minX && a.x < box.maxX && Math.max(a.y, b.y) > box.minY && Math.min(a.y, b.y) < box.maxY;
}

// What a part's name and value take up where they are written (placeLabels).
export function labelBoxes(g: PartGeo): Box[] {
  return g.labels ? [textBox(g.name, g.labels.name, 'name'), ...(g.value && g.labels.value ? [textBox(g.value, g.labels.value, 'value')] : [])] : [];
}

// Where a symbol's name and value usually go, roughly: wires and marks keep clear of there, before
// they are placed for good (placeLabels).
function labelSpots(g: PartGeo): Box[] {
  const wide = Math.max(g.name.length, (g.value ?? '').length) * 7;
  if (g.chip) {
    const box = (l: Label, length: number): Box => {
      const from = l.anchor === 'start' ? l.x : l.anchor === 'end' ? l.x - length : l.x - length / 2;
      return { minX: from, maxX: from + length, minY: l.y - 10, maxY: l.y + 3 };
    };
    const { name, value } = g.labels ?? {};
    return [...(name ? [box(name, g.name.length * NAME_LETTER)] : []), ...(value && g.value ? [box(value, g.value.length * VALUE_LETTER)] : [])];
  }
  if (g.gate === 'opamp') return [{ minX: g.x + 8, maxX: g.x + 12 + wide, minY: g.y - 36, maxY: g.y - 20 }, ...(g.value ? [{ minX: g.x + 8, maxX: g.x + 12 + wide, minY: g.y + 20, maxY: g.y + 36 }] : [])];
  if (g.rot === 90 || g.rot === 270) return [];
  if (g.gate) return [{ minX: g.x - wide / 2, maxX: g.x + wide / 2, minY: g.box.minY - 16, maxY: g.box.minY - 3 }];
  return [{ minX: g.x - wide / 2, maxX: g.x + wide / 2, minY: g.y - 40, maxY: g.y - 14 }];
}

// Which way a name leaves its pin: straight on, unless it would be written over something there.
// It is not written over a part, its name or value, a leg, or another such name, nor where the
// wire from the pin goes on to the nearest other leg of its wire (`towards`). Where every way is
// taken, the stub is longer.
// `crowded`: another pin with a name beside this one, too close for names one above the other.
function freeSide(pin: PinGeo, given: string[], parts: PartGeo[], named: Box[], towards: Pt | undefined, crowded: boolean): { out: Pt; length: number; beside?: 1 | -1; names: string[] } {
  const { at, out } = pin;
  const others = parts.flatMap((g) => g.pins.filter((p) => p !== pin));
  const legs = others.map(legBox);
  const cost = (names: string[], d: Pt, length: number, beside?: 1 | -1) => {
    const points: [Pt, Pt] = [at, { x: at.x + d.x * length, y: at.y + d.y * length }];
    const zone = [...terminalBoxes({ pin: pin.id, names, points, out: d, beside }).map((b) => grow(b, 1.5)), grow(boxOf(points), 2)];
    const over = (b: Box) => zone.some((z) => b.maxX > z.minX && b.minX < z.maxX && b.maxY > z.minY && b.minY < z.maxY);
    let c = 10 * parts.filter((g) => [g.box, ...labelSpots(g)].some(over)).length + 6 * legs.filter(over).length + 6 * named.filter(over).length;
    // Over the end of another leg, it would look joined to it.
    c += 40 * others.filter((p) => isOn(p.at, points)).length;
    if (towards && (towards.x - at.x) * d.x + (towards.y - at.y) * d.y > 0) c += 4;
    return c + (d === out ? 0 : 1) + (length === 50 ? 0 : 2) + (beside ? 2 : 0) + (names === given ? (crowded && names.length > 1 ? 6 : 0) : 2);
  };
  // Two or three short names at one wire may go on one line, where there is no room for them one
  // above the other.
  const line = given.join(', ');
  const forms = given.length > 1 && line.length <= 2 * NAME_LINE ? [given, [line]] : [given];
  const ways = forms.flatMap((names) =>
    [out, { x: out.y, y: -out.x }, { x: -out.y, y: out.x }].flatMap((d) =>
      [50, 30, 80].flatMap((length) => (d.x === 0 ? [undefined, 1, -1] : [undefined]).map((beside) => ({ names, out: d, length, ...(beside ? { beside: beside as 1 | -1 } : {}), cost: cost(names, d, length, beside as 1 | -1 | undefined) }))),
    ),
  );
  const { cost: _, ...best } = ways.reduce((a, b) => (b.cost < a.cost ? b : a));
  return best;
}

type Line = [Pt, Pt];
const lines = (points: Pt[]): Line[] => points.slice(1).flatMap((p, i) => (p.x === points[i].x && p.y === points[i].y ? [] : [[points[i], p] as Line]));
const within = (v: number, a: number, b: number) => v >= Math.min(a, b) && v <= Math.max(a, b);
const isOn = (p: Pt, [a, b]: Line) => (a.x === b.x ? p.x === a.x && within(p.y, a.y, b.y) : p.y === a.y && within(p.x, a.x, b.x));

// How much of two lines lies on top of each other.
function shared([a, b]: Line, [c, d]: Line): number {
  const upright = a.x === b.x;
  if (upright !== (c.x === d.x)) return 0;
  if (upright ? a.x !== c.x : a.y !== c.y) return 0;
  const u = upright ? 'y' : 'x';
  return Math.max(0, Math.min(Math.max(a[u], b[u]), Math.max(c[u], d[u])) - Math.max(Math.min(a[u], b[u]), Math.min(c[u], d[u])));
}

// A line drawn along the very edge of a part looks as if it belongs to it.
const hugs = ([p, q]: Line, b: Box): boolean =>
  p.x === q.x
    ? (p.x === b.minX || p.x === b.maxX) && Math.min(Math.max(p.y, q.y), b.maxY) - Math.max(Math.min(p.y, q.y), b.minY) > 0
    : (p.y === b.minY || p.y === b.maxY) && Math.min(Math.max(p.x, q.x), b.maxX) - Math.max(Math.min(p.x, q.x), b.minX) > 0;

const crossing = (l: Line, m: Line): Pt | undefined => {
  const [up, flat] = l[0].x === l[1].x ? [l, m] : [m, l];
  if (up[0].x !== up[1].x || flat[0].y !== flat[1].y) return undefined;
  const p = { x: up[0].x, y: flat[0].y };
  return isOn(p, up) && isOn(p, flat) ? p : undefined;
};

// Whether crossing() finds a point, without making one.
const across = ([a, b]: Line, [c, d]: Line): boolean =>
  a.x === b.x ? c.y === d.y && within(a.x, c.x, d.x) && within(c.y, a.y, b.y) : a.y === b.y && c.x === d.x && within(c.x, a.x, b.x) && within(a.y, c.y, d.y);

// Do two boxes touch or overlap?
const touches = (a: Box, b: Box): boolean => a.maxX >= b.minX && a.minX <= b.maxX && a.maxY >= b.minY && a.minY <= b.maxY;

// What a wire between two pins is chosen among: the things in or on the edge of the area its ways
// can reach (nothing outside can touch them), the pins of other nets there, and the lines of its
// own net and of the others there.
interface Around {
  boxes: Box[];
  parts: PartGeo[];
  soft: { box: Box; weight: number }[];
  pins: PinGeo[];
  mine: Line[];
  others: Line[];
}

// Ways chosen before, by the two pins and everything they were chosen among: the same pins among
// the same things are joined the same way again. A part being dragged changes what is around only
// some of the wires, so only those are looked for again. The oldest are let go past FOUND_MOST.
const found = new Map<string, Pt[]>();
const FOUND_MOST = 2000;

// Picks the tidiest of a handful of ways to join two pins: not through parts, not over a pin
// or a wire that isn't part of the net, few corners, short.
function router(parts: PartGeo[], netOf: Map<string, string>) {
  const pins = parts.flatMap((g) => g.pins);
  const boxes = parts.map((g) => g.box);
  const soft: { box: Box; weight: number }[] = [];
  const used: { net: string; line: Line }[] = pins.map((p) => ({
    net: netOf.get(p.id) ?? `~${p.id}`,
    line: [p.at, { x: p.at.x - p.out.x * 10, y: p.at.y - p.out.y * 10 }],
  }));
  const take = (net: string, points: Pt[]) => void used.push(...lines(points).map((line) => ({ net, line })));

  const near = (net: string, a: PinGeo, b: PinGeo, area: Box): Around => {
    const inside = (p: Pt) => p.x >= area.minX && p.x <= area.maxX && p.y >= area.minY && p.y <= area.maxY;
    const reaches = ([p, q]: Line) => Math.max(p.x, q.x) >= area.minX && Math.min(p.x, q.x) <= area.maxX && Math.max(p.y, q.y) >= area.minY && Math.min(p.y, q.y) <= area.maxY;
    return {
      boxes: boxes.filter((box) => touches(box, area)),
      parts: parts.filter((g) => touches(g.box, area)),
      soft: soft.filter((s) => touches(s.box, area)),
      pins: pins.filter((p) => p !== a && p !== b && netOf.get(p.id) !== net && inside(p.at)),
      mine: used.flatMap((u) => (u.net === net && reaches(u.line) ? [u.line] : [])),
      others: used.flatMap((u) => (u.net !== net && reaches(u.line) ? [u.line] : [])),
    };
  };
  const keyOf = (a: PinGeo, b: PinGeo, n: Around): string => {
    const pt = (p: Pt) => `${p.x} ${p.y}`;
    const box = (x: Box) => `${x.minX} ${x.minY} ${x.maxX} ${x.maxY}`;
    const line = ([p, q]: Line) => `${pt(p)} ${pt(q)}`;
    return [
      `${pt(a.at)} ${pt(a.out)} ${pt(b.at)} ${pt(b.out)}`,
      n.boxes.map(box).join(','),
      n.parts.map((g) => `${box(g.box)} ${g.pins.map((p) => pt(p.at)).join(' ')}`).join(','),
      n.soft.map((s) => `${box(s.box)} ${s.weight}`).join(','),
      n.pins.map((p) => pt(p.at)).join(','),
      n.mine.map(line).join(','),
      n.others.map(line).join(','),
    ].join('|');
  };

  // Stops as soon as it can't be less than `least` any more.
  // `hard`: what going through a part, over the end of another wire's leg or along another wire costs.
  const cost = (a: PinGeo, b: PinGeo, points: Pt[], least: number, around: Around, hard = 60) => {
    let c = 0;
    const path = lines(points);
    c += path.length * 4;
    for (const line of path) c += (Math.abs(line[0].x - line[1].x) + Math.abs(line[0].y - line[1].y)) / 20;
    // Wires leave a pin the way it points.
    const ends: [PinGeo, Pt][] = [
      [a, points[1]],
      [b, points[points.length - 2]],
    ];
    for (const [pin, next] of ends) {
      const along = Math.sign(next.x - pin.at.x) * pin.out.x + Math.sign(next.y - pin.at.y) * pin.out.y;
      c += along < 0 ? 40 : along === 0 ? 1 : 0;
    }
    // Lying on a wire of its own net is the only thing that makes it less.
    let saved = 0;
    for (const line of path) {
      for (const u of around.mine) saved += shared(line, u) / 40;
    }
    for (const line of path) {
      if (c - saved >= least) return Infinity;
      let n = 0;
      for (const box of around.boxes) if (crosses(line[0], line[1], box)) n++;
      c += n * hard;
      n = 0;
      for (const g of around.parts) if (hugs(line, g.box) && !g.pins.some((p) => isOn(p.at, line))) n++;
      c += n * 20;
      for (const s of around.soft) if (crosses(line[0], line[1], s.box)) c += s.weight;
      n = 0;
      for (const p of around.pins) if (isOn(p.at, line)) n++;
      c += n * hard;
      for (const u of around.others) {
        const over = shared(line, u);
        c += over > 0 ? hard - 10 + over : across(line, u) ? 4 : 0;
      }
    }
    return c - saved;
  };

  // The tidiest of the ways from `a` to `b` that turn at these lines across and up.
  const tidiest = (a: PinGeo, b: PinGeo, xs: number[], ys: number[], around: Around, hard = 60): Pt[] => {
    const [p, q] = [a.at, b.at];
    const straight = p.x === q.x || p.y === q.y;
    const ways: Pt[][] = straight
      ? [[p, q]]
      : [
          [p, { x: q.x, y: p.y }, q],
          [p, { x: p.x, y: q.y }, q],
        ];
    if (a.out.x === 0 && !straight) ways.reverse();
    for (const x of xs) ways.push([p, { x, y: p.y }, { x, y: q.y }, q]);
    for (const y of ys) ways.push([p, { x: p.x, y }, { x: q.x, y }, q]);
    // Out of each pin first, then across.
    const step = (pin: PinGeo, k: number) => ({ x: pin.at.x + pin.out.x * k, y: pin.at.y + pin.out.y * k });
    for (const k of [10, 20, 30]) {
      const [s, t] = [step(a, k), step(b, k)];
      for (const y of ys) ways.push([p, s, { x: s.x, y }, { x: t.x, y }, t, q]);
      for (const x of xs) ways.push([p, s, { x, y: s.y }, { x, y: t.y }, t, q]);
    }
    let best = ways[0];
    let least = Infinity;
    for (const way of ways) {
      const c = cost(a, b, way, least, around, hard);
      if (c < least - 1e-9) [best, least] = [way, c];
    }
    return best.map((p) => ({ ...p }));
  };

  const between = (net: string, a: PinGeo, b: PinGeo): Pt[] => {
    const [p, q] = [a.at, b.at];
    const mids = (u: 'x' | 'y') => {
      const near = [a, b].flatMap((pin) => [10, 20, 30, 40, 50, 70, 90].flatMap((k) => (pin.out[u] !== 0 ? [pin.at[u] + pin.out[u] * k] : [pin.at[u] - k, pin.at[u] + k])));
      return [...new Set([Math.round((p[u] + q[u]) / 20) * 10, ...near])];
    };
    const [xs, ys] = [mids('x'), mids('y')];
    // Every way tidiest() looks at runs inside this.
    const area = { minX: Math.min(p.x, q.x, ...xs), maxX: Math.max(p.x, q.x, ...xs), minY: Math.min(p.y, q.y, ...ys), maxY: Math.max(p.y, q.y, ...ys) };
    const around = near(net, a, b, area);
    const key = keyOf(a, b, around);
    let best = found.get(key);
    if (best) found.delete(key);
    else {
      best = tidiest(a, b, xs, ys, around);
      // None of those ways clears a part, a big chip say, or the end of a leg of another wire: then
      // the ways round them are looked at too.
      const path = lines(best);
      const hit = [
        ...around.boxes.filter((box) => path.some(([s, t]) => crosses(s, t, box))),
        ...around.pins.filter((pin) => path.some((l) => isOn(pin.at, l))).map(legBox),
      ];
      if (hit.length) {
        const [xs2, ys2] = [
          [...xs, ...hit.flatMap((box) => [20, 40].flatMap((k) => [Math.floor(box.minX / 10) * 10 - k, Math.ceil(box.maxX / 10) * 10 + k]))],
          [...ys, ...hit.flatMap((box) => [20, 40].flatMap((k) => [Math.floor(box.minY / 10) * 10 - k, Math.ceil(box.maxY / 10) * 10 + k]))],
        ];
        const wider = { minX: Math.min(area.minX, ...xs2), maxX: Math.max(area.maxX, ...xs2), minY: Math.min(area.minY, ...ys2), maxY: Math.max(area.maxY, ...ys2) };
        // A long way round is better than one through a part or over another wire's leg.
        best = tidiest(a, b, xs2, ys2, near(net, a, b, wider), 400);
      }
      if (found.size >= FOUND_MOST) found.delete(found.keys().next().value!);
    }
    // A way that runs outside what the key covers is looked for again each time.
    if (best.every((pt) => pt.x >= area.minX && pt.x <= area.maxX && pt.y >= area.minY && pt.y <= area.maxY)) found.set(key, best);
    take(net, best);
    return tidyPath(best).map((p) => ({ ...p }));
  };
  return { take, between, avoid: (box: Box, weight = 60) => void (weight < 60 ? soft.push({ box, weight }) : boxes.push(box)) };
}

// Leaves out points that don't turn: first those that are there twice, so that each of the
// others is compared with a point that is somewhere else.
const tidyPath = (points: Pt[]): Pt[] =>
  points
    .filter((p, i) => i === 0 || p.x !== points[i - 1].x || p.y !== points[i - 1].y)
    .filter((p, i, all) => {
      const [a, b] = [all[i - 1], all[i + 1]];
      return !a || !b || !((a.x === p.x && p.x === b.x) || (a.y === p.y && p.y === b.y));
    });

// Of two ways round to draw a part that works either way round, the one whose own wires are
// tidiest: the way it is now, unless the other way round its two wires cross or touch each other
// fewer times, or are as often and clearly shorter. So it does not jump back and forth between two
// ways that are about as good. Each leg's wire goes to the nearest leg of its net, routed in the
// order the drawing routes them; a supply leg counts how far it is from pointing at its mark (plus
// up, the others down).
function untangle(circuit: Circuit, parts: PartGeo[], i: number, now: PartGeo, other: PartGeo, netOf: Map<string, string>): PartGeo {
  const judge = (g: PartGeo) => {
    const all = parts.map((x, j) => (j === i ? g : x));
    const others = all.flatMap((x) => (x.part === g.part ? [] : x.pins));
    let reach = 0;
    // Each wired leg and the nearest leg of its net, the one that comes first in the net first.
    const ends: [string, PinGeo, PinGeo][] = [];
    for (const pin of g.pins) {
      const net = netOf.get(pin.id);
      const supply = circuit.supplies.find((s) => s.net === net);
      if (supply) {
        reach += supply.volts > 0 ? pin.at.y - g.y : g.y - pin.at.y;
        continue;
      }
      const far = (p: PinGeo) => Math.abs(p.at.x - pin.at.x) + Math.abs(p.at.y - pin.at.y);
      const to = others.filter((p) => net !== undefined && netOf.get(p.id) === net).reduce<PinGeo | undefined>((best, p) => (best && far(best) <= far(p) ? best : p), undefined);
      const order = circuit.nets.find((n) => n.name === net)?.pins ?? [];
      if (net && to) ends.push(order.indexOf(pin.id) < order.indexOf(to.id) ? [net, pin, to] : [net, to, pin]);
    }
    const rank = (net: string) => circuit.nets.findIndex((n) => n.name === net);
    ends.sort((x, y) => rank(x[0]) - rank(y[0]));
    const route = router(all, netOf);
    for (const x of all) for (const box of labelSpots(x)) route.avoid(box, 10);
    const [p, q] = ends.map(([net, from, to]) => lines(route.between(net, from, to)));
    const length = [...(p ?? []), ...(q ?? [])].reduce((n, [s, t]) => n + Math.abs(s.x - t.x) + Math.abs(s.y - t.y), reach);
    return { crossings: p && q ? p.reduce((n, l) => n + q.filter((m) => across(l, m) || shared(l, m) > 0).length, 0) : 0, length };
  };
  const [a, b] = [judge(now), judge(other)];
  return (a.crossings !== b.crossings ? b.crossings < a.crossings : b.length < a.length - 20) ? other : now;
}

const UNTANGLE_ROUNDS = 4;

// A two-legged part read from a photo whose leg nearly lines up with a leg of another part, a
// transistor's or a chip's say (the reading lines up two-legged parts among themselves already,
// straighten in places.ts, but only the drawing knows where the legs of the others are), is moved by
// at most NUDGE_MOST, across or down, so that its wire there runs straight: where that gives more of
// its legs a straight wire than before, and puts it on no other part. Only parts still where the
// reading put them, and lined up with parts still where it put them: a part the student moved
// stays where it was put, and nothing moves along with it.
const NUDGE_MOST = 40;
const NUDGE_ROOM = 10;
function nudge(circuit: Circuit, parts: PartGeo[], photo: Photo, netOf: Map<string, string>): boolean {
  let any = false;
  const unmoved = (g: PartGeo) => {
    const at = photo.at(g.key);
    const slash = g.key.indexOf('/');
    const now = slash < 0 ? circuit.layout?.parts[g.part.ref] : circuit.layout?.units?.[g.part.ref]?.find((u) => `${g.part.ref}/${u.unit}` === g.key);
    return !!at && !!now && at.x === now.x && at.y === now.y;
  };
  const still = new Set(parts.filter(unmoved));
  // Whether the wire from leg p to leg q can run straight, or turn only at q's end.
  const straight = (p: PinGeo, q: PinGeo) =>
    (p.at.y === q.at.y && p.out.x * (q.at.x - p.at.x) > 0 && (q.out.x === 0 || q.out.x * (p.at.x - q.at.x) > 0)) ||
    (p.at.x === q.at.x && p.out.y * (q.at.y - p.at.y) > 0 && (q.out.y === 0 || q.out.y * (p.at.y - q.at.y) > 0)) ||
    // Or turn only at p's end.
    (p.at.y === q.at.y && p.out.y !== 0 && q.out.x * (p.at.x - q.at.x) > 0) ||
    (p.at.x === q.at.x && p.out.x !== 0 && q.out.y * (p.at.y - q.at.y) > 0);
  const moved = (g: PartGeo, by: Pt): PartGeo => ({
    ...g,
    x: g.x + by.x,
    y: g.y + by.y,
    pins: g.pins.map((p) => ({ ...p, at: { x: p.at.x + by.x, y: p.at.y + by.y } })),
    box: { minX: g.box.minX + by.x, maxX: g.box.maxX + by.x, minY: g.box.minY + by.y, maxY: g.box.maxY + by.y },
  });
  const shared = (a: Box, b: Box) => Math.max(0, Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX)) * Math.max(0, Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY));
  const reach = (x: PartGeo) => boxOf([{ x: x.box.minX, y: x.box.minY }, { x: x.box.maxX, y: x.box.maxY }, ...x.pins.map((p) => p.at)]);
  parts.forEach((g, i) => {
    if (g.chip || g.gate || g.symbol || !TWO_PIN[g.part.kind] || !still.has(g)) return;
    const others = parts.filter((o) => o !== g);
    const partners = (p: PinGeo) => others.flatMap((o) => (still.has(o) ? o.pins.filter((q) => netOf.get(q.id) !== undefined && netOf.get(q.id) === netOf.get(p.id)) : []));
    const score = (x: PartGeo) => x.pins.filter((p) => partners(p).some((q) => straight(p, q))).length;
    const now = score(g);
    let best: { g: PartGeo; score: number; step: number } | undefined;
    const tried = new Set<string>();
    for (const p of g.pins) {
      for (const q of partners(p)) {
        for (const by of [{ x: q.at.x - p.at.x, y: 0 }, { x: 0, y: q.at.y - p.at.y }]) {
          const step = Math.abs(by.x) + Math.abs(by.y);
          if (!step || step > NUDGE_MOST || tried.has(`${by.x},${by.y}`)) continue;
          tried.add(`${by.x},${by.y}`);
          const there = moved(g, by);
          // Its symbol and legs keep a grid step clear of every other's, or at least no nearer than they were.
          const clear = others.every((o) => shared(grow(reach(there), NUDGE_ROOM), reach(o)) <= shared(grow(reach(g), NUDGE_ROOM), reach(o)));
          if (!clear) continue;
          const s = score(there);
          if (s > now && (!best || s > best.score || (s === best.score && step < best.step))) best = { g: there, score: s, step };
        }
      }
    }
    if (best) {
      still.delete(g);
      parts[i] = best.g;
      still.add(best.g);
      any = true;
    }
  });
  return any;
}

// A supply drawn as most schematics draw one: a line across the top of the drawing (ground and below,
// across the bottom), with its legs hanging from it. Only where the photo plainly had one, as far as
// the drawing can tell: three or more legs of it from two parts or more, or two at its far ends, wide
// apart, in the half of the drawing nearest the line, each with nothing between it and the line, and
// none pointing away from it. The legs that don't qualify keep marks of their own. `taken`: what
// is drawn already, parts and their names among it.
const RAIL_GAP = 20;
// How far apart in height, as a share of the drawing's, the ends of the legs on one line may be, and
// how far from the top of the drawing (the bottom, for ground) each may be.
const RAIL_BAND = 0.25;
const RAIL_NEAR = 0.5;
// A leg at an end of the line is left off it when that keeps the line this much nearer the others.
const RAIL_LIFT = 40;
// How far a leg may be from the line to hang from it.
const RAIL_DROP = 150;
function railOf(supply: { volts: number }, pins: PinGeo[], parts: PartGeo[], taken: Box[]): { y: number; pins: PinGeo[] } | undefined {
  if (pins.length < 2) return undefined;
  const up = supply.volts > 0;
  const all = boxOf(parts.flatMap((g) => [{ x: g.box.minX, y: g.box.minY }, { x: g.box.maxX, y: g.box.maxY }, ...g.pins.map((p) => p.at)]));
  const [width, height] = [all.maxX - all.minX, all.maxY - all.minY];
  const others = parts.flatMap((g) => g.pins);
  const clear = (p: PinGeo) => {
    if (p.out.y === (up ? 1 : -1) || (up ? p.at.y - all.minY : all.maxY - p.at.y) > height * RAIL_NEAR) return false;
    const inWay = (b: Box) => b.minX < p.at.x && b.maxX > p.at.x && (up ? b.minY < p.at.y : b.maxY > p.at.y);
    return !taken.some(inWay) && !others.some((q) => q !== p && inWay(legBox(q)));
  };
  // A line has its legs end at about the same height; marks hang wherever their parts are. The most
  // legs whose ends are that close, nearest the line if there are two such groups.
  const free = pins.filter(clear);
  const band = height * RAIL_BAND;
  const groups = free.map((p) => ({ from: p.at.y, legs: free.filter((q) => q.at.y >= p.at.y && q.at.y <= p.at.y + band) }));
  const aligned = groups
    .reduce((best, g) => (g.legs.length > best.legs.length || (g.legs.length === best.legs.length && (up ? g.from < best.from : g.from > best.from)) ? g : best), { from: NaN, legs: [] as PinGeo[] })
    .legs.sort((a, b) => a.at.x - b.at.x);
  if (aligned.length < 2 || new Set(aligned.map((p) => p.id.slice(0, p.id.indexOf('.')))).size < 2) return undefined;
  const reach = aligned.at(-1)!.at.x - aligned[0].at.x;
  // Two legs only make a line at the very edge of the drawing, where nothing else is.
  const edge = (p: PinGeo) => (up ? p.at.y - all.minY : all.maxY - p.at.y) <= height * RAIL_BAND * 0.5;
  if (aligned.length < 3 ? reach < width * (aligned.every(edge) ? 0.25 : 0.6) : reach < width * 0.4) return undefined;
  // Once there is a line, every leg that reaches it straight hangs from it. It runs clear of
  // everything it passes over.
  const blocks = [...taken, ...others.map(legBox)];
  const lineFor = (legs: PinGeo[]) => {
    const over = blocks.filter((b) => b.maxX >= legs[0].at.x && b.minX <= legs.at(-1)!.at.x);
    return up
      ? Math.floor((Math.min(...over.map((b) => b.minY), ...legs.map((p) => p.at.y)) - RAIL_GAP) / 10) * 10
      : Math.ceil((Math.max(...over.map((b) => b.maxY), ...legs.map((p) => p.at.y)) + RAIL_GAP) / 10) * 10;
  };
  // A leg at an end that takes the line over parts standing out past the others stays a mark.
  let legs = free.sort((a, b) => a.at.x - b.at.x);
  while (legs.length > 2) {
    const y = lineFor(legs);
    const [shorter, gain] = [legs.slice(1), legs.slice(0, -1)].map((l) => [l, Math.abs(lineFor(l) - y)] as const).reduce((a, b) => (b[1] > a[1] ? b : a));
    if (gain <= RAIL_LIFT) break;
    legs = shorter;
  }
  // A leg far from the line keeps a mark of its own: a long wire down to it reads worse than a mark.
  for (let far = legs.filter((p) => Math.abs(lineFor(legs) - p.at.y) > RAIL_DROP); far.length && legs.length > far.length; far = legs.filter((p) => Math.abs(lineFor(legs) - p.at.y) > RAIL_DROP)) legs = legs.filter((p) => !far.includes(p));
  const kept = legs;
  if (new Set(kept.map((p) => p.id.slice(0, p.id.indexOf('.')))).size < 2 || kept.at(-1)!.at.x - kept[0].at.x < width * 0.4) return undefined;
  return { y: lineFor(legs), pins: legs };
}

// A dot wherever three or more lines of one net meet.
function junctions(parts: PartGeo[], netOf: Map<string, string>, wires: { net: string; points: Pt[] }[]): Pt[] {
  const dots = new Map<string, Pt>();
  for (const net of new Set(wires.map((w) => w.net))) {
    const leads: Line[] = parts.flatMap((g) => g.pins).flatMap((p) => (netOf.get(p.id) === net ? [[p.at, { x: p.at.x - p.out.x * 10, y: p.at.y - p.out.y * 10 }] as Line] : []));
    const all = [...leads, ...wires.filter((w) => w.net === net).flatMap((w) => lines(w.points))];
    const spots = all.flatMap((l, i) => [...l, ...all.slice(0, i).flatMap((m) => crossing(l, m) ?? [])]);
    for (const p of spots) {
      const ways = new Set<string>();
      for (const [a, b] of all.filter((l) => isOn(p, l))) {
        for (const e of [a, b]) if (e.x !== p.x || e.y !== p.y) ways.add(`${Math.sign(e.x - p.x)},${Math.sign(e.y - p.y)}`);
      }
      if (ways.size >= 3) dots.set(`${p.x},${p.y}`, p);
    }
  }
  return [...dots.values()];
}

// What the symbol of a part takes up beyond the box wires keep out of: the arrows of an LED and the
// plus of a polarized capacitor (Symbol in Schematic.tsx), before it is turned.
const MARKED: Partial<Record<string, Box>> = { led: { minX: -9, maxX: 13, minY: -19, maxY: 10 }, 'capacitor-polarized': { minX: -18, maxX: 5, minY: -19, maxY: 12 } };
function inkOf(g: PartGeo): Box {
  const b = g.chip || g.gate || g.symbol ? undefined : MARKED[g.part.kind];
  if (!b) return g.box;
  const c = boxOf([rotate({ x: b.minX, y: b.minY }, g.rot), rotate({ x: b.maxX, y: b.maxY }, g.rot)]);
  return { minX: g.x + c.minX, maxX: g.x + c.maxX, minY: g.y + c.minY, maxY: g.y + c.maxY };
}

// A pin's leg, from its end to the part's box.
function legLine(g: PartGeo, p: PinGeo): Line {
  const { at, out } = p;
  const reach = out.x > 0 ? at.x - g.box.maxX : out.x < 0 ? g.box.minX - at.x : out.y > 0 ? at.y - g.box.maxY : g.box.minY - at.y;
  const k = reach > 0 ? Math.min(reach, 40) : 10;
  return [at, { x: at.x - out.x * k, y: at.y - out.y * k }];
}

const grow = (b: Box, d: number): Box => ({ minX: b.minX - d, maxX: b.maxX + d, minY: b.minY - d, maxY: b.maxY + d });
const lineBox = ([a, b]: Line, d: number): Box => grow(boxOf([a, b]), d);
// How far apart two boxes are, 0 if they touch.
const apartBy = (a: Box, b: Box) => Math.hypot(Math.max(0, a.minX - b.maxX, b.minX - a.maxX), Math.max(0, a.minY - b.maxY, b.minY - a.maxY));

// Everything drawn that a name or value must not be written over, sorted into squares so that only
// what is near a spot is looked at. `owner`: the part a box belongs to; `body`: it is the part itself.
class Ink {
  private cells = new Map<number, number[]>();
  private boxes: { box: Box; owner: string; body: boolean }[] = [];
  private seen: number[] = [];
  private round = 0;
  private static SIZE = 40;
  private static key = (i: number, j: number) => (i + 5000) * 10000 + (j + 5000);
  add(box: Box, owner = '', body = false): void {
    const n = this.boxes.push({ box, owner, body }) - 1;
    this.seen.push(0);
    const S = Ink.SIZE;
    for (let i = Math.floor(box.minX / S); i <= Math.floor(box.maxX / S); i++) {
      for (let j = Math.floor(box.minY / S); j <= Math.floor(box.maxY / S); j++) {
        const k = Ink.key(i, j);
        const list = this.cells.get(k);
        if (list) list.push(n);
        else this.cells.set(k, [n]);
      }
    }
  }
  // How many things the box is written over; the body of `own` doesn't count when `inside`.
  over(box: Box, own: string, inside: boolean): number {
    const S = Ink.SIZE;
    this.round++;
    let n = 0;
    for (let i = Math.floor(box.minX / S); i <= Math.floor(box.maxX / S); i++) {
      for (let j = Math.floor(box.minY / S); j <= Math.floor(box.maxY / S); j++) {
        for (const k of this.cells.get(Ink.key(i, j)) ?? []) {
          if (this.seen[k] === this.round) continue;
          this.seen[k] = this.round;
          const o = this.boxes[k];
          if (inside && o.body && o.owner === own) continue;
          const b = o.box;
          if (b.maxX > box.minX && b.minX < box.maxX && b.maxY > box.minY && b.minY < box.maxY) n++;
        }
      }
    }
    return n;
  }
}

// Room kept between a name or value and anything else.
const LABEL_ROOM = 1.5;
// How far apart the lines of a name and the value under it are.
const LABEL_LINE = 13;

type Written = { label: Label; kind: 'name' | 'value' };
interface Choice {
  rank: number;
  texts: Written[];
  // Written inside the part's own box, as in the empty corners of an op-amp or the middle of a chip.
  inside?: boolean;
}

// The places a part's name and value may go, the usual ones first: above a part lying flat, beside
// one standing up, beside a transistor's body, and further out after that. A chip's name and value
// go each at a corner of its box (chipChoices).
function labelChoices(g: PartGeo, ink: Box): Choice[] {
  const two = !!g.value;
  const out: Choice[] = [];
  const block = (x: number, y: number, anchor: Label['anchor']): Written[] => [{ label: { x, y, anchor }, kind: 'name' }, ...(two ? [{ label: { x, y: y + LABEL_LINE, anchor }, kind: 'value' as const }] : [])];
  // The line the name is written on, for a block whose bottom (or top) is at y.
  const ending = (y: number) => (two ? y - TEXT.value.down - LABEL_LINE : y - TEXT.name.down);
  const starting = (y: number) => y + TEXT.name.up;
  const middle = g.y + (two ? -3 : 3);
  const above = (gap: number, dx = 0, anchor: Label['anchor'] = 'middle') => block(g.x + dx, ending(ink.minY - gap), anchor);
  const below = (gap: number, dx = 0, anchor: Label['anchor'] = 'middle') => block(g.x + dx, starting(ink.maxY + gap), anchor);
  const beside = (side: 1 | -1, gap: number, dy = 0) => block(side > 0 ? ink.maxX + gap : ink.minX - gap, middle + dy, side > 0 ? 'start' : 'end');
  const add = (texts: Written[], inside = false) => out.push({ rank: out.length, texts, ...(inside ? { inside } : {}) });
  const split = (x: number, y: number, anchor: Label['anchor'], vx: number, vy: number, vanchor: Label['anchor']): Written[] => [
    { label: { x, y, anchor }, kind: 'name' },
    { label: { x: vx, y: vy, anchor: vanchor }, kind: 'value' },
  ];
  const upright = g.rot === 90 || g.rot === 270;
  const legs = boxOf(g.pins.map((p) => p.at).concat([{ x: ink.minX, y: ink.minY }, { x: ink.maxX, y: ink.maxY }]));
  // Beside a part lying flat but clear of its legs and their wires: above or below the line they are on.
  const besideFlat = (side: 1 | -1, gap: number, up: boolean) => {
    const x = side > 0 ? legs.maxX + gap : legs.minX - gap;
    return block(x, up ? ending(g.y - 5) : starting(g.y + 5), side > 0 ? 'start' : 'end');
  };
  if (g.gate === 'opamp' && !upright) {
    // In the empty corners of the triangle, as before, then around it.
    const half = (g.box.maxY - g.box.minY) / 2;
    add([{ label: { x: g.x + 10, y: g.y - half + 2, anchor: 'start' }, kind: 'name' }, ...(two ? [{ label: { x: g.x + 10, y: g.y + half + 4, anchor: 'start' as const }, kind: 'value' as const }] : [])], true);
  } else if (g.gate && !upright) {
    // A gate's name above it and its part number below.
    add([{ label: { x: g.x, y: g.box.minY - 5, anchor: 'middle' }, kind: 'name' }, ...(two ? [{ label: { x: g.x, y: g.box.maxY + 13, anchor: 'middle' as const }, kind: 'value' as const }] : [])]);
  }
  if (g.symbol && !g.gate) {
    // A transistor and the like: beside its body, where its wires are fewest.
    for (const gap of [6, 14, 24, 36]) {
      for (const dy of [0, -5, 23, -18, 36]) for (const side of [1, -1] as const) add(beside(side, gap, dy));
      for (const dx of [0, -6, 6]) {
        add(below(gap, dx, dx < 0 ? 'start' : dx > 0 ? 'end' : 'middle'));
        add(above(gap, dx, dx < 0 ? 'start' : dx > 0 ? 'end' : 'middle'));
      }
    }
  } else if (upright) {
    for (const gap of [9, 17, 27, 40, 56]) {
      for (const dy of [0, -13, 13, -26, 26, -40, 40]) {
        for (const side of [1, -1] as const) add(beside(side, gap, dy));
        // Between parts close together, the name on one side and the value on the other, each
        // nearer its own part.
        if (two && dy === 0 && gap < 20) for (const side of [1, -1] as const) add(split(side > 0 ? ink.maxX + gap : ink.minX - gap, g.y + 3, side > 0 ? 'start' : 'end', side > 0 ? ink.minX - gap : ink.maxX + gap, g.y + 3, side > 0 ? 'end' : 'start'));
      }
    }
    for (const gap of [6, 16]) {
      for (const side of [1, -1] as const) {
        add(block(g.x + side * 6, ending(legs.minY - gap), side > 0 ? 'start' : 'end'));
        add(block(g.x + side * 6, starting(legs.maxY + gap), side > 0 ? 'start' : 'end'));
      }
    }
  } else {
    for (const gap of [6, 14, 24, 36, 50]) {
      for (const dx of [0, -10, 10, -20, 20, -32, 32]) {
        add(above(gap, dx));
        add(below(gap - 2, dx));
        // Between parts close together, the name above and the value below, as KiCad has them.
        if (two && dx === 0 && gap < 20) add(split(g.x, ink.minY - gap - TEXT.name.down, 'middle', g.x, ink.maxY + gap - 2 + TEXT.value.up, 'middle'));
      }
      for (const side of [1, -1] as const) for (const up of [true, false]) add(besideFlat(side, gap, up));
    }
  }
  return out;
}

// The places for a chip's name (`value` false) or value: at a corner of its box, above or below it,
// further out row by row; at last in the middle of the box.
function chipChoices(g: PartGeo, value: boolean): Choice[] {
  const { box } = g;
  const kind = value ? 'value' : 'name';
  const out: Choice[] = [];
  const rows = [0, 1].flatMap((k) => (value ? [{ y: box.maxY + 14 + 14 * k, side: 'bottom' as const }, { y: box.minY - 5 - 14 * k, side: 'top' as const }] : [{ y: box.minY - 5 - 14 * k, side: 'top' as const }, { y: box.maxY + 14 + 14 * k, side: 'bottom' as const }]));
  const length = (value ? g.value!.length : g.name.length) * TEXT[kind].letter;
  // Never in line with a leg on that side, however far out: it would seem to be written on its wire.
  const legs = (side: 'top' | 'bottom') => (g.chip!.sides[side] ?? []).map((p) => [p.at.x - 10, p.at.x + Math.max(10, 6 + String(p.number ?? '').length * TEXT.num.letter)] as const);
  for (const r of rows) {
    for (const anchor of ['start', 'end'] as const) {
      const [from, to] = anchor === 'start' ? [box.minX, box.minX + length] : [box.maxX - length, box.maxX];
      if (legs(r.side).some(([a, b]) => a < to && b > from)) continue;
      out.push({ rank: out.length, texts: [{ label: { x: anchor === 'start' ? box.minX : box.maxX, y: r.y, anchor }, kind }] });
    }
  }
  // Inside, between the names on the left and on the right and those at the top and bottom.
  const sides = g.chip!.sides;
  const names = (side: Side) => Math.max(0, ...(sides[side] ?? []).map((p) => p.name.length)) * PIN_LETTER;
  const x = (box.minX + 12 + names('left') + box.maxX - 12 - names('right')) / 2;
  const y = (box.minY + (sides.top?.length ? 16 : 0) + box.maxY - (sides.bottom?.length ? 16 : 0)) / 2;
  for (const dy of [0, -14, 14, -28, 28]) out.push({ rank: out.length + 40, texts: [{ label: { x, y: y + (value ? 10 : -4) + dy, anchor: 'middle' }, kind }], inside: true });
  // A module, whose legs have no numbers, has a small box and a long name (OLED-SSD1306). Where that fits
  // nowhere of those without covering something: beside the legs on that side, past the corner of the box.
  for (const r of g.pins.some((p) => p.number !== undefined) ? [] : rows) {
    const beside = legs(r.side);
    if (!beside.length) continue;
    out.push({ rank: out.length + 900, texts: [{ label: { x: Math.max(...beside.map((l) => l[1])) + 2, y: r.y, anchor: 'start' }, kind }] });
    out.push({ rank: out.length + 900, texts: [{ label: { x: Math.min(...beside.map((l) => l[0])) - 2, y: r.y, anchor: 'end' }, kind }] });
  }
  return out;
}

// Writes every part's name and value where nothing else is: not over another name or value, a part,
// a leg, a wire, a mark or a name at a wire, and nearer its own part than any other. Each goes to the
// first such place among its choices (labelChoices); where there is none, to the one over the fewest
// things.
function placeLabels(parts: PartGeo[], wires: Wire[], supplies: SupplyMark[], terminals: TerminalMark[], dots: Pt[]): void {
  const ink = new Ink();
  const inks = new Map(parts.map((g) => [g, inkOf(g)] as const));
  for (const g of parts) {
    ink.add(inks.get(g)!, g.key, true);
    for (const p of g.pins) ink.add(lineBox(legLine(g, p), 1), g.key);
    for (const b of pinTexts(g)) ink.add(b, g.key);
  }
  for (const w of wires) for (const l of lines(w.points)) ink.add(lineBox(l, 1));
  for (const t of terminals) {
    ink.add(lineBox(t.points, 1));
    const end = t.points[1];
    ink.add({ minX: end.x - 4, maxX: end.x + 4, minY: end.y - 4, maxY: end.y + 4 });
    for (const b of terminalBoxes(t)) ink.add(b);
  }
  for (const s of supplies) for (const b of markBoxes(s)) ink.add(b);
  for (const d of dots) ink.add({ minX: d.x - 4, maxX: d.x + 4, minY: d.y - 4, maxY: d.y + 4 });

  const place = (g: PartGeo, choices: Choice[]): Label[] => {
    const own = inks.get(g)!;
    const mine = boxOf(g.pins.map((p) => p.at).concat([{ x: own.minX, y: own.minY }, { x: own.maxX, y: own.maxY }]));
    let best: { cost: number; choice: Choice } | undefined;
    for (const choice of choices) {
      if (best && choice.rank >= best.cost) break;
      const boxes = choice.texts.map((t) => textBox(t.kind === 'name' ? g.name : g.value!, t.label, t.kind));
      let cost = choice.rank;
      for (const b of boxes) cost += 1000 * ink.over(grow(b, LABEL_ROOM), g.key, !!choice.inside);
      // Nearer another part than its own, it would be read as that one's.
      if (!choice.inside) {
        for (const b of boxes) {
          const near = Math.min(apartBy(b, own), apartBy(b, mine) + 4);
          if (parts.some((o) => o !== g && o.part !== g.part && apartBy(b, inks.get(o)!) < near - 1)) cost += 300;
        }
      }
      if (!best || cost < best.cost) best = { cost, choice };
    }
    const chosen = best!.choice;
    chosen.texts.forEach((t) => ink.add(textBox(t.kind === 'name' ? g.name : g.value!, t.label, t.kind), g.key));
    return chosen.texts.map((t) => t.label);
  };
  // Chips first, whose names have few places, then the others from the top left.
  const order = [...parts].sort((a, b) => Number(!a.chip) - Number(!b.chip) || Number(!a.symbol && !a.gate) - Number(!b.symbol && !b.gate) || a.y - b.y || a.x - b.x);
  for (const g of order) {
    if (g.chip) {
      const [name] = place(g, chipChoices(g, false));
      g.labels = { name, ...(g.value ? { value: place(g, chipChoices(g, true))[0] } : {}) };
      continue;
    }
    const choices = labelChoices(g, inks.get(g)!);
    const labels = place(g, choices);
    g.labels = { name: labels[0], ...(labels[1] ? { value: labels[1] } : {}) };
  }
}

// What the names and numbers of a chip's pins take up, inside its box and beside its legs (Chip
// and GateSymbol in Schematic.tsx).
function pinTexts(g: PartGeo): Box[] {
  const out: Box[] = [];
  if (g.chip) {
    const { box } = g;
    for (const [side, pins] of Object.entries(g.chip.sides) as [Side, PinGeo[]][]) {
      for (const p of pins) {
        const start = { x: p.out.x < 0 ? box.minX : p.out.x > 0 ? box.maxX : p.at.x, y: p.out.y < 0 ? box.minY : p.out.y > 0 ? box.maxY : p.at.y };
        const inside = { x: start.x - p.out.x * 6, y: start.y - p.out.y * 6 };
        out.push(textBox(p.name, { x: inside.x, y: inside.y + (side === 'top' ? 9 : side === 'bottom' ? -3 : 3.5), anchor: side === 'left' ? 'start' : side === 'right' ? 'end' : 'middle' }, 'pin'));
        if (p.number !== undefined) out.push(textBox(String(p.number), { x: (start.x + p.at.x) / 2 + (p.out.y !== 0 ? 5 : 0), y: (start.y + p.at.y) / 2 + (p.out.x !== 0 ? -4 : 3), anchor: p.out.y !== 0 ? 'start' : 'middle' }, 'num'));
      }
    }
  } else if (g.gate) {
    for (const p of g.pins) {
      if (p.number === undefined) continue;
      const at = { x: p.at.x - p.out.x * 8, y: p.at.y - p.out.y * 8 };
      out.push(textBox(String(p.number), { x: at.x + (p.out.y !== 0 ? 4 : 0), y: at.y + (p.out.x !== 0 ? -4 : 3), anchor: p.out.y !== 0 ? 'start' : 'middle' }, 'num'));
    }
  }
  return out;
}

// What a name printed at a wire takes up (Terminal in Schematic.tsx).
export function terminalBoxes(t: TerminalMark): Box[] {
  return terminalNames(t).map(({ name, at }) => textBox(name, at, 'terminal'));
}

// Where each name at a wire is written: past the end of its stub, or beside it.
export function terminalNames(t: TerminalMark): { name: string; at: Label }[] {
  const b = t.points[1];
  const across = (i: number) => 4 + (i - (t.names.length - 1) / 2) * 14;
  if (t.beside) return t.names.map((name, i) => ({ name, at: { x: b.x + t.beside! * 7, y: b.y + across(i), anchor: t.beside! > 0 ? 'start' : 'end' } }));
  const anchor = t.out.x < 0 ? 'end' : t.out.x > 0 ? 'start' : 'middle';
  return t.names.map((name, i) => {
    const line = t.out.y === 0 ? across(i) : t.out.y < 0 ? -8 - (t.names.length - 1 - i) * 14 : 16 + i * 14;
    return { name, at: { x: b.x + t.out.x * 8, y: b.y + line, anchor } };
  });
}

// `drawn`: the student draws it, so every leg is there to be wired and nothing turns by itself.
// With `power` false, a chip whose leftover pins are only its supply and ground gets no box for
// them: a small picture keeps its room for the circuit. A part that works either way round and
// looks the same both ways (PartGeo.swapped) is drawn the way its wires are tidiest (untangle),
// starting from the way it was placed, or the way `was` says it was drawn a moment ago; parts in
// `held` are drawn the way it says, whatever their wires.
export function drawSchematic(circuit: Circuit, catalog: Catalog, drawn = false, options: { power?: boolean; held?: Readonly<Record<string, boolean>>; was?: Readonly<Record<string, boolean>> } = {}): Drawing {
  const d = drawWith(circuit, catalog, drawn, options, true);
  // Parts lined up with the legs of others (nudge) may leave a wire no way but through a part: then
  // they stay where the reading put them, if that has fewer.
  if (!d.nudged || !wiresThrough(d.drawing)) return d.drawing;
  const kept = drawWith(circuit, catalog, drawn, options, false).drawing;
  return wiresThrough(kept) < wiresThrough(d.drawing) ? kept : d.drawing;
}

// How many times a wire runs through a part.
function wiresThrough(d: Drawing): number {
  return d.wires.reduce((n, w) => n + lines(w.points).reduce((m, [a, b]) => m + d.parts.filter((g) => crosses(a, b, g.box)).length, 0), 0);
}

function drawWith(circuit: Circuit, catalog: Catalog, drawn: boolean, { power = true, held, was }: { power?: boolean; held?: Readonly<Record<string, boolean>>; was?: Readonly<Record<string, boolean>> }, nudging: boolean): { drawing: Drawing; nudged: boolean } {
  const swapOf = (ref: string) => held?.[ref] ?? was?.[ref];
  const names = namesOf(circuit, catalog);
  const photo = drawn ? undefined : photoOf(circuit, catalog);
  const parts: PartGeo[] = [];
  const inPieces: { part: Part; entry: CatalogEntry }[] = [];
  const meanY = wireHeight(circuit, catalog);
  // Chips first: where their pins are decides which way round the other parts are drawn.
  const fixed = new Map<string, PartGeo[]>();
  const centreOf = (pin: string) => circuit.layout?.parts[pin.slice(0, pin.indexOf('.'))];
  circuit.parts.forEach((part, i) => {
    if (part.kind !== 'ic') return;
    const entry = part.part ? catalog.entry(part.part) : undefined;
    const units = circuit.layout?.units?.[part.ref];
    if (entry && !entry.gate && units?.length && units.every((u) => !u.gate)) {
      fixed.set(part.ref, units.map((d) => pieceGeometry(part, entry, d)));
      inPieces.push({ part, entry });
      return;
    }
    if (!units?.length || (entry && !entry.gate)) {
      fixed.set(part.ref, [withName(partGeometry(circuit, catalog, part, i, centreOf, drawn, swapOf(part.ref), photo), names)]);
      return;
    }
    const pieces = units.map((d) => gateGeometry(circuit, part, entry?.pins ?? readPins(circuit, part.ref), d, meanY));
    fixed.set(part.ref, pieces);
    if (entry) inPieces.push({ part, entry });
    else pieces[0].value = part.part;
  });
  const chipPins = new Map([...fixed.values()].flat().flatMap((g) => g.pins.map((p) => [p.id, p.at] as const)));
  const whereIs = (pin: string) => chipPins.get(pin) ?? centreOf(pin);
  circuit.parts.forEach((part, i) => parts.push(...(fixed.get(part.ref) ?? [withName(partGeometry(circuit, catalog, part, i, whereIs, drawn, swapOf(part.ref)), names)])));
  // Parts that work either way round, the way round their own wires are tidiest. Each is looked at
  // again after one of them turned over, until none does (or UNTANGLE_ROUNDS have gone by): then
  // drawing the same circuit again from where this one ends turns nothing over.
  for (const g of parts) if (g.chip) g.labels = chipLabels(g);
  const netOf = new Map(circuit.nets.flatMap((n) => n.pins.map((p) => [p, n.name] as const)));
  for (let round = 0, turned = true; turned && round < UNTANGLE_ROUNDS; round++) {
    turned = false;
    parts.forEach((g, i) => {
      if (g.swapped === undefined || held?.[g.part.ref] !== undefined) return;
      const other = withName(partGeometry(circuit, catalog, g.part, circuit.parts.indexOf(g.part), g.part.kind === 'ic' ? centreOf : whereIs, drawn, !g.swapped, photo), names);
      parts[i] = untangle(circuit, parts, i, g, other, netOf);
      if (parts[i] !== g) turned = true;
    });
  }
  // Two-legged parts lined up with the legs of the others (nudge).
  const nudged = !!photo && nudging && !circuit.layout?.sheet && nudge(circuit, parts, photo, new Map(circuit.nets.flatMap((n) => (circuit.supplies.some((s) => s.net === n.name) ? [] : n.pins.map((p) => [p, n.name] as const)))));
  // Power pins, and any other pin with a wire, that no gate shows.
  const wiredPins = new Set(circuit.nets.flatMap((n) => n.pins));
  const low = Math.max(0, ...parts.map((g) => g.box.maxY), ...parts.flatMap((g) => g.pins.map((p) => p.at.y)));
  let x = Math.min(...parts.map((g) => g.box.minX)) + 60;
  for (const { part, entry } of inPieces) {
    const shown = new Set(parts.flatMap((g) => g.pins.map((p) => p.id)));
    const left = (name: string) => {
      const type = entry.pins.find((p) => p.name === name)!.type;
      return !shown.has(`${part.ref}.${name}`) && (isPower(type) || wiredPins.has(`${part.ref}.${name}`));
    };
    const leftOver = entry.pins.filter((p) => p.type !== 'nc' && left(p.name));
    if (!leftOver.length || (!power && leftOver.every((p) => isPower(p.type)))) {
      parts.find((g) => g.part === part)!.value = part.part;
      continue;
    }
    const moved = circuit.layout?.power?.[part.ref];
    const box = chipGeometry(part, entry, moved ?? { x, y: low + 110 }, {}, left, { w: 100, h: 70 });
    box.key = `${part.ref}/power`;
    parts.push(box);
    if (!moved) x += box.box.maxX - box.box.minX + 60;
  }
  for (const g of parts) if (g.chip) g.labels = chipLabels(g);
  const pinAt = new Map(parts.flatMap((g) => g.pins.map((p) => [p.id, p] as const)));
  const supplyOf = new Map(circuit.supplies.map((s) => [s.net, s]));

  const wires: Wire[] = [];
  const supplies: SupplyMark[] = [];
  const route = router(parts, netOf);
  const named: Box[] = [];
  const namesAt = new Map<string, string[]>();
  for (const { name, pin } of circuit.terminals ?? []) namesAt.set(pin, [...(namesAt.get(pin) ?? []), ...nameLines(name)]);
  // Where the supply marks will most likely go (below), for the names at wires to keep clear of.
  const marked = namesAt.size
    ? circuit.supplies.flatMap((supply) => {
        const kind = supply.volts > 0 ? 'pos' : supply.volts < 0 ? 'neg' : 'gnd';
        const label = kind === 'gnd' ? '' : `${supply.volts > 0 ? '+' : ''}${supply.volts}V`;
        const pins = circuit.nets.find((n) => n.name === supply.net)?.pins.flatMap((id) => pinAt.get(id) ?? []) ?? [];
        return pins.flatMap((p) => markBoxes({ pin: p.id, at: p.at, kind, label, dir: p.out.y !== 0 ? (p.out.y > 0 ? 1 : -1) : kind === 'pos' ? -1 : 1 }));
      })
    : [];
  const terminals = [...namesAt].flatMap(([pin, names]) => {
    const at = pinAt.get(pin);
    if (!at) return [];
    const far = (p: PinGeo) => Math.abs(p.at.x - at.at.x) + Math.abs(p.at.y - at.at.y);
    const net = netOf.get(pin);
    const towards = circuit.nets
      .find((n) => n.name === net)
      ?.pins.flatMap((id) => (id === pin ? [] : (pinAt.get(id) ?? [])))
      .reduce<PinGeo | undefined>((best, p) => (best && far(best) <= far(p) ? best : p), undefined);
    const crowded = [...namesAt.keys()].some((other) => {
      const p = other !== pin && pinAt.get(other);
      return !!p && p.out.x === at.out.x && p.out.y === at.out.y && (at.out.x !== 0 ? p.at.x === at.at.x && Math.abs(p.at.y - at.at.y) < 14 * names.length : p.at.y === at.at.y && Math.abs(p.at.x - at.at.x) < 60);
    });
    const { out, length, beside, names: written } = freeSide(at, names, parts, [...named, ...marked], towards?.at, crowded);
    const end = { x: at.at.x + out.x * length, y: at.at.y + out.y * length };
    const points: [Pt, Pt] = [at.at, end];
    const mark: TerminalMark = { pin, names: written, points, out, ...(beside ? { beside } : {}) };
    route.take(net ?? `~${pin}`, points);
    // Other wires keep clear of the name.
    const name = boxOf(terminalBoxes(mark).flatMap((b) => [{ x: b.minX - 4, y: b.minY - 2 }, { x: b.maxX + 4, y: b.maxY + 2 }]));
    route.avoid(name);
    named.push(name, legBox({ ...at, at: end, out: { x: -out.x, y: -out.y } }), lineBox(points, 2));
    return [mark];
  });

  // Supply marks first, so that wires keep clear of them, and of names and values. Plus goes up and
  // the others down, unless that would run back into the part. A mark never lies over a part, a leg,
  // a name or another mark: then it goes straight on from its pin, or the other way.
  const taken: Box[] = [...parts.flatMap((g) => [g.box, ...labelSpots(g)]), ...named];
  // In a circuit read from a photo, a supply the photo drew as a line is drawn as one (railOf), with
  // one mark at its left end.
  const railed = new Set<string>();
  const rails: { wires: Wire[]; mark: SupplyMark }[] = [];
  for (const supply of photo ? circuit.supplies : []) {
    const net = circuit.nets.find((n) => n.name === supply.net);
    const rail = net && railOf(supply, net.pins.flatMap((id) => pinAt.get(id) ?? []), parts, taken);
    if (!rail) continue;
    const kind = supply.volts > 0 ? 'pos' : supply.volts < 0 ? 'neg' : 'gnd';
    const label = kind === 'gnd' ? '' : `${supply.volts > 0 ? '+' : ''}${supply.volts}V`;
    const along: Wire[] = rail.pins.slice(1).map((b, i) => {
      const a = rail.pins[i];
      return { net: supply.net, pins: [a.id, b.id], points: tidyPath([a.at, { x: a.at.x, y: rail.y }, { x: b.at.x, y: rail.y }, b.at]) };
    });
    for (const w of along) route.take(supply.net, w.points);
    // The mark at the left end of the line, clear of everything but the line itself.
    const first = rail.pins[0];
    const at = { x: first.at.x, y: rail.y };
    const near = [...taken, ...[...pinAt.values()].map(legBox)];
    const hits = (m: SupplyMark) => markBoxes(m).reduce((n, b) => n + near.filter((o) => meets(b, o)).length, 0);
    const ways: Pick<SupplyMark, 'dir' | 'side'>[] = kind === 'gnd' ? [{ dir: 1 }, { dir: 1, side: -1 }, { dir: -1, side: -1 }] : [{ dir: kind === 'pos' ? -1 : 1, side: -1 }, { dir: kind === 'pos' ? -1 : 1 }];
    const mark = ways.map((w): SupplyMark => ({ pin: first.id, at, kind, label, ...w })).reduce((best, m) => (hits(best) === 0 || hits(m) >= hits(best) ? best : m));
    for (const [a, b] of along.flatMap((w) => lines(w.points))) {
      const box = boxOf([a, b]);
      taken.push({ minX: box.minX - 1.5, maxX: box.maxX + 1.5, minY: box.minY - 1.5, maxY: box.maxY + 1.5 });
    }
    taken.push(...markBoxes(mark));
    for (const b of markBoxes(mark)) route.avoid(b);
    for (const p of rail.pins) railed.add(p.id);
    rails.push({ wires: along, mark });
    wires.push(...along);
    supplies.push(mark);
  }
  for (const net of circuit.nets) {
    const supply = supplyOf.get(net.name);
    if (!supply) continue;
    const kind = supply.volts > 0 ? 'pos' : supply.volts < 0 ? 'neg' : 'gnd';
    const label = kind === 'gnd' ? '' : `${supply.volts > 0 ? '+' : ''}${supply.volts}V`;
    for (const p of net.pins.flatMap((id) => (railed.has(id) ? [] : (pinAt.get(id) ?? [])))) {
      const dir = p.out.y !== 0 ? (p.out.y > 0 ? 1 : -1) : kind === 'pos' ? -1 : 1;
      const on = p.out.x > 0 ? 1 : -1;
      // Where the next pin of a chip would be in the way, the mark goes straight on.
      const tight = drawn && p.out.y === 0 && [...pinAt.values()].some((q) => q.at.x === p.at.x && (q.at.y - p.at.y) * dir > 0 && Math.abs(q.at.y - p.at.y) < 40);
      const ways: Pick<SupplyMark, 'dir' | 'side'>[] =
        p.out.y !== 0 ? [{ dir }, { dir, side: 1 }, { dir, side: -1 }] : tight ? [{ dir, side: on }, { dir }, { dir: -dir as 1 | -1 }] : [{ dir }, { dir, side: on }, { dir: -dir as 1 | -1 }];
      const near = [...taken, ...[...pinAt.values()].filter((q) => q !== p).map(legBox)];
      const hits = (m: SupplyMark) => markBoxes(m).reduce((n, b) => n + near.filter((o) => meets(b, o)).length, 0);
      const mark = ways.map((w): SupplyMark => ({ pin: p.id, at: p.at, kind, label, ...w })).reduce((best, m) => (hits(best) === 0 || hits(m) >= hits(best) ? best : m));
      supplies.push(mark);
      taken.push(...markBoxes(mark));
      if (mark.side) {
        const far = p.at.x + mark.side * (kind === 'gnd' ? 22 : 18 + label.length * 7);
        route.avoid({ minX: Math.min(p.at.x, far) + 1, maxX: Math.max(p.at.x, far) - 1, minY: p.at.y - 9, maxY: p.at.y + 9 });
        continue;
      }
      const end = p.at.y + mark.dir * (kind === 'gnd' ? 20 : 26);
      route.avoid({ minX: p.at.x - 14, maxX: p.at.x + 14, minY: Math.min(p.at.y, end) + 1, maxY: Math.max(p.at.y, end) - 1 });
    }
  }
  for (const g of parts) for (const box of labelSpots(g)) route.avoid(box, 10);
  // Wires keep clear of the numbers beside the legs of chips, too.
  for (const g of parts) if (g.chip || g.gate) for (const box of pinTexts(g)) if (!meets(box, g.box, 0)) route.avoid(box, 10);

  for (const net of circuit.nets) {
    const pins = net.pins.flatMap((id) => pinAt.get(id) ?? []);
    if (supplyOf.has(net.name)) continue;

    // Kruskal over Manhattan distance; a doubted connection goes in first so it is drawn
    // as its own wire the student can see and decide on. When a doubt says which pins leave
    // if it is removed, no other wire may cross into them, so the doubted wire is the only
    // bridge and removing it does what the drawing shows. Should those fences ever leave a
    // pin unreachable, a second pass connects it anyway.
    const edges: { a: number; b: number; w: number; doubt?: number }[] = [];
    for (let i = 0; i < pins.length; i++) {
      for (let j = i + 1; j < pins.length; j++) {
        const d = circuit.doubts?.findIndex(
          (x) => (x.pins[0] === pins[i].id && x.pins[1] === pins[j].id) || (x.pins[1] === pins[i].id && x.pins[0] === pins[j].id),
        );
        const w = Math.abs(pins[i].at.x - pins[j].at.x) + Math.abs(pins[i].at.y - pins[j].at.y);
        edges.push({ a: i, b: j, w: d !== undefined && d >= 0 ? -1 : w, doubt: d !== undefined && d >= 0 ? d : undefined });
      }
    }
    edges.sort((p, q) => p.w - q.w);
    const fences = (circuit.doubts ?? [])
      .filter((d) => d.away && net.pins.includes(d.pins[0]) && net.pins.includes(d.pins[1]))
      .map((d) => new Set(d.away));
    const fenced = (e: { a: number; b: number }) => fences.some((f) => f.has(pins[e.a].id) !== f.has(pins[e.b].id));
    const parent = pins.map((_, i) => i);
    const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
    for (const e of [...edges.filter((x) => x.doubt !== undefined || !fenced(x)), ...edges]) {
      const ra = find(e.a);
      const rb = find(e.b);
      if (ra === rb) continue;
      parent[ra] = rb;
      const a = pins[e.a];
      const b = pins[e.b];
      const points = route.between(net.name, a, b);
      wires.push({ net: net.name, pins: [a.id, b.id], points, doubt: e.doubt });
    }
  }

  const dots = junctions(parts, netOf, [
    ...wires,
    ...terminals.map((t) => ({ net: netOf.get(t.pin) ?? '', points: t.points })),
  ]);
  placeLabels(parts, wires, supplies, terminals, dots);

  const all = [...parts.flatMap((g) => [g.box, ...g.pins.map((p) => ({ minX: p.at.x, maxX: p.at.x, minY: p.at.y, maxY: p.at.y }))]), ...terminals.flatMap(terminalBoxes), ...rails.flatMap((r) => [...markBoxes(r.mark), ...r.wires.flatMap((w) => w.points.map((p) => ({ minX: p.x, maxX: p.x, minY: p.y, maxY: p.y })))])];
  const margin = VIEW_MARGIN;
  const view = all.length === 0 ? { minX: 0, maxX: 0, minY: 0, maxY: 0 } : {
    minX: Math.min(...all.map((b) => b.minX)) - margin,
    maxX: Math.max(...all.map((b) => b.maxX)) + margin,
    minY: Math.min(...all.map((b) => b.minY)) - margin,
    maxY: Math.max(...all.map((b) => b.maxY)) + margin,
  };
  const inked = [...all, ...parts.flatMap(labelBoxes), ...supplies.flatMap(markBoxes), ...wires.flatMap((w) => w.points.map((p) => ({ minX: p.x, maxX: p.x, minY: p.y, maxY: p.y })))];
  const ink = inked.length === 0 ? view : boxOf(inked.flatMap((b) => [{ x: b.minX, y: b.minY }, { x: b.maxX, y: b.maxY }]));
  const left = leftOpen(circuit);
  const pins = parts.flatMap((g) => g.pins);
  return { drawing: { parts, pins, wires, dots, supplies, terminals, open: pins.filter((p) => left.has(p.id)).map((p) => p.at), view, ink }, nudged };
}

// What is shown with the part (or the unit of a chip) drawn as `key` while the student is asked about
// it, so that the eye can follow where its legs go, as far as the ring around it on the photo reaches:
// each wire from one of its legs, up to the first place another branch joins it (a dot), another
// leg, or the edge of that area, whichever comes first (`stretches`, cut there, mid-line if need
// be); the names at its own legs, and the supply marks at them.
export interface AskedInk {
  stretches: { wire: number; points: Pt[] }[];
  supplies: Set<number>;
  terminals: Set<string>;
}

// Without a ring to go by (no photo), the area reaches this far past the symbol and its legs.
export const ASK_REACH = 20;

// The ring around a part on the photo (PhotoSheet: `wide` times the shorter of the photo's width and
// 1.4 times its height, in pixels), as half-widths across and down in the drawing's units: a place in
// the photo, 0 to 1000 across and down, is `scale` units to each (SchematicLayout.scale).
export function ringReach(wide: number, photo: { width: number; height: number }, scale: { x: number; y: number }): Pt {
  const r = wide * Math.min(photo.width, photo.height * 1.4);
  return { x: (r / photo.width) * 1000 * scale.x, y: (r / photo.height) * 1000 * scale.y };
}

// `reach`: the ring's half-widths around the part's middle (ringReach); the area is that ring and
// the symbol with its legs, ASK_REACH past them.
export function askedInk(d: Drawing, key: string | undefined, reach?: Pt): AskedInk {
  const ink: AskedInk = { stretches: [], supplies: new Set(), terminals: new Set() };
  const g = key === undefined ? undefined : d.parts.find((x) => x.key === key);
  if (!g) return ink;
  const legs = new Set(g.pins.map((p) => p.id));
  const own = grow(boxOf([...g.pins.map((p) => p.at), { x: g.box.minX, y: g.box.minY }, { x: g.box.maxX, y: g.box.maxY }]), ASK_REACH);
  const inside = (p: Pt) =>
    (p.x >= own.minX && p.x <= own.maxX && p.y >= own.minY && p.y <= own.maxY) || (!!reach && reach.x > 0 && reach.y > 0 && ((p.x - g.x) / reach.x) ** 2 + ((p.y - g.y) / reach.y) ** 2 <= 1);
  // Where a stretch stops: where another branch joins, or at another leg.
  const stops = [...d.dots, ...d.pins.filter((p) => !legs.has(p.id)).map((p) => p.at)];
  const seen = new Set<string>();
  d.wires.forEach((w, wire) => {
    w.pins.forEach((pin, end) => {
      if (!legs.has(pin)) return;
      const points = end === 0 ? w.points : [...w.points].reverse();
      const stretch: Pt[] = [points[0]];
      for (let i = 1; i < points.length; i++) {
        const [a, b] = [points[i - 1], points[i]];
        const length = Math.abs(b.x - a.x) + Math.abs(b.y - a.y);
        const along = (t: number): Pt => (length ? { x: a.x + ((b.x - a.x) * t) / length, y: a.y + ((b.y - a.y) * t) / length } : a);
        let [to, cut] = [length, false];
        for (const s of stops) {
          const t = Math.abs(s.x - a.x) + Math.abs(s.y - a.y);
          if (t > 0 && t <= to && isOn(s, [a, b])) [to, cut] = [t, true];
        }
        // Out of the area: up to its edge, to half a unit.
        for (let t = 0.5; t <= to; t += 0.5) {
          if (inside(along(t))) continue;
          [to, cut] = [t - 0.5, true];
          break;
        }
        if (to > 0) stretch.push(along(to));
        if (cut) break;
      }
      const id = JSON.stringify(stretch);
      if (stretch.length < 2 || seen.has(id)) return;
      seen.add(id);
      ink.stretches.push({ wire, points: stretch });
    });
  });
  d.supplies.forEach((s, i) => legs.has(s.pin) && ink.supplies.add(i));
  for (const t of d.terminals) if (legs.has(t.pin)) ink.terminals.add(t.pin);
  return ink;
}
