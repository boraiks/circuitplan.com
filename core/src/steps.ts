// Turns a placement into the build guide: one action per step, in an order that works
// with real hands: rails, chips, then the wires and the parts from lowest to tallest, then a
// check before the supply goes on. Flat wires go in before the parts, which lie on top of them;
// jumper wires after the parts, so that their arches are not in the way of hands and eyes. The
// wires from a board beside the breadboard are always jumper wires, so they always come last.

import { fromUsb, malePins, whereOn } from './beside.ts';
import { batteryPower, batteryVolts } from './battery.ts';
import { withBoardPower } from './boards.ts';
import { leftOpen } from './circuit.ts';
import type { Circuit, PartKind } from './circuit.ts';
import { checkedBy } from './catalog.ts';
import type { Catalog, CatalogEntry, Family } from './catalog.ts';
import { isThreeLegged } from './devices.ts';
import { BOTTOM_ROWS, DEFAULT_RAIL_ORDER, flatLine, halfOf, hole, pointKey, printedHole, printedRow, railHalf, rowY, TOP_ROWS } from './board.ts';
import type { Hole, Lettering, Point, RailName, RailOrder, RowLetter } from './board.ts';
import { resistorBands } from './bands.ts';
import type { BandColor } from './bands.ts';
import { lineCrosses, partFootprint } from './bodies.ts';
import { expected } from './expect.ts';
import type { LedBehaviour } from './expect.ts';
import { leadEnds, reachOf } from './leads.ts';
import type { LeadEnd } from './leads.ts';
import { powerOf, powerReminder } from './mains.ts';
import { compareRefs, MOUNTS } from './mounting.ts';
import { listed } from './naming.ts';
import { bodyOf } from './packages.ts';
import type { BesidePackage, PackageType } from './packages.ts';
import { joinsRails } from './place.ts';
import type { Placement, PlacedJumper } from './place.ts';
import { capacitance, formatFarads, formatHenries, formatOhms, parseValue } from './values.ts';

// Jumpers: with flat wires, the jumper wires from a board beside the breadboard, after the parts.
export type StepGroup = 'Kit' | 'Power' | 'Chips' | 'Wires' | 'Parts' | 'Jumpers' | 'Check';
export const STEP_GROUPS: readonly StepGroup[] = ['Kit', 'Power', 'Chips', 'Wires', 'Parts', 'Check'];

// The groups in the order these steps take them: with jumper wires the parts come before the wires.
export function groupOrder(steps: BuildStep[]): readonly StepGroup[] {
  const parts = steps.findIndex((s) => s.group === 'Parts');
  const wires = steps.findIndex((s) => s.group === 'Wires');
  const order: readonly StepGroup[] = parts >= 0 && wires >= 0 && parts < wires ? ['Kit', 'Power', 'Chips', 'Parts', 'Wires', 'Check'] : STEP_GROUPS;
  // Only those with a step in them: many boards need no wire between their rails.
  return [...order.slice(0, -1), 'Jumpers' as const, 'Check' as const].filter((g) => steps.some((s) => s.group === g));
}

// One line of the parts list: what it is, how many, and enough to draw it.
export interface KitItem {
  kind: 'board' | 'supply' | 'usb' | 'adapter' | Family | PartKind | 'wire';
  // Parts with fixed feet: the shape to draw.
  pack?: PackageType;
  label: string;
  count: number;
  bands?: BandColor[];
  colour?: string; // wires and LEDs
}

// The datasheet of one part, open at its pins: which parts on the board it is of, and what they are.
export interface Datasheet {
  refs: string[];
  kind: string;
  url: string;
}

export interface BuildStep {
  group: StepGroup;
  title: string;
  detail: string;
  // Where it goes, as short labels for the step card ("e5-e8", "h13", "top + rail").
  at: string[];
  notes: string[];
  // What the 3D view shows as the active item, and which holes get a target ring.
  item?: { type: 'ic' | 'part' | 'jumper'; id: string };
  targets: Point[];
  checklist?: string[];
  // The line of the checklist that asks to compare pins with a datasheet, and where each one is.
  compare?: { line: string; sheets: Datasheet[] };
  // Power on: the leads of the supply or battery, and the boards (their refs) a USB cable goes into.
  power?: { leads: LeadEnd[]; usb: string[] };
  // The parts list (first step only), and what this step uses.
  kit?: KitItem[];
  need?: KitItem;
  // The last step: what the finished circuit does, and what to look at if it doesn't.
  finish?: { leds: Record<string, LedBehaviour>; see: string[]; look: string[] };
}

// The parts a wrong pin can burn, and what the checklist calls them: never by a part number, which
// the student may not have seen. A button, a switch, a trimmer, a speaker, a buzzer or a display is
// left out: the checklist is short, and those are told apart by hand or only show it wrong.
const COMPARED: Partial<Record<Family, string>> = {
  controller: 'board',
  transistor: 'transistor',
  mosfet: 'transistor',
  jfet: 'transistor',
  ujt: 'transistor',
  put: 'transistor',
  scr: 'SCR',
  triac: 'triac',
  regulator: 'regulator',
  sensor: 'sensor',
  relay: 'relay',
};

// "U1, U2 and Q1", and three or more in a row as "U1 to U5".
export function refRanges(refs: string[]): string {
  const runs: string[][] = [];
  for (const ref of [...refs].sort(compareRefs)) {
    const last = runs.at(-1)?.at(-1)?.match(/^(\D+)(\d+)$/);
    if (last && ref === `${last[1]}${Number(last[2]) + 1}`) runs.at(-1)!.push(ref);
    else runs.push([ref]);
  }
  return listed(runs.flatMap((run) => (run.length > 2 ? [`${run[0]} to ${run.at(-1)}`] : run)));
}

// What a link to one says: "U1 and U2 chip datasheet".
export const sheetName = (s: Datasheet): string => `${refRanges(s.refs)} ${s.kind} datasheet`;

