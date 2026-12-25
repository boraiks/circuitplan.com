// Turns a placement into the build guide: one action per step, in an order that works
// with real hands: rails, chips, then the wires and the parts from lowest to tallest, then a
// check before the supply goes on. Flat wires go in before the parts, which lie on top of them;
// jumper wires after the parts, so that their arches are not in the way of hands and eyes. The
// wires from a board beside the breadboard are always jumper wires, so they always come last.

import { fromUsb, malePins, whereOn } from './beside.ts';
import type { Lies } from './beside.ts';
import { jumperIs, jumperTold } from './ask-jumpers.ts';
import { batteryVolts } from './battery.ts';
import { batteriesOf } from './boards.ts';
import { namesOf } from './called.ts';
import type { Names } from './called.ts';
import { leftOpen } from './circuit.ts';
import type { Circuit, PartKind } from './circuit.ts';
import { afterRef, checkedBy, labelOn, markedPin, pageUrl, pinLabelled } from './catalog.ts';
import type { Catalog, CatalogEntry, Family } from './catalog.ts';
import { BOTTOM_ROWS, DEFAULT_RAIL_ORDER, flatLine, halfOf, hole, pointKey, printedHole, printedRow, railHalf, rowY, TOP_ROWS } from './board.ts';
import type { Hole, Lettering, Point, RailName, RailOrder, RowLetter, Socket } from './board.ts';
import { resistorBands } from './bands.ts';
import type { BandColor } from './bands.ts';
import { lineCrosses, partFootprint } from './bodies.ts';
import { expected } from './expect.ts';
import type { LedBehaviour } from './expect.ts';
import { faultChecks, signs } from './faults.ts';
import type { FaultCheck } from './faults.ts';
import { leadEnds, reachOf } from './leads.ts';
import type { LeadEnd } from './leads.ts';
import { powerOf, powerReminder } from './mains.ts';
import { besideEntry as entryBeside, onTable } from './table.ts';
import { compareRefs, MOUNTS } from './mounting.ts';
import { isLoose } from './module-board.ts';
import { listed, refRanges } from './naming.ts';
import { bodyOf } from './packages.ts';
import type { ModuleBoard, PinEnd } from './module-board.ts';
import type { BoardPackage, PackageType } from './packages.ts';
import { joinsRails } from './place.ts';
import type { Placement, PlacedBoard, PlacedDirect, PlacedJumper, SupplyLead } from './place.ts';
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
  // A module: its board and how many pins it has, to draw it as it is.
  board?: ModuleBoard & { pins: number };
  label: string;
  count: number;
  bands?: BandColor[];
  colour?: string; // wires and LEDs
}

// The datasheet of one part, open at its pins: which parts on the board it is of, and what they are.
export interface Datasheet {
  refs: string[];
  // The names of those parts, where they have some (called.ts).
  called?: string;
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
  // And the battery holders beside the breadboard, whose batteries go in then.
  power?: { leads: LeadEnd[]; usb: string[]; batteries?: string[] };
  // The parts list (first step only), and what this step uses.
  kit?: KitItem[];
  need?: KitItem;
  // The last step: what the finished circuit does, and what to look at if it doesn't.
  // Look: the words of the checks alone.
  finish?: { leds: Record<string, LedBehaviour>; see: string[]; look: string[]; checks: FaultCheck[] };
}

// The parts a wrong pin can burn, and what the checklist calls them: never by a part number, which
// the student may not have seen. A button, a switch, a trimmer, a speaker, a buzzer or a display is
// left out: the checklist is short, and those are told apart by hand or only show it wrong. So is a
// module: it has no datasheet, and its pins say what they are.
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

// What a link to one says: "U1 and U2 chip datasheet".
export const sheetName = (s: Datasheet): string => `${s.called ?? refRanges(s.refs)} ${s.kind} datasheet`;

