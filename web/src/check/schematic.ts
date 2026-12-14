// Turns a circuit (with the layout read from the image) into a clean schematic drawing:
// part symbols where they sat in the image, supply pins as +V / ground marks, and every
// other net drawn as straight wires along a minimum spanning tree of its pins. Chips drawn
// gate by gate keep their gates; the pins that belong to no gate go in a box underneath.
// Units are schematic units: one grid step = 10.

import { SAME_ENDS } from '../../../core/src/circuit.ts';
import type { Circuit, Part, SchematicLayout } from '../../../core/src/circuit.ts';
import { inUnit, roleOf } from '../../../core/src/chip-units.ts';
import { symbolOf } from '../../../core/src/devices.ts';
import type { DeviceSymbol } from '../../../core/src/devices.ts';
import type { Catalog, CatalogEntry, Gate } from '../../../core/src/catalog.ts';
import { firstPlaces, onGrid, sideCounts } from '../../../core/src/places.ts';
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
  view: Box;
  // All that is drawn, roughly, with no room around it: the parts, their legs and labels, the wires,
  // the marks and the names. What shape the drawing is.
  ink: Box;
}

// Pin layout of two-legged symbols, drawn along +x before rotation.
const TWO_PIN: Record<string, { names: [string, string]; half: number; body: Box }> = {
  resistor: { names: ['1', '2'], half: 30, body: { minX: -20, maxX: 20, minY: -8, maxY: 8 } },
  capacitor: { names: ['1', '2'], half: 20, body: { minX: -5, maxX: 5, minY: -12, maxY: 12 } },
  'capacitor-polarized': { names: ['+', '-'], half: 20, body: { minX: -8, maxX: 5, minY: -12, maxY: 12 } },
  inductor: { names: ['1', '2'], half: 30, body: { minX: -20, maxX: 20, minY: -7, maxY: 4 } },
  photoresistor: { names: ['1', '2'], half: 30, body: { minX: -20, maxX: 20, minY: -18, maxY: 8 } },
  thermistor: { names: ['1', '2'], half: 30, body: { minX: -20, maxX: 20, minY: -14, maxY: 14 } },
  led: { names: ['A', 'K'], half: 20, body: { minX: -9, maxX: 9, minY: -10, maxY: 10 } },
  diode: { names: ['A', 'K'], half: 20, body: { minX: -9, maxX: 9, minY: -10, maxY: 10 } },
  zener: { names: ['A', 'K'], half: 20, body: { minX: -9, maxX: 13, minY: -13, maxY: 13 } },
  diac: { names: ['1', '2'], half: 20, body: { minX: -7, maxX: 7, minY: -13, maxY: 13 } },
  photodiode: { names: ['A', 'K'], half: 20, body: { minX: -9, maxX: 15, minY: -22, maxY: 10 } },
  phototransistor: { names: ['C', 'E'], half: 20, body: { minX: -12, maxX: 12, minY: -10, maxY: 24 } },
  microphone: { names: ['+', '-'], half: 20, body: { minX: -17, maxX: 11, minY: -12, maxY: 12 } },
  battery: { names: ['+', '-'], half: 20, body: { minX: -12, maxX: 4, minY: -19, maxY: 12 } },
  lamp: { names: ['1', '2'], half: 20, body: { minX: -10, maxX: 10, minY: -10, maxY: 10 } },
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
  const numberOf = (n: string) => entry?.pins.find((p) => p.name === n)?.number;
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
  const wide = (list: string[]) => Math.max(0, ...list.map((n) => n.length)) * PIN_LETTER;
  const apart = Math.max(40, Math.ceil((wide([...sides.top, ...sides.bottom]) + 10) / 20) * 20);
  const twenties = (n: number) => Math.ceil(n / 20) * 20;
  const w = Math.max(min.w, twenties(Math.max(Math.max(sides.top.length, sides.bottom.length) * apart + 40, 12 + wide(sides.left) + 16 + wide(sides.right))));
  let h = Math.max(min.h, Math.max(sides.left.length, sides.right.length) * 20 + 20);
  // A name at the top or bottom keeps clear of the side names in the row nearest it, or the box
  // grows a row.
  const meetsRow = (band: 'top' | 'bottom') =>
    sides[band].some((n, i) => {
      const x = (i - (sides[band].length - 1) / 2) * apart;
      const [from, to] = [x - (n.length * PIN_LETTER) / 2 - 4, x + (n.length * PIN_LETTER) / 2 + 4];
      return (['left', 'right'] as const).some((side) => {
        const list = sides[side];
        const row = band === 'top' ? list[0] : list.at(-1);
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
        const [from, to] = [offsets[band][i] - (n.length * PIN_LETTER) / 2 - 4, offsets[band][i] + (n.length * PIN_LETTER) / 2 + 4];
        return (['left', 'right'] as const).some((side) => {
          const ys = offsets[side];
          const k = band === 'top' ? 0 : ys.length - 1;
          if (!ys.length || Math.abs(ys[k] - edge[band]) >= 24) return false;
          const row = sides[side][k];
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
      const pin: PinGeo = { id: `${part.ref}.${name}`, at: { x: place.x + local.x, y: place.y + local.y }, out: SIDE_OUT[side], name, number: numberOf(name) };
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

export function photoOf(circuit: Circuit, catalog: Catalog): Photo | undefined {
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
      pieces.push({ key: part.ref, ...spots[0], room, ...(entry && room === 'chip' ? { sides: sideCounts(entry.pins, layout.sides?.[part.ref], entry.family === 'controller') } : {}) });
    }
  }
  firstPlaces(pieces, scale).places.forEach((p, i) => first.set(pieces[i].key, p));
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
    const given = regulator ? { left: ['IN', 'INPUT'], right: ['OUT', 'OUTPUT'], bottom: ['GND', 'ADJUST'], ...read } : read;
    const plan = photo && entry && (!entry.family || regulator) ? photoChip(circuit, part, entry, given, photo) : undefined;
    if (regulator) return chipGeometry(part, entry, place, plan?.sides ?? given, () => true, { w: 140, h: 60 }, plan?.aims);
    return chipGeometry(part, entry, place, plan?.sides ?? given, () => true, entry?.family ? { w: 120, h: 60 } : { w: 140, h: 80 }, plan?.aims);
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

// Does an axis-aligned segment pass through the inside of a box?
function crosses(a: Pt, b: Pt, box: Box): boolean {
  if (a.y === b.y) {
    return a.y > box.minY && a.y < box.maxY && Math.max(a.x, b.x) > box.minX && Math.min(a.x, b.x) < box.maxX;
  }
  return a.x > box.minX && a.x < box.maxX && Math.max(a.y, b.y) > box.minY && Math.min(a.y, b.y) < box.maxY;
}

// Where a symbol's name and value are written (as in Schematic.tsx), roughly.
function labelBoxes(g: PartGeo): Box[] {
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

// Which way a name leaves its pin: straight on, unless it would be written over another part.
function freeSide(pin: PinGeo, names: string[], parts: PartGeo[]): Pt {
  const { at, out } = pin;
  const wide = 8 + Math.max(...names.map((n) => n.length)) * 7;
  const hits = (d: Pt) => {
    const end = { x: at.x + d.x * (50 + wide), y: at.y + d.y * (54 + names.length * 14) };
    const side = { x: d.x === 0 ? wide / 2 : 0, y: d.y === 0 ? 7 * names.length : 0 };
    const box = { minX: Math.min(at.x, end.x) - side.x, maxX: Math.max(at.x, end.x) + side.x, minY: Math.min(at.y, end.y) - side.y, maxY: Math.max(at.y, end.y) + side.y };
    const over = (b: Box) => b.maxX > box.minX && b.minX < box.maxX && b.maxY > box.minY && b.minY < box.maxY;
    return parts.filter((g) => !g.pins.includes(pin) && [g.box, ...labelBoxes(g)].some(over)).length;
  };
  const ways = [out, { x: out.y, y: -out.x }, { x: -out.y, y: out.x }];
  return ways.reduce((best, d) => (hits(d) < hits(best) ? d : best));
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
    for (const x of all) for (const box of labelBoxes(x)) route.avoid(box, 10);
    const [p, q] = ends.map(([net, from, to]) => lines(route.between(net, from, to)));
    const length = [...(p ?? []), ...(q ?? [])].reduce((n, [s, t]) => n + Math.abs(s.x - t.x) + Math.abs(s.y - t.y), reach);
    return { crossings: p && q ? p.reduce((n, l) => n + q.filter((m) => across(l, m) || shared(l, m) > 0).length, 0) : 0, length };
  };
  const [a, b] = [judge(now), judge(other)];
  return (a.crossings !== b.crossings ? b.crossings < a.crossings : b.length < a.length - 20) ? other : now;
}

const UNTANGLE_ROUNDS = 4;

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
export function railOf(supply: { volts: number }, pins: PinGeo[], parts: PartGeo[], taken: Box[]): { y: number; pins: PinGeo[] } | undefined {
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

// `drawn`: the student draws it, so every leg is there to be wired and nothing turns by itself.
// With `power` false, a chip whose leftover pins are only its supply and ground gets no box for
// them: a small picture keeps its room for the circuit. A part that works either way round and
// looks the same both ways (PartGeo.swapped) is drawn the way its wires are tidiest (untangle),
// starting from the way it was placed, or the way `was` says it was drawn a moment ago; parts in
// `held` are drawn the way it says, whatever their wires.
export function drawSchematic(circuit: Circuit, catalog: Catalog, drawn = false, { power = true, held, was }: { power?: boolean; held?: Readonly<Record<string, boolean>>; was?: Readonly<Record<string, boolean>> } = {}): Drawing {
  const swapOf = (ref: string) => held?.[ref] ?? was?.[ref];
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
      fixed.set(part.ref, [partGeometry(circuit, catalog, part, i, centreOf, drawn, swapOf(part.ref), photo)]);
      return;
    }
    const pieces = units.map((d) => gateGeometry(circuit, part, entry?.pins ?? readPins(circuit, part.ref), d, meanY));
    fixed.set(part.ref, pieces);
    if (entry) inPieces.push({ part, entry });
    else pieces[0].value = part.part;
  });
  const chipPins = new Map([...fixed.values()].flat().flatMap((g) => g.pins.map((p) => [p.id, p.at] as const)));
  const whereIs = (pin: string) => chipPins.get(pin) ?? centreOf(pin);
  circuit.parts.forEach((part, i) => parts.push(...(fixed.get(part.ref) ?? [partGeometry(circuit, catalog, part, i, whereIs, drawn, swapOf(part.ref))])));
  // Parts that work either way round, the way round their own wires are tidiest. Each is looked at
  // again after one of them turned over, until none does (or UNTANGLE_ROUNDS have gone by): then
  // drawing the same circuit again from where this one ends turns nothing over.
  for (const g of parts) if (g.chip) g.labels = chipLabels(g);
  const netOf = new Map(circuit.nets.flatMap((n) => n.pins.map((p) => [p, n.name] as const)));
  for (let round = 0, turned = true; turned && round < UNTANGLE_ROUNDS; round++) {
    turned = false;
    parts.forEach((g, i) => {
      if (g.swapped === undefined || held?.[g.part.ref] !== undefined) return;
      const other = partGeometry(circuit, catalog, g.part, circuit.parts.indexOf(g.part), g.part.kind === 'ic' ? centreOf : whereIs, drawn, !g.swapped, photo);
      parts[i] = untangle(circuit, parts, i, g, other, netOf);
      if (parts[i] !== g) turned = true;
    });
  }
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
  const boxes = parts.map((g) => g.box);
  const supplyOf = new Map(circuit.supplies.map((s) => [s.net, s]));

  const wires: Wire[] = [];
  const supplies: SupplyMark[] = [];
  const route = router(parts, netOf);
  const named: Box[] = [];
  const namesAt = new Map<string, string[]>();
  for (const { name, pin } of circuit.terminals ?? []) namesAt.set(pin, [...(namesAt.get(pin) ?? []), ...nameLines(name)]);
  const terminals = [...namesAt].flatMap(([pin, names]) => {
    const at = pinAt.get(pin);
    if (!at) return [];
    const out = freeSide(at, names, parts);
    const end = { x: at.at.x + out.x * 50, y: at.at.y + out.y * 50 };
    const points: [Pt, Pt] = [at.at, end];
    route.take(netOf.get(pin) ?? `~${pin}`, points);
    // Other wires keep clear of the name.
    const far = { x: end.x + out.x * 32, y: end.y + out.y * 24 };
    const name = { minX: Math.min(end.x, far.x) - (out.x === 0 ? 14 : 0), maxX: Math.max(end.x, far.x) + (out.x === 0 ? 14 : 0), minY: Math.min(end.y, far.y) - 8 * names.length, maxY: Math.max(end.y, far.y) + 8 * names.length };
    route.avoid(name);
    named.push(name, legBox({ ...at, at: end, out: { x: -out.x, y: -out.y } }));
    return [{ pin, names, points, out }];
  });

  // Supply marks first, so that wires keep clear of them, and of names and values. Plus goes up and
  // the others down, unless that would run back into the part. A mark never lies over a part, a leg,
  // a name or another mark: then it goes straight on from its pin, or the other way.
  const taken: Box[] = [...parts.flatMap((g) => [g.box, ...labelBoxes(g)]), ...named];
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
  for (const g of parts) for (const box of labelBoxes(g)) route.avoid(box, 10);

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

  const all = [...parts.flatMap((g) => [g.box, ...g.pins.map((p) => ({ minX: p.at.x, maxX: p.at.x, minY: p.at.y, maxY: p.at.y }))]), ...terminals.map(({ points: [, e], out, names }) => {
    const wide = 8 + Math.max(...names.map((n) => n.length)) * 7;
    return { minX: e.x + Math.min(0, out.x * wide), maxX: e.x + Math.max(0, out.x * wide), minY: e.y - names.length * 7, maxY: e.y + names.length * 7 };
  }), ...rails.flatMap((r) => [...markBoxes(r.mark), ...r.wires.flatMap((w) => w.points.map((p) => ({ minX: p.x, maxX: p.x, minY: p.y, maxY: p.y })))])];
  const margin = VIEW_MARGIN;
  const view = all.length === 0 ? { minX: 0, maxX: 0, minY: 0, maxY: 0 } : {
    minX: Math.min(...all.map((b) => b.minX)) - margin,
    maxX: Math.max(...all.map((b) => b.maxX)) + margin,
    minY: Math.min(...all.map((b) => b.minY)) - margin,
    maxY: Math.max(...all.map((b) => b.maxY)) + margin,
  };
  const inked = [...all, ...parts.flatMap(labelBoxes), ...supplies.flatMap(markBoxes), ...wires.flatMap((w) => w.points.map((p) => ({ minX: p.x, maxX: p.x, minY: p.y, maxY: p.y })))];
  const ink = inked.length === 0 ? view : boxOf(inked.flatMap((b) => [{ x: b.minX, y: b.minY }, { x: b.maxX, y: b.maxY }]));
  return { parts, pins: parts.flatMap((g) => g.pins), wires, dots, supplies, terminals, view, ink };
}