// One line however many parts only AI has read so far, with one datasheet for parts that share it.
function comparePins(ics: { ref: string; part: string }[], catalog: Catalog): BuildStep['compare'] {
  const sheets = new Map<string, Datasheet>();
  for (const { ref, part } of [...ics].sort((a, b) => compareRefs(a.ref, b.ref))) {
    const entry = catalog.entry(part)!;
    const kind = entry.family ? COMPARED[entry.family] : 'chip';
    if (!kind || checkedBy(entry) !== 'ai') continue;
    const sheet = sheets.get(part) ?? { refs: [], kind, url: `${entry.source.url}#page=${entry.source.pinoutPage}` };
    sheet.refs.push(ref);
    sheets.set(part, sheet);
  }
  const all = [...sheets.values()];
  const refs = all.flatMap((s) => s.refs);
  if (!refs.length) return undefined;
  const what = refs.length === 1 ? `${refs[0]}'s pins against its datasheet` : `the pins of ${refRanges(refs)} against their ${all.length === 1 ? 'datasheet' : 'datasheets'}`;
  return { line: `Check ${what}: only AI has checked them.`, sheets: all };
}

const railLabel = (rail: RailName, placement: Placement): string => {
  const side = railHalf(rail) === 'top' ? 'top' : 'bottom';
  const colour = rail.endsWith('+') ? 'red' : 'blue';
  const net = placement.rails[rail];
  const supply = placement.supplies.find((s) => s.net === net);
  const volts = supply ? (supply.volts === 0 ? 'ground' : `${supply.volts > 0 ? '+' : ''}${supply.volts} V`) : '';
  return `${side} ${colour} rail${volts ? ` (${volts})` : ''}`;
};

// The voltage of a red rail that carries a minus supply, said plainly in the steps.
const minusOn = (rail: RailName, placement: Placement): number | undefined => {
  const volts = placement.supplies.find((s) => s.net === placement.rails[rail])?.volts;
  return rail.endsWith('+') && volts !== undefined && volts < 0 ? volts : undefined;
};
const minusWords = (rail: RailName, placement: Placement, volts: number) =>
  `The ${railLabel(rail, placement).split(' (')[0]} carries ${volts} V, the minus supply, not plus. It is not the blue rail next to it, which is ground.`;

// A hole by the name `name` gives it, a rail by its colour, a pin of a board beside the breadboard
// by what is printed by that pin.
const pointLabel = (p: Point, placement: Placement, name: (h: Hole) => string): string =>
  p.kind === 'hole' ? name(p) : p.kind === 'rail' ? railLabel(p.rail, placement) : `${p.ref} ${p.mark}`;

// Wire colours by convention: red for the positive supply, black for ground.
function wireColour(j: PlacedJumper, placement: Placement): string {
  const supply = placement.supplies.find((s) => s.net === j.net);
  if (supply) return supply.volts > 0 ? 'red' : supply.volts === 0 ? 'black' : 'blue';
  return 'any other colour';
}

// What one placed part looks like on the parts list.
function partItem(kind: string, value: string | undefined): KitItem {
  const v = parseValue(value ?? '');
  switch (kind) {
    case 'resistor':
      return { kind, label: v !== undefined ? formatOhms(v) : (value ?? ''), count: 1, bands: v !== undefined ? resistorBands(v) : undefined };
    case 'capacitor':
    case 'capacitor-polarized': {
      // A value without its unit is listed as written.
      const f = capacitance(value);
      return { kind, label: f !== undefined ? formatFarads(f) : (value ?? ''), count: 1 };
    }
    case 'inductor':
      return { kind, label: v !== undefined ? formatHenries(v) : (value ?? ''), count: 1 };
    case 'photoresistor':
      return { kind, label: 'Photoresistor', count: 1 };
    case 'diac':
      return { kind, label: value ? `${value} diac` : 'Diac', count: 1 };
    case 'thermistor':
      return { kind, label: `${v !== undefined ? `${formatOhms(v)} thermistor` : 'Thermistor'}`, count: 1 };
    case 'led':
      return { kind, label: value ? `${value} LED` : 'LED', count: 1, colour: value };
    case 'photodiode':
      return { kind, label: 'Photodiode', count: 1 };
    case 'phototransistor':
      return { kind, label: 'Phototransistor', count: 1 };
    case 'microphone':
      return { kind, label: 'Electret microphone', count: 1 };
    case 'lamp':
      return { kind, label: value ? `${value} lamp` : 'Lamp', count: 1 };
    default:
      return kind === 'zener' ? { kind, label: value ? `${value} zener` : 'Zener diode', count: 1 } : { kind: 'diode', label: value ?? 'Diode', count: 1 };
  }
}

// A battery on the parts list: its voltage, which it was drawn with.
function batteryItem(value: string | undefined): KitItem {
  const volts = batteryVolts(value);
  return { kind: 'battery', label: volts !== undefined ? `${volts} V battery` : 'Battery', count: 1 };
}

// A wire onto a pin of a board beside the breadboard has a female end for it.
const female = (j: PlacedJumper, placement: Placement): boolean => {
  const end = j.from.kind === 'socket' ? j.from : undefined;
  const board = end && placement.beside.find((b) => b.ref === end.ref);
  return !!board && malePins(board.package.type);
};

function wireItem(j: PlacedJumper, placement: Placement): KitItem {
  const colour = wireColour(j, placement);
  const label = j.path ? 'Flat wire' : female(j, placement) ? 'Female-to-male jumper wire' : 'Jumper wire';
  return { kind: 'wire', label, count: 1, colour: colour === 'any other colour' ? 'other' : colour };
}

// How long a flat wire lies on the board from hole to hole, in millimetres, with the rails in the
// order of the student's board.
const flatMillimetres = (j: PlacedJumper, rails: RailOrder): number => {
  const line = flatLine(j.from, j.path!, j.to, rails);
  const pitches = line.slice(1).reduce((sum, c, i) => sum + Math.abs(c.col - line[i].col) + Math.abs(c.y - line[i].y), 0);
  return Math.round(pitches * 2.54);
};

// What a wire is, for a step: a flat wire's length too.
const wireDetail = (j: PlacedJumper, placement: Placement, rails: RailOrder): string =>
  j.path ? `Flat wire, ${wireColour(j, placement)}, ${flatMillimetres(j, rails)} mm` : `Jumper wire, ${wireColour(j, placement)}`;

// How a flat wire goes in, and how to bend one the first time.
function wireNotes(j: PlacedJumper, first: boolean, rails: RailOrder): string[] {
  if (!j.path) return [];
  const bends = j.path.length;
  const shape = bends === 0 ? 'straight' : bends === 1 ? 'with one bend' : `with ${bends} bends`;
  return [`It lies flat, ${shape}, ${flatMillimetres(j, rails)} mm from hole to hole.`, ...(first ? ['Bend its ends down into the holes and press it flat on the board.'] : [])];
}

