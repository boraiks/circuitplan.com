// Turns a placement into the build guide: one action per step, in an order that works
// with real hands: rails, chips, flat wires, then parts from lowest to tallest, then a
// check before the supply goes on.

import type { Circuit } from './circuit.ts';
import type { Catalog } from './catalog.ts';
import { halfOf, holeName, railHalf } from './board.ts';
import type { Hole, Point, RailName } from './board.ts';
import { resistorBands } from './bands.ts';
import type { BandColor } from './bands.ts';
import { compareRefs, MOUNTS } from './mounting.ts';
import type { Placement, PlacedJumper } from './place.ts';
import { formatFarads, formatOhms, parseValue } from './values.ts';

export type StepGroup = 'Kit' | 'Power' | 'Chips' | 'Wires' | 'Parts' | 'Check';
export const STEP_GROUPS: readonly StepGroup[] = ['Kit', 'Power', 'Chips', 'Wires', 'Parts', 'Check'];

// One line of the parts list: what it is, how many, and enough to draw it.
export interface KitItem {
  kind: 'board' | 'supply' | 'ic' | 'resistor' | 'capacitor' | 'capacitor-polarized' | 'led' | 'diode' | 'wire';
  label: string;
  count: number;
  bands?: BandColor[];
  colour?: string; // wires and LEDs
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
  // The parts list (first step only), and what this step uses.
  kit?: KitItem[];
  need?: KitItem;
}

const railLabel = (rail: RailName, placement: Placement): string => {
  const side = railHalf(rail) === 'top' ? 'top' : 'bottom';
  const colour = rail.endsWith('+') ? 'red' : 'blue';
  const net = placement.rails[rail];
  const supply = placement.supplies.find((s) => s.net === net);
  const volts = supply ? (supply.volts === 0 ? 'ground' : `${supply.volts > 0 ? '+' : ''}${supply.volts} V`) : '';
  return `${side} ${colour} rail${volts ? ` (${volts})` : ''}`;
};

const pointLabel = (p: Point, placement: Placement): string =>
  p.kind === 'hole' ? holeName(p) : railLabel(p.rail, placement);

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
    case 'capacitor-polarized':
      return { kind, label: v !== undefined ? formatFarads(v) : (value ?? ''), count: 1 };
    case 'led':
      return { kind, label: value ? `${value} LED` : 'LED', count: 1, colour: value };
    default:
      return { kind: 'diode', label: value ?? 'Diode', count: 1 };
  }
}

function wireItem(j: PlacedJumper, placement: Placement): KitItem {
  const colour = wireColour(j, placement);
  return { kind: 'wire', label: 'Jumper wire', count: 1, colour: colour === 'any other colour' ? 'other' : colour };
}