// One line however many parts only AI has read so far, with one datasheet for parts that share it.
function comparePins(ics: { ref: string; part: string }[], catalog: Catalog, names: Names): BuildStep['compare'] {
  const sheets = new Map<string, Datasheet>();
  for (const { ref, part } of [...ics].sort((a, b) => compareRefs(a.ref, b.ref))) {
    const entry = catalog.entry(part)!;
    const kind = entry.family ? COMPARED[entry.family] : 'chip';
    if (!kind || checkedBy(entry) !== 'ai') continue;
    const sheet = sheets.get(part) ?? { refs: [], kind, url: pageUrl(entry.source) };
    sheet.refs.push(ref);
    sheets.set(part, sheet);
  }
  const all = [...sheets.values()];
  const refs = all.flatMap((s) => s.refs);
  if (!refs.length) return undefined;
  const what = refs.length === 1 ? `${refs[0]}'s pins against its datasheet` : `the pins of ${names.ranges(refs)} against their ${all.length === 1 ? 'datasheet' : 'datasheets'}`;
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
  p.kind === 'hole' ? name(p) : p.kind === 'rail' ? railLabel(p.rail, placement) : `${p.ref} ${afterRef(p.mark)}`;
const upper = (s: string): string => `${s[0].toUpperCase()}${s.slice(1)}`;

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

// A battery of four AA cells, which most robot kits have a holder for: 1.5 V each, or 1.2 V for those that
// can be charged.
const holdsAA = (value: string | undefined): boolean => [6, 4.8].includes(batteryVolts(value) ?? 0);
const holderSaid = (value: string | undefined): string => (holdsAA(value) ? 'Battery holder, 4 x AA' : 'Battery holder');

// What a pin beside the breadboard is, where it is no pin of a header.
const endAt = (p: Point, placement: Pick<Placement, 'beside'>): PinEnd | undefined => {
  const board = p.kind === 'socket' ? placement.beside.find((b) => b.ref === p.ref) : undefined;
  return board?.package.spots?.pins[board.pins.find((x) => p.kind === 'socket' && x.name === p.pin)!.number].end;
};

// A wire onto a pin of a board beside the breadboard has a female end for it. Not one into a screw terminal or
// the end of a servo's wire.
const female = (j: PlacedJumper, placement: Pick<Placement, 'beside'>): boolean => {
  const end = j.from.kind === 'socket' ? j.from : undefined;
  const board = end && placement.beside.find((b) => b.ref === end.ref);
  return !!board && malePins(board.package.type) && !endAt(j.from, placement);
};

// How many of those a board takes, for Connect to say before it is built.
export const femaleWires = (placement: Placement): number => placement.jumpers.filter((j) => !j.own && !j.path && female(j, placement)).length;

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
  const { circuit, places } = onTable(drawn, catalog);
  // The steps are written with the refs of the parts. Where those say nothing to the student, they are named at the
  // end (withNames); what depends on how long a line is counts the names already.
  const names = namesOf(drawn, catalog);
  const fits = (line: string) => names.in(line).length <= LONGEST_LINE;
  const onBoard = (goes: string, where: string): string[] => (names.on ? [`${goes}.`, `That is ${where}.`] : [`${goes}, ${where}.`]);
  const placeTitle = (ref: string, what?: string) => `Place ${names.on ? names.whole(ref) : `${ref}${what ? ` (${what})` : ''}`}`;
  const steps: BuildStep[] = [];
  // Every hole and row by what the student's board prints.
  const name = (h: Hole) => printedHole(h, lettering);
  const row = (r: RowLetter) => printedRow(r, lettering);
  const rows = (...these: RowLetter[]) => these.map(row).sort();
  const label = (p: Point) => pointLabel(p, placement, name);
  // What a controller board gives comes over its USB cable, and a battery's leads clip onto the
  // rails; the bench supply gives the rest.
  const cells = batteriesOf(drawn, catalog);
  // But for one that lies beside the breadboard, whose wires have steps of their own.
  const holders = placement.beside.filter((b) => circuit.parts.some((p) => p.ref === b.ref && p.kind === 'battery')).map((b) => b.ref);
  for (const [net, leads] of [...cells.leads]) {
    const left = leads.filter((l) => !holders.includes(l.split(' ')[0]));
    if (left.length) cells.leads.set(net, left);
    else cells.leads.delete(net);
  }
  const open = leftOpen(circuit);
  const batteries = drawn.parts.filter((p) => p.kind === 'battery' && !holders.includes(p.ref)).sort((a, b) => compareRefs(a.ref, b.ref));
  const fromCells = (s: { net: string }) => cells.leads.has(s.net);
  const benchOn = !cells.leads.size || placement.supplies.some((s) => !s.by && s.volts !== 0 && !fromCells(s));
  const bench = benchOn ? placement.supplies.filter((s) => !s.by && (s.volts === 0 || !fromCells(s))) : [];
  const cellLeads = placement.supplies.filter(fromCells);
  const batteryWord = batteries.length === 1 ? 'battery' : 'batteries';
  const boards = [...placement.beside.filter((b) => b.package.type !== 'MODULE'), ...placement.ics.filter((ic) => catalog.entry(ic.part)!.family === 'controller')];
  const besideRefs = new Set(placement.beside.map((b) => b.ref));
  // A module as the student's board is.
  const partOf = (ref: string) => circuit.parts.find((p) => p.ref === ref);
  const besideEntry = (b: PlacedBoard) => entryBeside(partOf(b.ref), catalog, places)!;
  // The thing the batteries go into.
  const holderSaidOf = (ref: string): string => (names.on ? `the ${batteryVolts(partOf(ref)!.value)} V holder` : ref);
  const itemOf = (b: PlacedBoard): KitItem => {
    if (!holders.includes(b.ref)) return icItem(besideEntry(b));
    const { value } = partOf(b.ref)!;
    return holdsAA(value) ? { ...batteryItem(value), label: `${holderSaid(value)} (${batteryVolts(value)} V)` } : batteryItem(value);
  };
  // The battery whose wire goes into that terminal too, next to a jumper wire.
  const sharing = (p: Point): Socket | undefined => (placement.direct ?? []).find((d) => d.shared && pointKey(d.joins[0].to) === pointKey(p))?.joins[0].from;
  const usb = (ic: { part: string }): KitItem => ({ kind: 'usb', label: `USB cable, ${catalog.entry(ic.part)!.usb}`, count: 1 });

  // First, like the first page of a flat-pack manual: everything you need, counted.
  const kit: KitItem[] = [{ kind: 'board', label: placement.board.name, count: 1 }];
  const add = (item: KitItem) => {
    const same = kit.find((k) => k.kind === item.kind && k.label === item.label && k.colour === item.colour);
    if (same) same.count++;
    else kit.push({ ...item });
  };
  for (const b of placement.beside) add(itemOf(b));
  for (const ic of placement.ics) add(icItem(catalog.entry(ic.part)!, ic.value));
  for (const part of [...placement.parts].sort((a, b) => compareRefs(a.ref, b.ref))) add(partItem(part.kind, part.value));
  for (const j of placement.jumpers) if (!j.own) add(wireItem(j, placement));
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
    // By their names they would make a line too long.
    if (names.on && legs.length > 1 && legs.every((ref) => partOf(ref)?.kind === 'resistor')) return `the strip ${partsIn ? 'of' : 'for'} ${legs.length > 2 ? legs.length : 'both'} resistors`;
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
    const entry = besideEntry(b);
    if (b.package.type === 'MODULE') {
      const loose = isLoose(entry.pins[0].end);
      const holder = holders.includes(b.ref);
      steps.push({
        group: 'Chips',
        title: placeTitle(b.ref, holder ? `${batteryVolts(partOf(b.ref)!.value)} V battery` : entry.partNumber),
        detail: holder ? holderSaid(partOf(b.ref)!.value) : entry.description,
        at: [LIES[b.lies.side]],
        notes: [
          loose ? `Lay it ${b.lies.side} the breadboard, its wires towards it.` : entry.pins.some((p) => p.end) ? `Lay it flat ${b.lies.side} the breadboard.` : `Lay it flat ${b.lies.side} the breadboard, its pins towards it.`,
          ...(holder ? [`Leave the batteries out of ${holderSaidOf(b.ref)} until the last step.`] : []),
          ...(entry.module!.tell ?? []),
          ...(loose ? [] : ['Your pins may be in another order: go by the labels.']),
          ...(entry.module!.jumpers ?? []).flatMap((j) => (places.get(b.ref)?.[j.id] === undefined ? [] : [jumperTold(j, places.get(b.ref)![j.id])])),
          ...neverWired(b.ref, entry, circuit),
          ...pulledUp(b.ref, entry, circuit, catalog),
          ...leftFree(b.ref, entry, circuit),
        ],
        item: { type: 'ic', id: b.ref },
        targets: [],
        need: itemOf(b),
      });
      continue;
    }
    steps.push({
      group: 'Chips',
      title: placeTitle(b.ref, entry.partNumber),
      detail: entry.description,
      at: [LIES.left],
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
        title: placeTitle(ic.ref, entry.partNumber),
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
        title: placeTitle(ic.ref, ic.value || (BY_NUMBER.has(entry.family) ? entry.partNumber : undefined)),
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
      title: placeTitle(ic.ref, entry.partNumber),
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
  // Then those from each module, one module after the other: its power goes in last, ground before
  // plus. With parts that have wires of their own, or screw terminals, the order is the same for all of them
  // at once: every signal, then the motors and other parts, then the power, a battery's wires at the very end.
  const wired = placement.beside.some((b) => b.package.spots);
  const phase = (p: Point, joins = 1): number => {
    const b = placement.beside.find((x) => p.kind === 'socket' && x.ref === p.ref)!;
    if (holders.includes(b.ref)) return 3;
    if (joins > 1) return 1;
    const pin = besideEntry(b).pins.find((x) => p.kind === 'socket' && x.name === p.pin)!;
    return pin.type === 'supply' || pin.type === 'ground' ? 2 : isLoose(pin.end) && pin.type === 'terminal' ? 1 : 0;
  };
  const pinOf = (j: PlacedJumper) => {
    const end = j.from.kind === 'socket' ? j.from : undefined;
    return end && placement.beside.find((b) => b.ref === end.ref)?.pins.find((p) => p.name === end.pin);
  };
  const fromBoard = placement.jumpers
    .filter((j) => j.purpose === 'board')
    .map((j) => {
      const at = placement.beside.findIndex((b) => j.from.kind === 'socket' && b.ref === j.from.ref);
      const number = pinOf(j)?.number ?? 0;
      if (placement.beside[at]?.package.type !== 'MODULE') return { j, key: [-1, Number(!j.to.kind.startsWith('rail')), number] };
      const type = besideEntry(placement.beside[at]).pins.find((p) => p.number === number)?.type;
      return { j, key: [at, type === 'supply' ? 2 : type === 'ground' ? 1 : 0, number] };
    });
  const straight = (placement.direct ?? []).map((d) => {
    const { from } = d.joins[0];
    const b = placement.beside.find((x) => x.ref === from.ref)!;
    const pin = besideEntry(b).pins.find((p) => p.name === from.pin)!;
    return { j: d, key: [placement.beside.indexOf(b), pin.type === 'supply' ? 2 : pin.type === 'ground' ? 1 : 0, pin.number] };
  });
  const inTurn = [...fromBoard.map((x) => ({ ...x, phase: !wired || x.key[0] < 0 ? 0 : phase(x.j.from) })), ...straight.map((x) => ({ ...x, phase: phase(x.j.joins[0].from, x.j.joins.length) }))]
    .sort((a, b) => Number(a.key[0] >= 0) - Number(b.key[0] >= 0) || a.phase - b.phase || a.key[0] - b.key[0] || a.key[1] - b.key[1] || a.key[2] - b.key[2])
    .map(({ j }) => j);
  for (const j of inTurn) {
    if ('joins' in j) {
      boardSteps.push(directStep(j, flatWires ? 'Jumpers' : 'Wires'));
      continue;
    }
    const socket = j.from;
    const pin = pinOf(j);
    if (socket.kind !== 'socket' || !pin) continue;
    const entry = besideEntry(placement.beside.find((b) => b.ref === socket.ref)!);
    const type = entry.package.type as BoardPackage | 'MODULE';
    const strip = j.to.kind === 'hole' ? describeStrip(j.to, true) : undefined;
    const into = `The other end goes into ${j.to.kind === 'rail' ? `the ${railLabel(j.to.rail, placement)}` : label(j.to)}`;
    const long = `${into}${strip ? `, ${strip.startsWith('the strip') ? strip : `the strip of ${strip}`}` : ''}.`;
    if (type === 'MODULE') {
      // Only what is printed at the pin, never where it is: the student's board may have its pins in
      // another order.
      const is = entry.pins.find((p) => p.name === pin.name)!;
      if (is.end) {
        const goes = j.to.kind === 'rail' ? `the ${railLabel(j.to.rail, placement)}` : label(j.to);
        boardSteps.push({
          group: flatWires ? 'Jumpers' : 'Wires',
          title: `Wire ${endTitle(socket)}`,
          detail: j.own ? `${socket.ref}'s own wire` : `Jumper wire, ${wireColour(j, placement)}`,
          at: [label(socket), label(j.to)],
          notes: j.own
            ? [`${upper(wireSaid(socket))} goes into ${goes}.`, ...eitherWay(socket)]
            : [
                ...(sharing(socket) ? [`Push one end into the terminal marked ${socket.mark} on ${socket.ref}, its screw still loose.`] : is.end === 'screw' ? screwed('one end', socket) : [`Push one end into the plug on ${wireSaid(socket)}.`]),
                fits(long) ? long : `${into}.`,
                ...(sharing(socket) ? [`${upper(wireSaid(sharing(socket)!))} goes in there too, in a later step.`] : []),
              ],
          item: { type: 'jumper', id: j.id },
          ...(j.own ? {} : { need: wireItem(j, placement) }),
          targets: [socket, j.to],
        });
        continue;
      }
      boardSteps.push({
        group: flatWires ? 'Jumpers' : 'Wires',
        title: `Wire ${socket.ref} ${pinLabelled(socket.mark)}`,
        detail: `Female-to-male jumper wire, ${wireColour(j, placement)}`,
        at: [label(socket), label(j.to)],
        notes: [`The female end goes onto ${markedPin(socket.mark)} on ${socket.ref}.`, fits(long) ? long : `${into}.`],
        item: { type: 'jumper', id: j.id },
        need: wireItem(j, placement),
        targets: [socket, j.to],
      });
      continue;
    }
    const where = whereOn(type, pin.number);
    boardSteps.push({
      group: flatWires ? 'Jumpers' : 'Wires',
      title: `Wire ${socket.ref} pin ${pin.name}`,
      detail: `${malePins(type) ? 'Female-to-male jumper wire' : 'Jumper wire'}, ${wireColour(j, placement)}`,
      at: [label(socket), label(j.to)],
      notes: [
        // Two short lines where the board goes by its name.
        ...(!malePins(type)
          ? onBoard(`One end goes into the socket marked ${socket.mark} on ${socket.ref}`, where)
          : onBoard(`The female end goes onto the pin marked ${socket.mark} on ${socket.ref}`, `the ${ordinal(fromUsb(type, pin.number))} from the USB end ${where}`)),
        !names.on || fits(long) ? long : `${into}.`,
      ],
      item: { type: 'jumper', id: j.id },
      need: wireItem(j, placement),
      targets: [socket, j.to],
    });
  }

  // A wire of a part's own, by its colour: "the red wire of BT1"; or one of two that are alike.
  function wireSaid(p: Socket): string {
    const entry = besideEntry(placement.beside.find((b) => b.ref === p.ref)!);
    return entry.module!.wires === 'alike' ? `${entry.pins[0].name === p.pin ? 'one' : 'the other'} wire of ${p.ref}` : `the ${p.mark} wire of ${p.ref}`;
  }
  // "M1 red", "U2 terminal OUT1".
  function endTitle(p: Socket): string {
    const entry = besideEntry(placement.beside.find((b) => b.ref === p.ref)!);
    if (entry.pins.find((x) => x.name === p.pin)!.end === 'screw') return `${p.ref} terminal ${p.mark}`;
    return entry.module!.wires === 'alike' ? `${p.ref}, ${entry.pins[0].name === p.pin ? 'one wire' : 'the other wire'}` : `${p.ref} ${p.mark}`;
  }
  function eitherWay(p: Socket): string[] {
    const entry = besideEntry(placement.beside.find((b) => b.ref === p.ref)!);
    return entry.module!.wires === 'alike' && entry.pins[0].name === p.pin ? ['Its two wires can go either way round.'] : [];
  }
  // Into a screw terminal, in one line where that fits. Of two with one label between them it is either, and
  // then the other.
  function screwed(what: string, to: Socket): string[] {
    const pins = besideEntry(placement.beside.find((b) => b.ref === to.ref)!).pins;
    const is = pins.find((p) => p.name === to.pin)!;
    const which = !is.pair ? 'the' : pins.find((p) => p.pair && p.unit === is.unit) === is ? 'either' : 'the other';
    const [one, ...two] = [`Push ${what} into ${which} terminal marked ${to.mark} on ${to.ref} and tighten it.`, `${upper(what)} goes into ${which} terminal marked ${to.mark} on ${to.ref}.`, 'Push it in and tighten the screw.'];
    if (!names.on || two.every(fits)) return fits(one) ? [one] : two;
    return fits(one) ? [one] : [`Use ${which} terminal marked ${to.mark} on ${to.ref}.`, `Push ${what} in and tighten the screw.`];
  }
  function directStep(d: PlacedDirect, group: StepGroup): BuildStep {
    const { from, to } = d.joins[0];
    const step = { group, item: { type: 'jumper' as const, id: d.id }, targets: d.joins.flatMap((j) => [j.from, j.to]) };
    if (d.plug && to.row === undefined && endAt(to, placement) === 'column') {
      const [signal, , ground] = d.joins.map((j) => j.from.mark);
      return { ...step, title: `Plug ${from.ref} into ${to.ref}`, detail: `${from.ref}'s own plug`, at: [`${from.ref} plug`, `${to.ref} number ${to.mark}`], notes: [`Push the plug of ${from.ref} onto the three pins of number ${to.mark} on ${to.ref}.`, `Its ${ground} wire goes in the row marked GND, its ${signal} one in PWM.`] };
    }
    if (d.plug) return { ...step, title: `Plug ${from.ref} into ${to.ref}`, detail: `${from.ref}'s own plug`, at: [`${from.ref} plug`, `${to.ref} socket`], notes: [`Push the plug of ${from.ref} into the socket on ${to.ref}.`] };
    return { ...step, title: `Wire ${endTitle(from)}`, detail: `${from.ref}'s own wire`, at: [label(from), label(to)], notes: [...screwed(wireSaid(from), to), ...eitherWay(from), ...(d.shared ? ['The jumper wire is in there too: pull each one gently.'] : [])] };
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
      title: placeTitle(part.ref, part.value),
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

  const checklist: string[] = [
    ...(power ? [powerReminder(power)] : []),
    ...(bench.length ? ['The supply is switched off.'] : []),
    ...(cellLeads.length ? [`The ${batteryWord} ${batteries.length === 1 ? 'is' : 'are'} not clipped on yet.`] : []),
    ...(boards.length ? ['The USB cable is unplugged.'] : []),
    ...holders.map((ref) => `The batteries are not in ${holderSaidOf(ref)} yet.`),
  ];
  const jumpersOn = placement.beside.flatMap((b) => (besideEntry(b).module?.jumpers ?? []).flatMap((j) => (places.get(b.ref)?.[j.id] === undefined ? [] : [{ ref: b.ref, text: jumperIs(j, places.get(b.ref)![j.id]) }])));
  checklist.push(...jumpersOn.map((j) => `On ${j.ref}, ${j.text}.`));
  const screws = [...placement.jumpers.map((j) => j.from), ...(placement.direct ?? []).flatMap((d) => d.joins.map((j) => j.to))].some((p) => endAt(p, placement) === 'screw');
  if (screws) checklist.push(`${SCREWS}.`);
  const modules = placement.beside.filter((b) => b.package.type === 'MODULE').map((b) => ({ ref: b.ref, power: powerOn(b, besideEntry(b).pins, placement, circuit, label) }));
  for (const b of placement.beside) {
    const power = modules.find((m) => m.ref === b.ref)?.power;
    if (power) {
      const { pin, rail } = signs(power);
      const line = (these: typeof power) => `On ${b.ref}, ${listed(these.map((p, i) => `${pin(p.mark)} ${i ? '' : 'goes '}to ${rail(p.to)}`))}.`;
      const half = Math.ceil(power.length / 2);
      if (power.length) checklist.push(...(names.on && power.length > 1 && !fits(line(power)) ? [line(power.slice(0, half)), line(power.slice(half))] : [line(power)]));
      continue;
    }
    checklist.push(`${b.ref} ${names.on ? 'lies with its USB socket at the far left' : faces(b.package.type, rows)}.`);
    if (fromBoard.some(({ j }) => j.from.kind === 'socket' && j.from.ref === b.ref)) checklist.push(`Each wire from ${b.ref} is in the socket its step says${names.on ? '' : ': count along the header from its end'}.`);
  }
  for (const ic of placement.ics) checklist.push(`${ic.ref} ${faces(catalog.entry(ic.part)!.package.type, rows)}.`);
  const compare = comparePins([...placement.beside.filter((b) => !holders.includes(b.ref)), ...placement.ics], catalog, names);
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
    detail: [...(bench.length ? ['Bench supply'] : []), ...(cellLeads.length ? [batteries.length === 1 ? 'Battery' : 'Batteries'] : []), ...(boards.length ? ['USB'] : []), ...(holders.length ? ['batteries'] : [])].join(' and ').replace(/^b/, 'B'),
    at: [
      ...bench.map((s) => `${s.volts === 0 ? 'Ground' : `${s.volts > 0 ? '+' : ''}${s.volts} V`} to ${railLabel(s.rail, placement).split(' (')[0]}`),
      ...cellLeads.map((s) => `${listed(cells.leads.get(s.net)!)} to ${railLabel(s.rail, placement).split(' (')[0]}`),
      ...boards.map((ic) => `${ic.ref} to your computer over USB`),
      ...holders.map((ref) => `Batteries into ${holderSaidOf(ref)}`),
    ],
    notes: [
      ...cells.joins.map((legs) => `Join ${listed(legs)}: the ${batteryWord} sit in a row, as in a battery holder.`),
      ...(boards.length ? [`Upload your program to ${listed(boards.map((ic) => ic.ref))} first: its pins do what the program says.`] : []),
      ...minusRails.filter(({ rail }) => [...bench, ...cellLeads].some((s) => s.rail === rail)).map(({ rail, volts }) => `The ${volts} V lead goes to the ${railLabel(rail, placement).split(' (')[0]}, not to the blue rail next to it: on this board that red rail is the minus supply.`),
      ...(leads.length ? [`Any hole along the same rail works${leads.every((l) => [1, placement.board.columns].every(reachOf(placement, l.at.rail))) ? '' : ', on the same half of the board'}.`] : []),
      ...(bench.length ? ['Leads that end in clips don\'t fit a hole: put a short wire in it and clip onto that.'] : []),
      ...(boards.length && bench.length ? ['Plug in the USB cable before you switch on the supply.'] : []),
      ...(holders.length ? [`${boards.length ? 'Plug in the USB cable first, then put' : bench.length ? 'Switch on the supply first, then put' : 'Put'} the batteries in ${names.on && holders.length > 1 ? 'their holders' : listed(holders.map(holderSaidOf))}.`] : []),
      holders.length
        ? `If anything gets hot or smells, ${boards.length ? 'unplug the USB cable and ' : bench.length ? 'switch off and ' : ''}take the batteries out.`
        : bench.length || boards.length || !cellLeads.length
        ? 'If anything gets hot or smells, switch off at once and check the steps again.'
        : `If anything gets hot or smells, take the ${batteryWord} off at once and check the steps again.`,
    ],
    targets: leads.map((l) => l.at),
    power: { leads, usb: boards.map((ic) => ic.ref), ...(holders.length ? { batteries: holders } : {}) },
    need: bench.length ? { kind: 'supply', label: `Bench supply, ${supplyText}`, count: 1 } : cellLeads.length ? batteryItem(batteries[0].value) : boards.length || !holders.length ? usb(boards[0]) : batteryItem(partOf(holders[0])!.value),
  });

  const { leds, sentences } = expected(circuit);
  // The leads as the step "Power on" says them.
  const to = (s: SupplyLead) => `to ${railLabel(s.rail, placement).split(' (')[0]}`;
  const ground = bench.find((s) => s.volts === 0);
  const live = bench.filter((s) => s.volts !== 0);
  const supply = [
    ...live.map((s, i) => `Supply set to ${s.volts > 0 ? '+' : ''}${s.volts} V: ${s.volts > 0 ? 'plus' : 'minus'} ${to(s)}${ground && i === 0 ? `, ground ${to(ground)}` : ''}.`),
    ...(ground && !live.length ? [`Supply: ground ${to(ground)}.`] : []),
    // One battery in one line, several by the rail they go to.
    ...(cellLeads.length && batteries.length === 1
      ? [`${batteries[0].ref}: ${cellLeads.map((s) => `${cells.leads.get(s.net)![0].split(' ').at(-1)} ${to(s)}`).join(', ')}.`]
      : cellLeads.map((s) => `${listed(cells.leads.get(s.net)!)} ${to(s)}.`)),
    ...cells.joins.map((legs) => `${listed(legs)} are joined.`),
  ];
  const checks = faultChecks({
    placement,
    catalog,
    names,
    steps,
    name,
    faces: (type) => faces(type, rows),
    first: holders.length ? `${bench.length ? 'Switch the supply off and take' : boards.length ? 'Unplug the USB cable and take' : 'Take'} the batteries out first.` : bench.length ? 'Switch the supply off first.' : cellLeads.length ? `Take the ${batteryWord} off first.` : 'Unplug the USB cable first.',
    supply,
    boards: boards.map((b) => b.ref),
    modules,
    ...(wired ? { ends: { screws, holders: holders.map((ref) => ({ ref, called: names.on ? names.of(ref).replace(/battery/, 'holder') : ref })), jumpers: jumpersOn, alike: placement.beside.filter((b) => besideEntry(b).module?.wires === 'alike').map((b) => b.ref) } } : {}),
  });
  steps.push({
    group: 'Check',
    title: "It's built!",
    detail: sentences.length ? 'What you should see' : 'Nicely done',
    at: [],
    notes: [],
    targets: [],
    finish: { leds, see: sentences, look: checks.map((c) => c.text), checks },
  });

  return names.on ? steps.map((s) => withNames(s, names)) : steps;
}

// A step written with refs, as a student without a schematic reads it.
function withNames(s: BuildStep, names: Names): BuildStep {
  const all = (texts: string[]) => texts.map(names.in);
  return {
    ...s,
    title: names.in(s.title),
    detail: names.in(s.detail),
    at: all(s.at),
    notes: all(s.notes),
    ...(s.checklist ? { checklist: all(s.checklist) } : {}),
    ...(s.compare ? { compare: { line: names.in(s.compare.line), sheets: s.compare.sheets.map((x) => ({ ...x, called: names.in(names.ranges(x.refs)) })) } } : {}),
    ...(s.finish ? { finish: { ...s.finish, see: all(s.finish.see), look: all(s.finish.look), checks: s.finish.checks.map((c) => ({ ...c, text: names.in(c.text) })) } } : {}),
  };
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
  MODULE: 'lies flat, its pins towards the breadboard',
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

// A module's switch only joins its pin to ground, so the program has to turn on the pull-up of the
// board's pin it goes to. Not where a resistor on that wire does it.
function pulledUp(ref: string, entry: CatalogEntry, circuit: Circuit, catalog: Catalog): string[] {
  const kind = (pin: string) => circuit.parts.find((p) => p.ref === pin.slice(0, pin.indexOf('.')));
  const marks = entry.pins.filter((p) => p.pullUp).flatMap((p) => {
    const pins = circuit.nets.find((n) => n.pins.includes(`${ref}.${p.name}`))?.pins ?? [];
    const read = pins.some((x) => kind(x)?.part && catalog.entry(kind(x)!.part!)?.family === 'controller');
    return read && !pins.some((x) => kind(x)?.kind === 'resistor') ? [labelOn(entry, p.name, circuit.parts.find((x) => x.ref === ref)?.labels)] : [];
  });
  return marks.length ? [`Turn on the pull-up for ${listed(marks)} in your code.`] : [];
}

// The pins of a module that the app never wires: the jumpers on an L298N's ENA and ENB stay there, and a
// servo driver has its servos' supply at a screw terminal, not at the pin with the same label.
function neverWired(ref: string, entry: CatalogEntry, circuit: Circuit): string[] {
  const labels = circuit.parts.find((x) => x.ref === ref)?.labels;
  const of = (leave: 'jumper' | 'free') => entry.pins.filter((p) => p.leave === leave).map((p) => labelOn(entry, p.name, labels));
  const [on, free] = [of('jumper'), of('free')];
  return [
    ...(on.length ? [`Keep the ${on.length > 1 ? 'jumpers' : 'jumper'} on ${listed(on)} in place.`] : []),
    ...(free.length ? [`Leave the ${free.length > 1 ? 'pins' : 'pin'} marked ${listed(free)} empty.`] : []),
  ];
}

// The pins of a module that may stay open and have no wire here: said, so that nobody looks for one.
function leftFree(ref: string, entry: CatalogEntry, circuit: Circuit): string[] {
  const labels = circuit.parts.find((x) => x.ref === ref)?.labels;
  const free = entry.pins.filter((p) => p.optional && !p.leave && !circuit.nets.some((n) => n.pins.includes(`${ref}.${p.name}`))).map((p) => labelOn(entry, p.name, labels));
  return free.length ? [`Leave ${listed(free)} without a wire.`] : [];
}

// The power wires of a module, plus before ground: what is printed at each pin, the wire, and where
// it goes by what is printed there: + or - for a rail. A supply without a rail of its own (an
// Arduino's 3.3 V) or a minus one, whose rail is a red one, by its volts; one from a part on the
// breadboard, such as a regulator, by its hole.
// A battery's wire that goes straight to a screw terminal is told with the battery: "red goes to U2 VS".
function powerOn(b: PlacedBoard, pins: CatalogEntry['pins'], placement: Placement, circuit: Circuit, label: (p: Point) => string): { mark: string; to: string; wire: string }[] {
  const typeOf = (p: Socket) => (p.ref === b.ref ? pins.find((x) => x.name === p.pin)?.type : undefined);
  return (['supply', 'ground'] as const).flatMap((type) => [
    ...(placement.direct ?? []).flatMap((d) => (d.plug || typeOf(d.joins[0].from) !== type ? [] : [{ mark: d.joins[0].from.mark, to: label(d.joins[0].to), wire: d.id }])),
    ...placement.jumpers.flatMap((j) => {
      const { from } = j;
      if (from.kind !== 'socket' || from.ref !== b.ref || pins.find((p) => p.name === from.pin)?.type !== type) return [];
      const volts = circuit.supplies.find((s) => s.net === j.net)?.volts;
      // With a plus of its own on each red rail, + alone doesn't say which.
      const which = (volts ?? 0) > 0 && new Set(placement.supplies.filter((s) => s.volts > 0 && Object.values(placement.rails).includes(s.net)).map((s) => s.volts)).size > 1;
      const to = j.to.kind === 'rail' && (volts ?? 0) >= 0 && !which ? (j.to.rail.endsWith('+') ? '+' : '-') : volts === undefined ? label(j.to) : volts === 0 ? 'ground' : `${volts > 0 ? '+' : ''}${volts} V`;
      return [{ mark: endMark(from), to, wire: j.id }];
    }),
  ]);
  // A screw terminal with the same label as a pin is told apart from it.
  function endMark(p: Socket): string {
    const twin = pins.find((x) => x.name === p.pin)!.end === 'screw' && b.pins.some((x) => x.name !== p.pin && x.socket.kind === 'socket' && x.socket.mark === p.mark && !pins.find((y) => y.name === x.name)!.end);
    return twin ? `terminal ${p.mark}` : p.mark;
  }
}

// Said of every screw terminal in use, before the power goes on.
const SCREWS = 'Each screw terminal holds its wire: pull each one gently';

// 1st, 2nd, 3rd, 4th, ..., 11th, 12th, 13th, 21st.
const ordinal = (n: number): string => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;

// Where what lies beside the breadboard goes, and how long a line about a module may be.
const LIES: Record<Lies['side'], string> = { left: 'Left of the breadboard', above: 'Above the breadboard', below: 'Below the breadboard' };
const LONGEST_LINE = 80;

// How a board beside the breadboard goes down, and what kind of wire goes from it.
// An ESP32 board's pins point down; the 3D view draws them going on up through it, and each wire's
// female end on top.
const FEMALE_ENDS =
  'The female end of a female-to-male jumper wire goes onto a pin under the board, and the male end into the breadboard. The 3D view draws the female end on top of the board, over that pin, so that you can see which one it is.';

const BESIDE_NOTES: Record<BoardPackage, string[]> = {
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
  return { kind: entry.family ?? 'ic', ...(entry.family ? { pack: entry.package.type } : {}), ...(entry.package.board ? { board: { ...entry.package.board, pins: entry.package.pins } } : {}), label, count: 1 };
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