// Does a flat wire pass under this part, lying between its legs? It goes in first.
function liesUnder(j: PlacedJumper, a: Hole, b: Hole): boolean {
  if (!j.path) return false;
  const line = flatLine(j.from, j.path, j.to);
  const between = (t: number, m: number, n: number) => t > Math.min(m, n) && t < Math.max(m, n);
  const within = (t: number, m: number, n: number) => t >= Math.min(m, n) && t <= Math.max(m, n);
  return line.slice(1).some((q, i) => {
    const p = line[i];
    if (a.row === b.row) return p.col === q.col && between(p.col, a.col, b.col) && within(rowY(a.row), p.y, q.y);
    return a.col === b.col && p.y === q.y && between(p.y, rowY(a.row), rowY(b.row)) && within(a.col, p.col, q.col);
  });
}

// The order the wires on the breadboard go in: the wires that join rails, then the wires to the
// rails, then the links, each from left to right. The 3D view lays flat wires in this order too,
// each one over those before it where they cross, so the picture and the steps agree.
export function wireOrder(jumpers: readonly PlacedJumper[]): PlacedJumper[] {
  const byColumn = (a: PlacedJumper, b: PlacedJumper) => a.from.col - b.from.col || a.to.col - b.to.col;
  const of = (purpose: PlacedJumper['purpose']) => jumpers.filter((j) => j.purpose === purpose);
  return [...of('rail-bridge'), ...of('rail-join'), ...of('rail-tap').sort(byColumn), ...of('link').sort(byColumn)];
}