export function buildSteps(circuit: Circuit, catalog: Catalog, placement: Placement): BuildStep[] {
  const steps: BuildStep[] = [];

  // First, like the first page of a flat-pack manual: everything you need, counted.
  const kit: KitItem[] = [{ kind: 'board', label: placement.board.name, count: 1 }];
  const add = (item: KitItem) => {
    const same = kit.find((k) => k.kind === item.kind && k.label === item.label && k.colour === item.colour);
    if (same) same.count++;
    else kit.push({ ...item });
  };
  for (const ic of placement.ics) add({ kind: 'ic', label: catalog.entry(ic.part)?.partNumber ?? ic.part, count: 1 });
  for (const part of [...placement.parts].sort((a, b) => compareRefs(a.ref, b.ref))) add(partItem(part.kind, part.value));
  for (const j of placement.jumpers) add(wireItem(j, placement));
  const supplyText = placement.supplies
    .filter((s) => s.volts !== 0)
    .map((s) => `${s.volts > 0 ? '+' : ''}${s.volts} V`)
    .join(' and ');
  kit.push({ kind: 'supply', label: `Bench supply, ${supplyText}`, count: 1 });
  steps.push({
    group: 'Kit',
    title: 'Get your parts ready',
    detail: 'Lay them out before you start',
    at: [],
    notes: [],
    targets: [],
    kit,
  });

  // What sits in a strip, for explaining where a wire goes.
  const describeStrip = (h: Hole): string | undefined => {
    const same = (o: Hole) => o.col === h.col && halfOf(o.row) === halfOf(h.row);
    for (const ic of placement.ics) {
      const pin = ic.pins.find((p) => same(p.hole));
      if (pin) return `${ic.ref} pin ${pin.number} (${pin.name})`;
    }
    // Parts go in after the wires, so name the strip they will use.
    const legs = placement.parts.flatMap((p) => p.legs.filter((l) => same(l.hole)).map(() => p.ref));
    return legs.length ? `the strip for ${legs.join(' and ')}` : undefined;
  };

  // Power: join the rails the supply doesn't clip onto directly.
  for (const j of placement.jumpers.filter((x) => x.purpose === 'rail-bridge')) {
    steps.push({
      group: 'Power',
      title: j.from.kind === 'rail' && j.from.rail.endsWith('+') ? 'Join the red rails' : 'Join the blue rails',
      detail: `Jumper wire, ${wireColour(j, placement)}`,
      at: [pointLabel(j.from, placement), pointLabel(j.to, placement)],
      notes: ['This carries the supply from the top rail to the bottom one.'],
      item: { type: 'jumper', id: j.id },
      need: wireItem(j, placement),
      targets: [j.from, j.to],
    });
  }

  for (const ic of placement.ics) {
    const entry = catalog.entry(ic.part)!;
    const half = ic.pins.length / 2;
    const last = ic.startCol + half - 1;
    const pin1 = ic.pins.find((p) => p.number === 1)!;
    steps.push({
      group: 'Chips',
      title: `Place ${ic.ref} (${entry.partNumber})`,
      detail: `${entry.description}, ${ic.pins.length}-pin DIP`,
      at: [`e${ic.startCol}-e${last}`, `f${ic.startCol}-f${last}`],
      notes: [
        'It straddles the center channel.',
        `Notch faces left. The dot marks pin 1, at ${holeName(pin1.hole)}.`,
      ],
      item: { type: 'ic', id: ic.ref },
      targets: [pin1.hole],
      need: { kind: 'ic', label: entry.partNumber, count: 1 },
    });
  }

  // Flat wires before parts, so nothing has to be threaded under a part later.
  const byColumn = (a: PlacedJumper, b: PlacedJumper) => a.from.col - b.from.col || a.to.col - b.to.col;
  const taps = placement.jumpers.filter((j) => j.purpose === 'rail-tap').sort(byColumn);
  const links = placement.jumpers.filter((j) => j.purpose === 'link').sort(byColumn);
  for (const j of [...taps, ...links]) {
    const ends = [j.from, j.to];
    const what = ends.filter((p): p is Hole => p.kind === 'hole').map(describeStrip).filter(Boolean);
    const rail = ends.find((p) => p.kind === 'rail');
    steps.push({
      group: 'Wires',
      title: rail && rail.kind === 'rail' ? `Wire to the ${railLabel(rail.rail, placement).split(' (')[0]}` : 'Add a link wire',
      detail: `Jumper wire, ${wireColour(j, placement)}`,
      at: ends.map((p) => pointLabel(p, placement)),
      notes: what.length ? [`Connects ${what.join(' to ')}${rail ? ' to the rail' : ''}.`] : [],
      item: { type: 'jumper', id: j.id },
      need: wireItem(j, placement),
      targets: ends,
    });
  }

  // Parts, lowest first: flat axial parts, then standing ones.
  const parts = [...placement.parts].sort((a, b) => {
    const sa = MOUNTS[a.kind]?.style === 'axial' ? 0 : 1;
    const sb = MOUNTS[b.kind]?.style === 'axial' ? 0 : 1;
    return sa - sb || compareRefs(a.ref, b.ref);
  });
  for (const part of parts) {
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
      case 'diode':
        detail = 'Diode';
        notes = [`The stripe (cathode) goes in ${holeName(leg('K'))}.`];
        break;
      case 'led':
        detail = `LED${part.value ? `, ${part.value}` : ''}`;
        notes = [`Long leg (anode) in ${holeName(leg('A'))}, short leg (cathode) in ${holeName(leg('K'))}.`];
        break;
      case 'capacitor-polarized':
        detail = 'Electrolytic capacitor';
        notes = [`The stripe marks the minus leg: minus in ${holeName(leg('-'))}, plus in ${holeName(leg('+'))}.`];
        break;
      case 'capacitor':
        detail = 'Ceramic capacitor';
        notes = ['Either direction works.'];
        break;
      default:
        detail = part.kind;
    }
    steps.push({
      group: 'Parts',
      title: `Place ${part.ref}${part.value ? ` (${part.value})` : ''}`,
      detail,
      at: [...part.legs].sort((a, b) => a.hole.col - b.hole.col).map((l) => holeName(l.hole)),
      notes,
      item: { type: 'part', id: part.ref },
      targets: part.legs.map((l) => l.hole),
      need: partItem(part.kind, part.value),
    });
  }

  const checklist = ['The supply is switched off.'];
  for (const ic of placement.ics) checklist.push(`${ic.ref} notch faces left.`);
  for (const part of placement.parts) {
    if (part.kind === 'led') checklist.push(`${part.ref} short leg is in ${holeName(part.legs.find((l) => l.pin === 'K')!.hole)}.`);
    if (part.kind === 'capacitor-polarized') {
      checklist.push(`${part.ref} stripe faces ${holeName(part.legs.find((l) => l.pin === '-')!.hole)}.`);
    }
  }
  for (const s of placement.supplies.filter((x) => x.volts !== 0)) checklist.push(`The supply is set to ${s.volts > 0 ? '+' : ''}${s.volts} V.`);
  steps.push({
    group: 'Check',
    title: 'Before you power on',
    detail: 'Go through each line',
    at: [],
    notes: [],
    targets: [],
    checklist,
  });

  steps.push({
    group: 'Check',
    title: 'Power on',
    detail: 'Bench supply',
    at: placement.supplies.map((s) => `${s.volts === 0 ? 'Ground' : `${s.volts > 0 ? '+' : ''}${s.volts} V`} to ${railLabel(s.rail, placement).split(' (')[0]}`),
    notes: ['If anything gets hot or smells, switch off at once and check the steps again.'],
    targets: [],
    need: { kind: 'supply', label: `Bench supply, ${supplyText}`, count: 1 },
  });

  return steps;
}