// Rails: the order of the rails on the student's board, which the length of a flat wire depends on.
// Lettering: which letters it prints by its rows, which the name of every hole depends on. Every
// left, right, top and bottom said here is the board's own, held with its numbers growing from
// left to right.
export function buildSteps(drawn: Circuit, catalog: Catalog, placement: Placement, rails: RailOrder = DEFAULT_RAIL_ORDER, lettering: Lettering = 'a-top'): BuildStep[] {
  // A wire joined to a controller board's 5 V or ground pin is a supply, drawn as one or not.
  const circuit = withBoardPower(drawn, catalog);
  const steps: BuildStep[] = [];
  // Every hole and row by what the student's board prints.
  const name = (h: Hole) => printedHole(h, lettering);
  const row = (r: RowLetter) => printedRow(r, lettering);
  const rows = (...these: RowLetter[]) => these.map(row).sort();
  const label = (p: Point) => pointLabel(p, placement, name);
  // What a controller board gives comes over its USB cable, and a battery's leads clip onto the
  // rails; the bench supply gives the rest.
  const cells = batteryPower(drawn);
  const open = leftOpen(circuit);
  const batteries = drawn.parts.filter((p) => p.kind === 'battery').sort((a, b) => compareRefs(a.ref, b.ref));
  const fromCells = (s: { net: string }) => cells.leads.has(s.net);
  const benchOn = !cells.leads.size || placement.supplies.some((s) => !s.by && s.volts !== 0 && !fromCells(s));
  const bench = benchOn ? placement.supplies.filter((s) => !s.by && (s.volts === 0 || !fromCells(s))) : [];
  const cellLeads = placement.supplies.filter(fromCells);
  const batteryWord = batteries.length === 1 ? 'battery' : 'batteries';
  const boards = [...placement.beside, ...placement.ics.filter((ic) => catalog.entry(ic.part)!.family === 'controller')];
  const besideRefs = new Set(placement.beside.map((b) => b.ref));
  const usb = (ic: { part: string }): KitItem => ({ kind: 'usb', label: `USB cable, ${catalog.entry(ic.part)!.usb}`, count: 1 });

  // First, like the first page of a flat-pack manual: everything you need, counted.
  const kit: KitItem[] = [{ kind: 'board', label: placement.board.name, count: 1 }];
  const add = (item: KitItem) => {
    const same = kit.find((k) => k.kind === item.kind && k.label === item.label && k.colour === item.colour);
    if (same) same.count++;
    else kit.push({ ...item });
  };
  for (const b of placement.beside) add(icItem(catalog.entry(b.part)!));
  for (const ic of placement.ics) add(icItem(catalog.entry(ic.part)!, ic.value));
  for (const part of [...placement.parts].sort((a, b) => compareRefs(a.ref, b.ref))) add(partItem(part.kind, part.value));
  for (const j of placement.jumpers) add(wireItem(j, placement));
  const supplyText = bench
    .filter((s) => s.volts !== 0)
    .map((s) => `${s.volts > 0 ? '+' : ''}${s.volts} V`)
    .join(' and ');
  if (bench.length) kit.push({ kind: 'supply', label: `Bench supply, ${supplyText}`, count: 1 });
  for (const b of batteries) add(batteryItem(b.value));
  for (const ic of boards) add(usb(ic));
  steps.push({
    group: 'Kit',
    title: 'Get your parts ready',
    detail: 'Lay them out before you start',
    at: [],
    notes: [],
    targets: [],
    kit,
  });

  const flatWires = placement.wires === 'flat';
  // What sits in a strip, for explaining where a wire goes.
  const describeStrip = (h: Hole, partsIn = !flatWires): string | undefined => {
    const same = (o: Hole) => o.col === h.col && halfOf(o.row) === halfOf(h.row);
    for (const ic of placement.ics) {
      const pin = ic.pins.find((p) => same(p.hole));
      if (pin) return `${ic.ref} pin ${pin.number} (${pin.name})`;
    }
    // With flat wires the parts go in after them, so name the strip a part will use; with jumper
    // wires the part is there already.
    const legs = placement.parts.flatMap((p) => p.legs.filter((l) => same(l.hole)).map(() => p.ref));
    return legs.length ? `the strip ${partsIn ? 'of' : 'for'} ${legs.join(' and ')}` : undefined;
  };

  // The first flat wire's step says how one goes in.
  let bendTold = false;
  const notesOf = (j: PlacedJumper): string[] => {
    const first = !!j.path && !bendTold;
    bendTold ||= first;
    return wireNotes(j, first, rails);
  };
  // Power: join the rails the supply doesn't clip onto directly.
  const laid = wireOrder(placement.jumpers);
  for (const j of laid.filter((x) => x.purpose === 'rail-bridge')) {
    steps.push({
      group: 'Power',
      title: j.from.kind === 'rail' && j.from.rail.endsWith('+') ? 'Join the red rails' : 'Join the blue rails',
      detail: wireDetail(j, placement, rails),
      at: [label(j.from), label(j.to)],
      notes: [`This carries the supply from the ${j.from.kind === 'rail' && railHalf(j.from.rail) === 'bottom' ? 'bottom rail to the top one' : 'top rail to the bottom one'}.`, ...notesOf(j)],
      item: { type: 'jumper', id: j.id },
      need: wireItem(j, placement),
      targets: [j.from, j.to],
    });
  }

  // Then the rails whose two halves are both in use: on many long boards they stop in the middle.
  laid.filter((x) => x.purpose === 'rail-join').forEach((j, i) => {
    steps.push({
      group: 'Power',
      title: `Join the ${label(j.from).split(' (')[0]} in the middle`,
      detail: wireDetail(j, placement, rails),
      at: [`column ${j.from.col}`, `column ${j.to.col}`],
      notes: [
        ...(i === 0 ? ['On many long boards the rails stop halfway, where the red and blue lines have a gap. This wire carries the supply across.'] : []),
        'No gap in the line on your board? Then you can leave this wire out.',
        ...notesOf(j),
      ],
      item: { type: 'jumper', id: j.id },
      need: wireItem(j, placement),
      targets: [j.from, j.to],
    });
  });

  // A board beside the breadboard goes down first, so that its wires have somewhere to start.
  for (const b of placement.beside) {
    const entry = catalog.entry(b.part)!;
    steps.push({
      group: 'Chips',
      title: `Place ${b.ref} (${entry.partNumber})`,
      detail: entry.description,
      at: ['Left of the breadboard'],
      notes: BESIDE_NOTES[b.package.type],
      item: { type: 'ic', id: b.ref },
      targets: [],
      need: icItem(entry),
    });
  }

  // Chips go in before the wires; the other parts with fixed feet after them.
  const fixedFeet: BuildStep[] = [];
  for (const ic of placement.ics) {
    const entry = catalog.entry(ic.part)!;
    const half = ic.pins.length / 2;
    const last = ic.startCol + half - 1;
    const pin1 = ic.pins.find((p) => p.number === 1)!;
    // A controller board goes in before the wires too: it covers the middle of the board.
    if (entry.family === 'controller') {
      const at = (pin: string) => name(ic.pins.find((p) => p.name === pin)!.hole);
      const corner = CORNERS[ic.package.type]!;
      steps.push({
        group: 'Chips',
        title: `Place ${ic.ref} (${entry.partNumber})`,
        detail: entry.description,
        at: footOf(ic.pins.map((p) => p.hole), row),
        notes: [
          ic.startCol === 1
            ? 'It straddles the center channel at the left end of the breadboard, its USB socket facing out over the edge, so that the cable stays off the breadboard.'
            : 'It straddles the center channel, with its USB socket to the left.',
          `${corner.first.said} goes in ${at(corner.first.pin)}, ${corner.first.where}, and ${corner.second.pin} in ${at(corner.second.pin)}, ${corner.second.where}.`,
          'Press it down evenly along both rows, a little at a time, so no pin bends.',
          ...(entry.note ? [entry.note] : []),
        ],
        item: { type: 'ic', id: ic.ref },
        targets: [corner.first.pin, corner.second.pin].map((pin) => ic.pins.find((p) => p.name === pin)!.hole),
        need: icItem(entry),
      });
      continue;
    }
    if (entry.family) {
      fixedFeet.push({
        group: 'Parts',
        title: `Place ${ic.ref}${ic.value ? ` (${ic.value})` : BY_NUMBER.has(entry.family) ? ` (${entry.partNumber})` : ''}`,
        detail: entry.description,
        at: footOf(ic.pins.map((p) => p.hole), row),
        notes: [...wayRound(entry, ic.pins, lettering), ...(entry.note ? [entry.note] : [])],
        item: { type: 'ic', id: ic.ref },
        targets: ic.pins.map((p) => p.hole),
        need: icItem(entry, ic.value),
      });
      continue;
    }
    const onAdapter = entry.package.type === 'SOIC';
    // A row of its legs from end to end: "e5-e8".
    const span = (r: RowLetter) => `${r}${ic.startCol}-${r}${last}`;
    steps.push({
      group: 'Chips',
      title: `Place ${ic.ref} (${entry.partNumber})`,
      detail: `${entry.description}, ${ic.pins.length}-pin ${onAdapter ? 'chip on an adapter board' : entry.package.wide ? 'wide DIP' : 'DIP'}`,
      at: (entry.package.wide ? rows('c', 'g') : rows('e', 'f')).map(span),
      notes: entry.package.wide
        ? [
            `It is a wide chip: it straddles the center channel with its legs in rows ${listed(rows('c', 'g'))}, over rows ${listed(rows('d', 'e', 'f'))}.`,
            `Notch faces left. The dot marks pin 1, at ${name(pin1.hole)}.`,
          ]
        : onAdapter
        ? [
            'The adapter board straddles the center channel.',
            `Its pin 1 goes in ${name(pin1.hole)}, at the bottom left. Look for a 1 or a square pad.`,
          ]
        : ['It straddles the center channel.', `Notch faces left. The dot marks pin 1, at ${name(pin1.hole)}.`],
      item: { type: 'ic', id: ic.ref },
      targets: [pin1.hole],
      need: icItem(entry),
    });
  }

  // The wires and the parts are put in order once both are known (see the top of this file).
  const wireSteps: BuildStep[] = [];
  const partSteps: BuildStep[] = [];
  const boardSteps: BuildStep[] = [];
  for (const j of laid.filter((x) => !joinsRails(x))) {
    const ends = [j.from, j.to];
    const what = ends.filter((p): p is Hole => p.kind === 'hole').map((h) => describeStrip(h)).filter(Boolean);
    const rail = ends.find((p) => p.kind === 'rail');
    wireSteps.push({
      group: 'Wires',
      title: rail && rail.kind === 'rail' ? `Wire to the ${railLabel(rail.rail, placement).split(' (')[0]}` : 'Add a link wire',
      detail: wireDetail(j, placement, rails),
      at: ends.map(label),
      notes: [
        ...(what.length ? [`Connects ${what.join(' to ')}${rail ? ' to the rail' : ''}.`] : []),
        ...(rail?.kind === 'rail' && minusOn(rail.rail, placement) !== undefined ? [minusWords(rail.rail, placement, minusOn(rail.rail, placement)!)] : []),
        ...notesOf(j),
      ],
      item: { type: 'jumper', id: j.id },
      need: wireItem(j, placement),
      targets: ends,
    });
  }

  // Then the wires from the board beside the breadboard: its supply pins first, then the others in
  // the order of their sockets. They go in after the parts, so a strip is named by what is in it.
  const pinOf = (j: PlacedJumper) => {
    const end = j.from.kind === 'socket' ? j.from : undefined;
    return end && placement.beside.find((b) => b.ref === end.ref)?.pins.find((p) => p.name === end.pin);
  };
  const fromBoard = placement.jumpers
    .filter((j) => j.purpose === 'board')
    .sort((a, b) => Number(!a.to.kind.startsWith('rail')) - Number(!b.to.kind.startsWith('rail')) || (pinOf(a)?.number ?? 0) - (pinOf(b)?.number ?? 0));
  for (const j of fromBoard) {
    const socket = j.from;
    const pin = pinOf(j);
    if (socket.kind !== 'socket' || !pin) continue;
    const entry = catalog.entry(placement.beside.find((b) => b.ref === socket.ref)!.part)!;
    const type = entry.package.type as BesidePackage;
    const where = whereOn(type, pin.number);
    const strip = j.to.kind === 'hole' ? describeStrip(j.to, true) : undefined;
    boardSteps.push({
      group: flatWires ? 'Jumpers' : 'Wires',
      title: `Wire ${socket.ref} pin ${pin.name}`,
      detail: `${malePins(type) ? 'Female-to-male jumper wire' : 'Jumper wire'}, ${wireColour(j, placement)}`,
      at: [label(socket), label(j.to)],
      notes: [
        !malePins(type)
          ? `One end goes into the socket marked ${socket.mark} on ${socket.ref}, ${where}.`
          : `The female end goes onto the pin marked ${socket.mark} on ${socket.ref}, the ${ordinal(fromUsb(type, pin.number))} from the USB end ${where}.`,
        `The other end goes into ${j.to.kind === 'rail' ? `the ${railLabel(j.to.rail, placement)}` : `${label(j.to)}${strip ? `, ${strip.startsWith('the strip') ? strip : `the strip of ${strip}`}` : ''}`}.`,
      ],
      item: { type: 'jumper', id: j.id },
      need: wireItem(j, placement),
      targets: [socket, j.to],
    });
  }

  // Parts, lowest first: flat axial parts, then standing ones.
  const parts = [...placement.parts].sort((a, b) => {
    const sa = MOUNTS[a.kind]?.style === 'axial' ? 0 : 1;
    const sb = MOUNTS[b.kind]?.style === 'axial' ? 0 : 1;
    return sa - sb || compareRefs(a.ref, b.ref);
  });
  let feetDone = false;
  for (const part of parts) {
    if (!feetDone && MOUNTS[part.kind]?.style !== 'axial') {
      partSteps.push(...fixedFeet);
      feetDone = true;
    }
    const leg = (pin: string) => part.legs.find((l) => l.pin === pin)!.hole;
    let detail = '';
    let notes: string[] = [];
    switch (part.kind) {
      case 'resistor': {
        const bands = resistorBands(parseValue(part.value ?? '') ?? NaN);
        detail = `Resistor${bands ? `, bands ${bands.join(', ')}` : ''}`;
        notes = ['Either direction works.'];
        break;
      }
      case 'inductor':
        detail = 'Inductor';
        notes = ['Either direction works.'];
        break;
      case 'photoresistor':
        detail = 'Photoresistor (LDR)';
        notes = ['Either direction works.'];
        break;
      case 'thermistor':
        detail = 'Thermistor (NTC)';
        notes = ['Either direction works.'];
        break;
      case 'diac':
        detail = `Diac${part.value ? `, ${part.value}` : ''}`;
        notes = ['Either direction works.'];
        break;
      case 'lamp':
        detail = `Lamp${part.value ? `, ${part.value}` : ''}`;
        notes = ['Either direction works.'];
        break;
      case 'diode':
      case 'zener':
        detail = part.kind === 'zener' ? 'Zener diode' : 'Diode';
        notes = [`The stripe (cathode) goes in ${name(leg('K'))}.`];
        break;
      case 'led':
        detail = `LED${part.value ? `, ${part.value}` : ''}`;
        notes = [`Long leg (anode) in ${name(leg('A'))}, short leg (cathode) in ${name(leg('K'))}.`];
        break;
      case 'photodiode':
        detail = 'Photodiode';
        notes = [`Short leg (cathode, on the flat side of the rim) in ${name(leg('K'))}, long leg (anode) in ${name(leg('A'))}.`];
        break;
      case 'phototransistor':
        detail = 'Phototransistor';
        notes = [`Short leg (collector, on the flat side of the rim) in ${name(leg('C'))}, long leg (emitter) in ${name(leg('E'))}. Not the way round of an LED.`];
        break;
      case 'microphone':
        detail = 'Electret microphone';
        notes = [`The minus pin, the one joined to the metal case, in ${name(leg('-'))}; the other pin in ${name(leg('+'))}.`];
        break;
      case 'capacitor-polarized':
        detail = 'Electrolytic capacitor';
        notes = [`The stripe marks the minus leg: minus in ${name(leg('-'))}, plus in ${name(leg('+'))}.`];
        break;
      case 'capacitor':
        detail = 'Ceramic capacitor';
        notes = ['Either direction works.'];
        break;
      default:
        detail = part.kind;
    }
    if (MOUNTS[part.kind]?.style === 'axial') {
      const [a, b] = part.legs.map((l) => l.hole);
      const wires = placement.jumpers.filter((j) => liesUnder(j, a, b)).length;
      if (wires) notes.push(`It lies on top of the flat ${wires === 1 ? 'wire' : 'wires'} under it.`);
    }
    for (const l of part.legs) if (open.has(`${part.ref}.${l.pin}`)) notes.push(`Its leg in ${name(l.hole)} joins nothing, as on your schematic.`);
    partSteps.push({
      group: 'Parts',
      title: `Place ${part.ref}${part.value ? ` (${part.value})` : ''}`,
      detail,
      at: [...part.legs].sort((a, b) => a.hole.col - b.hole.col).map((l) => name(l.hole)),
      notes,
      item: { type: 'part', id: part.ref },
      targets: part.legs.map((l) => l.hole),
      need: partItem(part.kind, part.value),
    });
  }

  if (!feetDone) partSteps.push(...fixedFeet);
  steps.push(...(flatWires ? [...wireSteps, ...partSteps] : [...partSteps, ...wireSteps]), ...boardSteps);

  // Names printed on the schematic: where to connect a switch, a signal or a meter. Before the power
  // goes on, so that nobody pushes a lead into a board that is live. Not said of a circuit on mains
  // or a voltage too high to touch when to switch its source on.
  const power = powerOf(drawn);
  const given = new Set<string>();
  const ends = (circuit.terminals ?? []).flatMap(({ name, pin }) => {
    // Each gets a hole of its own while the strip has any left.
    const spot = freeHole(pin, placement, given) ?? freeHole(pin, placement);
    if (spot) given.add(pointKey(spot));
    return spot ? [{ name, spot }] : [];
  });
  if (ends.length) {
    // By its name: the blue rail on the other side may have nothing in it.
    const ground = placement.supplies.find((s) => s.volts === 0);
    const rail = ground ? railLabel(ground.rail, placement).split(' (')[0] : 'ground rail';
    steps.push({
      group: 'Check',
      title: 'Connect your signals',
      detail: 'Switches, signal and meter',
      at: ends.map((e) => `${e.name}: ${name(e.spot)}`),
      notes: [`Use the ${rail} as the ground of your signal and meter.`, ...(power ? [] : ['Keep a signal source off until the power is on.'])],
      targets: ends.map((e) => e.spot),
    });
  }

  const checklist = [
    ...(power ? [powerReminder(power)] : []),
    ...(bench.length ? ['The supply is switched off.'] : []),
    ...(cellLeads.length ? [`The ${batteryWord} ${batteries.length === 1 ? 'is' : 'are'} not clipped on yet.`] : []),
    ...(boards.length ? ['The USB cable is unplugged.'] : []),
  ];
  for (const b of placement.beside) {
    checklist.push(`${b.ref} ${faces(b.package.type, rows)}.`);
    if (fromBoard.length) checklist.push(`Each wire from ${b.ref} is in the socket its step says: count along the header from its end.`);
  }
  for (const ic of placement.ics) checklist.push(`${ic.ref} ${faces(catalog.entry(ic.part)!.package.type, rows)}.`);
  const compare = comparePins([...placement.beside, ...placement.ics], catalog);
  if (compare) checklist.push(compare.line);
  for (const part of placement.parts) {
    if (part.kind === 'led' || part.kind === 'photodiode') checklist.push(`${part.ref} short leg is in ${name(part.legs.find((l) => l.pin === 'K')!.hole)}.`);
    if (part.kind === 'phototransistor') checklist.push(`${part.ref} short leg is in ${name(part.legs.find((l) => l.pin === 'C')!.hole)}.`);
    if (part.kind === 'microphone') checklist.push(`${part.ref} pin joined to the case is in ${name(part.legs.find((l) => l.pin === '-')!.hole)}.`);
    if (part.kind === 'capacitor-polarized') {
      checklist.push(`${part.ref} stripe faces ${name(part.legs.find((l) => l.pin === '-')!.hole)}.`);
    }
    if (part.kind === 'diode' || part.kind === 'zener') checklist.push(`${part.ref} stripe (cathode) is in ${name(part.legs.find((l) => l.pin === 'K')!.hole)}.`);
  }
  // A minus supply on a red rail.
  const minusRails = (Object.keys(placement.rails) as RailName[]).flatMap((rail) => {
    const volts = minusOn(rail, placement);
    return volts !== undefined ? [{ rail, volts }] : [];
  });
  for (const { rail, volts } of minusRails) checklist.push(minusWords(rail, placement, volts));
  if (ends.length && !power) checklist.push(`${ends.length === 1 ? 'The signal lead is' : 'Every signal lead is'} in the hole its step says.`);
  for (const s of bench.filter((x) => x.volts !== 0)) checklist.push(`The supply is set to ${s.volts > 0 ? '+' : ''}${s.volts} V.`);
  steps.push({
    group: 'Check',
    title: 'Before you power on',
    detail: 'Go through each line',
    at: [],
    notes: [],
    targets: [],
    checklist,
    ...(compare ? { compare } : {}),
  });

  const leads = leadEnds(placement, bench, cellLeads);
  steps.push({
    group: 'Check',
    title: 'Power on',
    detail: [...(bench.length ? ['Bench supply'] : []), ...(cellLeads.length ? [batteries.length === 1 ? 'Battery' : 'Batteries'] : []), ...(boards.length ? ['USB'] : [])].join(' and '),
    at: [
      ...bench.map((s) => `${s.volts === 0 ? 'Ground' : `${s.volts > 0 ? '+' : ''}${s.volts} V`} to ${railLabel(s.rail, placement).split(' (')[0]}`),
      ...cellLeads.map((s) => `${listed(cells.leads.get(s.net)!)} to ${railLabel(s.rail, placement).split(' (')[0]}`),
      ...boards.map((ic) => `${ic.ref} to your computer over USB`),
    ],
    notes: [
      ...cells.joins.map((legs) => `Join ${listed(legs)}: the ${batteryWord} sit in a row, as in a battery holder.`),
      ...(boards.length ? [`Upload your program to ${listed(boards.map((ic) => ic.ref))} first: its pins do what the program says.`] : []),
      ...minusRails.filter(({ rail }) => [...bench, ...cellLeads].some((s) => s.rail === rail)).map(({ rail, volts }) => `The ${volts} V lead goes to the ${railLabel(rail, placement).split(' (')[0]}, not to the blue rail next to it: on this board that red rail is the minus supply.`),
      ...(leads.length ? [`Any hole along the same rail works${leads.every((l) => [1, placement.board.columns].every(reachOf(placement, l.at.rail))) ? '' : ', on the same half of the board'}.`] : []),
      ...(bench.length ? ['Leads that end in clips don\'t fit a hole: put a short wire in it and clip onto that.'] : []),
      ...(boards.length && bench.length ? ['Plug in the USB cable before you switch on the supply.'] : []),
      bench.length || boards.length || !cellLeads.length
        ? 'If anything gets hot or smells, switch off at once and check the steps again.'
        : `If anything gets hot or smells, take the ${batteryWord} off at once and check the steps again.`,
    ],
    targets: leads.map((l) => l.at),
    power: { leads, usb: boards.map((ic) => ic.ref) },
    need: bench.length ? { kind: 'supply', label: `Bench supply, ${supplyText}`, count: 1 } : cellLeads.length ? batteryItem(batteries[0].value) : usb(boards[0]),
  });

  const { leds, sentences } = expected(circuit);
  const look = [bench.length ? 'Switch the supply off first.' : cellLeads.length ? `Take the ${batteryWord} off first.` : 'Unplug the USB cable first.'];
  const families = new Set(placement.ics.map((ic) => catalog.entry(ic.part)!.family ?? 'chip'));
  const flat = placement.ics.map((ic) => catalog.entry(ic.part)!).filter((e) => e.package.type === 'TO-92');
  const chips = placement.ics.filter((ic) => !catalog.entry(ic.part)!.family).length;
  if (chips) look.push(chips === 1 ? "The chip's notch faces left." : "Every chip's notch faces left.");
  for (const ic of boards) {
    look.push(besideRefs.has(ic.ref) ? `Each wire from ${ic.ref} is in its socket, and the program on it is the one you want.` : `${ic.ref} has its USB socket to the left, and the program on it is the one you want.`);
  }
  if (flat.length) look.push(`The flat side of each ${flat.every((e) => isThreeLegged(e.family)) ? 'transistor' : 'small part with three legs'} faces you.`);
  if (placement.ics.some((ic) => ic.package.type === 'TO-220' || ic.package.type === 'TO-225')) look.push('The printed side of each power part faces you, with the metal at the back.');
  if (placement.ics.some((ic) => ic.package.type === 'TO-18')) look.push('The tab on the rim of each metal can points left.');
  if (families.has('buzzer')) look.push('The longer pin of the buzzer is on the left.');
  if (families.has('relay')) look.push('The coil end of each relay, where its pins are further apart, is on the left.');
  if (families.has('dipswitch')) look.push('Each DIP switch has its side marked ON away from you, and each of its switches is set the way you want it.');
  if (placement.parts.some((p) => p.kind === 'led')) look.push('The long leg of each LED is where its step says.');
  if (placement.parts.some((p) => p.kind === 'photodiode' || p.kind === 'phototransistor')) look.push('The flat side of each light sensor is where its step says.');
  if (placement.parts.some((p) => p.kind === 'capacitor-polarized')) look.push('The stripe of each tall capacitor is on its minus leg, in the hole its step says.');
  if (placement.jumpers.some((j) => j.purpose === 'rail-join')) look.push('Where the red and blue lines have a gap in the middle, a wire joins their two halves.');
  look.push('Every wire is pushed all the way in, and in the right hole.');
  steps.push({
    group: 'Check',
    title: "It's built!",
    detail: sentences.length ? 'What you should see' : 'Nicely done',
    at: [],
    notes: [],
    targets: [],
    finish: { leds, see: sentences, look },
  });

  return steps;
}

// Two pins at one end of a controller board on the breadboard, to line it up by.
const CORNERS: Partial<Record<PackageType, { first: { pin: string; said: string; where: string }; second: { pin: string; where: string } }>> = {
  NANO: { first: { pin: 'D12', said: 'Pin D12', where: 'at the top left, by the USB socket' }, second: { pin: 'D13', where: 'below it' } },
  PICO: { first: { pin: 'GP0', said: 'Pin 1 (GP0)', where: 'at the bottom left, by the USB socket' }, second: { pin: 'VBUS', where: 'above it' } },
};

// Parts whose number says which one it is, so it is in the title of their step.
const BY_NUMBER = new Set<Family>(['transistor', 'mosfet', 'jfet', 'scr', 'triac', 'put', 'ujt', 'regulator', 'sensor', 'dipswitch', 'relay', 'display', 'controller']);

// Which way round it goes, for the check before power on. Rows: the letters the student's board
// prints by these rows.
const faces = (type: PackageType, rows: (...these: RowLetter[]) => RowLetter[]): string =>
  type === 'SPEAKER' ? `pins are in ${listed(rows('e', 'f'))}, either side of the channel` : FACES[type];
const FACES: Record<Exclude<PackageType, 'SPEAKER'>, string> = {
  DIP: 'notch faces left',
  SOIC: 'notch faces left',
  'TO-92': 'flat side faces you',
  'TO-220': 'printed side faces you, metal tab at the back',
  'TO-225': 'printed side faces you, metal at the back',
  'TO-18': 'tab on the rim points left',
  TRIMMER: 'screw is on the left',
  SLIDE: 'is pushed all the way in',
  BUTTON: 'sits across the channel',
  DISPLAY: 'decimal point is at the bottom right',
  ROUND: 'longer pin is on the left',
  RELAY: 'end where the pins are further apart, the coil, is on the left',
  DIPSW4: 'side marked ON is away from you',
  DIPSW8: 'side marked ON is away from you',
  NANO: 'USB socket is on the left',
  PICO: 'USB socket is on the left',
  UNO: 'lies to the left of the breadboard, with its USB socket at the far left',
  DEVKITC: 'lies to the left of the breadboard, with its USB socket at the far left',
  'DEVKIT-V1': 'lies to the left of the breadboard, with its USB socket at the far left',
};

// 1st, 2nd, 3rd, 4th, ..., 11th, 12th, 13th, 21st.
const ordinal = (n: number): string => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;

// How a board beside the breadboard goes down, and what kind of wire goes from it.
// An ESP32 board's pins point down; the 3D view draws them going on up through it, and each wire's
// female end on top.
const FEMALE_ENDS =
  'The female end of a female-to-male jumper wire goes onto a pin under the board, and the male end into the breadboard. The 3D view draws the female end on top of the board, over that pin, so that you can see which one it is.';

const BESIDE_NOTES: Record<BesidePackage, string[]> = {
  UNO: [
    'Lay it on the table to the left of the breadboard, the right way up, with its USB socket at the far left.',
    'Its digital header (0 to 13) is then along the far side, and its power and analog headers along the near side.',
    'Its pins are sockets: the wires from them go into the breadboard. Use male-to-male jumper wires.',
  ],
  DEVKITC: [
    'Lay it on the table to the left of the breadboard, with its USB socket at the far left and its antenna towards the breadboard.',
    'Its row of pins from 5V to 3V3 is then along the far side, and the row from CLK to GND along the near side.',
    FEMALE_ENDS,
  ],
  'DEVKIT-V1': [
    'Lay it on the table to the left of the breadboard, with its USB socket at the far left.',
    'Its row of pins from VIN to EN is then along the far side, and the row from 3V3 to D23 along the near side.',
    FEMALE_ENDS,
  ],
};

// Where its feet go: "f4, f5, f6", or the two rows of a part that has more, by the letters `row`
// gives the rows.
function footOf(holes: Hole[], row: (r: RowLetter) => RowLetter): string[] {
  const rows = [...new Set(holes.map((h) => h.row))].sort((a, b) => row(a).localeCompare(row(b)));
  return rows.map((r) => {
    const cols = holes.filter((h) => h.row === r).map((h) => h.col).sort((a, b) => a - b);
    const printed = row(r);
    return cols.length > 3 ? `${printed}${cols[0]}-${printed}${cols.at(-1)}` : cols.map((c) => `${printed}${c}`).join(', ');
  });
}

// Lettering: which letters the student's board prints by its rows.
function wayRound(entry: CatalogEntry, pins: { name: string; hole: Hole }[], lettering: Lettering): string[] {
  const name = (h: Hole) => printedHole(h, lettering);
  const at = (pin: string) => name(pins.find((p) => p.name === pin)!.hole);
  switch (entry.family) {
    case 'transistor':
    case 'mosfet':
    case 'jfet':
    case 'scr':
    case 'triac':
    case 'put':
    case 'ujt':
    case 'regulator':
    case 'sensor':
      return [stands(entry.package.type, printedRow('j', lettering))!, `From left to right: ${pins.map((p) => `${LEG[p.name] ?? p.name} in ${name(p.hole)}`).join(', ')}.`];
    case 'switch':
      return ['Either way round is the same.', `The middle pin in ${at('COM')} is joined to the one on the side of the lever.`];
    case 'potentiometer':
      return ['The screw is on the left.', `The middle leg in ${at('W')} is the wiper.`];
    case 'button':
      return ['It sits across the channel.', 'The legs that face each other across the channel are always joined. Pressing joins left and right.'];
    case 'display':
      return ['The decimal point is at the bottom right.', `Pin 1 is at the bottom left, in ${at('e')}.`];
    case 'buzzer':
      return [`The longer pin is plus. It goes in ${at('+')}, on the left.`];
    case 'relay':
      return [
        'The end where the pins are further apart is the coil end, with pins 1 and 16. It goes on the left.',
        `The coil is between ${at('COIL1')} and ${at('COIL2')}. The moving contacts are in ${at('COM1')} and ${at('COM2')}.`,
      ];
    case 'speaker':
      return ['Its two pins go either side of the channel. Either way round is the same.'];
    case 'dipswitch': {
      const last = pins.length;
      return [`It sits across the channel like a chip, with the side marked ON away from you (towards row ${printedRow('a', lettering)}). Switch 1 is then on the left: slid to ON it joins ${at('1')} and ${at(String(last))}.`, `Each switch joins the two pins across the channel from each other: pin 2 and pin ${last - 1}, and so on.`];
    }
    default:
      return [];
  }
}
const LEG: Record<string, string> = { A: 'anode', K: 'cathode', B: 'base', C: 'collector', E: 'emitter', G: 'gate', D: 'drain', S: 'source', MT1: 'main terminal 1', MT2: 'main terminal 2', B1: 'base 1', B2: 'base 2', IN: 'input', INPUT: 'input', OUT: 'output', OUTPUT: 'output', VOUT: 'output', '+VS': 'supply', GND: 'ground', ADJUST: 'adjust' };
// How it stands. Near: the letter of the row nearest the student.
function stands(type: PackageType, near: RowLetter): string | undefined {
  const said: Partial<Record<PackageType, string>> = {
    'TO-92': `The flat side faces you (towards row ${near}). Spread the legs to three holes.`,
    'TO-220': `The printed side faces you (towards row ${near}), and the metal tab is at the back.`,
    'TO-225': `The printed side faces you (towards row ${near}), and the metal is at the back.`,
    'TO-18': 'The small tab on the rim of the can points left. Bend the legs into a line and spread them to three holes.',
  };
  return said[type];
}

// What one chip, or part with fixed feet, looks like on the parts list.
function icItem(entry: CatalogEntry, value?: string): KitItem {
  if (entry.package.type === 'SOIC') return { kind: 'adapter', label: `${entry.partNumber} on an adapter board`, count: 1 };
  const ohms = parseValue(value ?? '');
  const label = entry.family === 'potentiometer' && value ? `${ohms !== undefined ? formatOhms(ohms) : value} potentiometer` : entry.family === 'button' ? 'Push button' : entry.family === 'switch' ? 'Slide switch' : entry.family === 'dipswitch' ? `DIP switch, ${entry.pins.length / 2} ways (${entry.partNumber})` : entry.family === 'buzzer' ? 'Buzzer' : entry.family === 'speaker' ? 'Speaker' : entry.partNumber;
  return { kind: entry.family ?? 'ic', ...(entry.family ? { pack: entry.package.type } : {}), label, count: 1 };
}

// A hole nothing is in, on the same strip as this pin: the one nearest the edge of the board.
function freeHole(pin: string, placement: Placement, given = new Set<string>()): Hole | undefined {
  const dot = pin.indexOf('.');
  const [ref, name] = [pin.slice(0, dot), pin.slice(dot + 1)];
  const at = placement.ics.find((i) => i.ref === ref)?.pins.find((p) => p.name === name)?.hole ?? placement.parts.find((p) => p.ref === ref)?.legs.find((l) => l.pin === name)?.hole;
  if (!at) return undefined;
  const taken = new Set([
    ...given,
    ...placement.ics.flatMap((i) => i.pins.map((p) => pointKey(p.hole))),
    ...placement.parts.flatMap((p) => p.legs.map((l) => pointKey(l.hole))),
    ...placement.jumpers.flatMap((j) => [pointKey(j.from), pointKey(j.to)]),
  ]);
  const bodies = [
    ...placement.parts.flatMap((p) => (p.legs.length === 2 ? (partFootprint(p.kind, p.legs[0].hole, p.legs[1].hole) ?? []) : [])),
    ...placement.ics.map((i) => bodyOf(i.package, i.startCol)),
  ];
  const rows = halfOf(at.row) === 'top' ? TOP_ROWS : [...BOTTOM_ROWS].reverse();
  const free = rows.map((row) => hole(at.col, row)).filter((h) => !taken.has(pointKey(h)));
  // A hole under a body can't be reached.
  return free.find((h) => !bodies.some((b) => lineCrosses(b, h.col, rowY(h.row), h.col, rowY(h.row))));
}
