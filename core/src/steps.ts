// Turns a placement into the build guide: one action per step, in an order that works
// with real hands: rails, chips, flat wires, then parts from lowest to tallest, then a
// check before the supply goes on.

import type { Circuit, PartKind } from './circuit.ts';
import { checkedBy } from './catalog.ts';
import type { Catalog, CatalogEntry, Family } from './catalog.ts';
import { isThreeLegged } from './devices.ts';
import { BOTTOM_ROWS, halfOf, hole, holeName, pointKey, railHalf, rowY, TOP_ROWS } from './board.ts';
import type { Hole, Point, RailName } from './board.ts';
import { resistorBands } from './bands.ts';
import type { BandColor } from './bands.ts';
import { lineCrosses, partFootprint } from './bodies.ts';
import { expected } from './expect.ts';
import type { LedBehaviour } from './expect.ts';
import { compareRefs, MOUNTS } from './mounting.ts';
import { listed } from './naming.ts';
import { bodyOf } from './packages.ts';
import type { PackageType } from './packages.ts';
import type { Placement, PlacedJumper } from './place.ts';
import { formatFarads, formatHenries, formatOhms, parseValue } from './values.ts';

export type StepGroup = 'Kit' | 'Power' | 'Chips' | 'Wires' | 'Parts' | 'Check';
export const STEP_GROUPS: readonly StepGroup[] = ['Kit', 'Power', 'Chips', 'Wires', 'Parts', 'Check'];

// One line of the parts list: what it is, how many, and enough to draw it.
export interface KitItem {
  kind: 'board' | 'supply' | 'adapter' | Family | PartKind | 'wire';
  // Parts with fixed feet: the shape to draw.
  pack?: PackageType;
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
  // The last step: what the finished circuit does, and what to look at if it doesn't.
  finish?: { leds: Record<string, LedBehaviour>; see: string[]; look: string[] };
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
    case 'inductor':
      return { kind, label: v !== undefined ? formatHenries(v) : (value ?? ''), count: 1 };
    case 'photoresistor':
      return { kind, label: 'Photoresistor', count: 1 };
    case 'thermistor':
      return { kind, label: `${v !== undefined ? `${formatOhms(v)} thermistor` : 'Thermistor'}`, count: 1 };
    case 'led':
      return { kind, label: value ? `${value} LED` : 'LED', count: 1, colour: value };
    default:
      return kind === 'zener' ? { kind, label: value ? `${value} zener` : 'Zener diode', count: 1 } : { kind: 'diode', label: value ?? 'Diode', count: 1 };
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
  for (const ic of placement.ics) add(icItem(catalog.entry(ic.part)!, ic.value));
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

  // Chips go in before the wires; the other parts with fixed feet after them.
  const fixedFeet: BuildStep[] = [];
  for (const ic of placement.ics) {
    const entry = catalog.entry(ic.part)!;
    const half = ic.pins.length / 2;
    const last = ic.startCol + half - 1;
    const pin1 = ic.pins.find((p) => p.number === 1)!;
    if (entry.family) {
      fixedFeet.push({
        group: 'Parts',
        title: `Place ${ic.ref}${ic.value ? ` (${ic.value})` : BY_NUMBER.has(entry.family) ? ` (${entry.partNumber})` : ''}`,
        detail: entry.description,
        at: footOf(ic.pins.map((p) => p.hole)),
        notes: [...wayRound(entry, ic.pins), ...(entry.note ? [entry.note] : [])],
        item: { type: 'ic', id: ic.ref },
        targets: ic.pins.map((p) => p.hole),
        need: icItem(entry, ic.value),
      });
      continue;
    }
    const onAdapter = entry.package.type === 'SOIC';
    steps.push({
      group: 'Chips',
      title: `Place ${ic.ref} (${entry.partNumber})`,
      detail: `${entry.description}, ${ic.pins.length}-pin ${onAdapter ? 'chip on an adapter board' : 'DIP'}`,
      at: [`e${ic.startCol}-e${last}`, `f${ic.startCol}-f${last}`],
      notes: onAdapter
        ? [
            'The adapter board straddles the center channel.',
            `Its pin 1 goes in ${holeName(pin1.hole)}, at the bottom left. Look for a 1 or a square pad.`,
          ]
        : ['It straddles the center channel.', `Notch faces left. The dot marks pin 1, at ${holeName(pin1.hole)}.`],
      item: { type: 'ic', id: ic.ref },
      targets: [pin1.hole],
      need: icItem(entry),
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
  let feetDone = false;
  for (const part of parts) {
    if (!feetDone && MOUNTS[part.kind]?.style !== 'axial') {
      steps.push(...fixedFeet);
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
      case 'diode':
      case 'zener':
        detail = part.kind === 'zener' ? 'Zener diode' : 'Diode';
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

  if (!feetDone) steps.push(...fixedFeet);

  const checklist = ['The supply is switched off.'];
  for (const ic of placement.ics) checklist.push(`${ic.ref} ${FACES[catalog.entry(ic.part)!.package.type]}.`);
  const onlyAi = placement.ics.filter((ic) => checkedBy(catalog.entry(ic.part)!) === 'ai').map((ic) => `${ic.ref} (${ic.part})`);
  if (onlyAi.length) checklist.push(`You compared ${listed(onlyAi)} with the datasheet: only AI has checked ${onlyAi.length === 1 ? 'its' : 'their'} pins so far.`);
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

  // Names printed on the schematic: where to connect a switch, a signal or a meter.
  const given = new Set<string>();
  const ends = (circuit.terminals ?? []).flatMap(({ name, pin }) => {
    // Each gets a hole of its own while the strip has any left.
    const spot = freeHole(pin, placement, given) ?? freeHole(pin, placement);
    if (spot) given.add(pointKey(spot));
    return spot ? [{ name, spot }] : [];
  });
  if (ends.length) {
    steps.push({
      group: 'Check',
      title: 'Connect your signals',
      detail: 'Switches, signal and meter',
      at: ends.map((e) => `${e.name}: ${holeName(e.spot)}`),
      notes: ['Use the ground rail as the ground of your signal and meter.'],
      targets: ends.map((e) => e.spot),
    });
  }

  const { leds, sentences } = expected(circuit);
  const look = ['Switch the supply off first.'];
  const families = new Set(placement.ics.map((ic) => catalog.entry(ic.part)!.family ?? 'chip'));
  const flat = placement.ics.map((ic) => catalog.entry(ic.part)!).filter((e) => e.package.type === 'TO-92');
  const chips = placement.ics.filter((ic) => !catalog.entry(ic.part)!.family).length;
  if (chips) look.push(chips === 1 ? "The chip's notch faces left." : "Every chip's notch faces left.");
  if (flat.length) look.push(`The flat side of each ${flat.every((e) => isThreeLegged(e.family)) ? 'transistor' : 'small part with three legs'} faces you.`);
  if (placement.ics.some((ic) => ic.package.type === 'TO-220' || ic.package.type === 'TO-225')) look.push('The printed side of each power part faces you, with the metal at the back.');
  if (families.has('buzzer')) look.push('The longer pin of the buzzer is on the left.');
  if (placement.parts.some((p) => p.kind === 'led')) look.push('The long leg of each LED is where its step says.');
  if (placement.parts.some((p) => p.kind === 'capacitor-polarized')) look.push('The stripe of each tall capacitor is on its minus side.');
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

// Parts whose number says which one it is, so it is in the title of their step.
const BY_NUMBER = new Set<Family>(['transistor', 'mosfet', 'jfet', 'regulator', 'sensor', 'display']);

// Which way round it goes, for the check before power on.
const FACES: Record<PackageType, string> = {
  DIP: 'notch faces left',
  SOIC: 'notch faces left',
  'TO-92': 'flat side faces you',
  'TO-220': 'printed side faces you, metal tab at the back',
  'TO-225': 'printed side faces you, metal at the back',
  TRIMMER: 'screw is on the left',
  SLIDE: 'is pushed all the way in',
  BUTTON: 'sits across the channel',
  DISPLAY: 'decimal point is at the bottom right',
  ROUND: 'longer pin is on the left',
};

// Where its feet go: "f4, f5, f6", or the two rows of a part that has more.
function footOf(holes: Hole[]): string[] {
  const rows = [...new Set(holes.map((h) => h.row))].sort();
  return rows.map((row) => {
    const cols = holes.filter((h) => h.row === row).map((h) => h.col).sort((a, b) => a - b);
    return cols.length > 3 ? `${row}${cols[0]}-${row}${cols.at(-1)}` : cols.map((c) => `${row}${c}`).join(', ');
  });
}

function wayRound(entry: CatalogEntry, pins: { name: string; hole: Hole }[]): string[] {
  const at = (name: string) => holeName(pins.find((p) => p.name === name)!.hole);
  switch (entry.family) {
    case 'transistor':
    case 'mosfet':
    case 'jfet':
    case 'regulator':
    case 'sensor':
      return [STANDS[entry.package.type]!, `From left to right: ${pins.map((p) => `${LEG[p.name] ?? p.name} in ${holeName(p.hole)}`).join(', ')}.`];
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
    default:
      return [];
  }
}
const LEG: Record<string, string> = { B: 'base', C: 'collector', E: 'emitter', G: 'gate', D: 'drain', S: 'source', IN: 'input', INPUT: 'input', OUT: 'output', OUTPUT: 'output', VOUT: 'output', '+VS': 'supply', GND: 'ground', ADJUST: 'adjust' };
const STANDS: Partial<Record<PackageType, string>> = {
  'TO-92': 'The flat side faces you (towards row j). Spread the legs to three holes.',
  'TO-220': 'The printed side faces you (towards row j), and the metal tab is at the back.',
  'TO-225': 'The printed side faces you (towards row j), and the metal is at the back.',
};

// What one chip, or part with fixed feet, looks like on the parts list.
function icItem(entry: CatalogEntry, value?: string): KitItem {
  if (entry.package.type === 'SOIC') return { kind: 'adapter', label: `${entry.partNumber} on an adapter board`, count: 1 };
  const ohms = parseValue(value ?? '');
  const label = entry.family === 'potentiometer' && value ? `${ohms !== undefined ? formatOhms(ohms) : value} potentiometer` : entry.family === 'button' ? 'Push button' : entry.family === 'switch' ? 'Slide switch' : entry.family === 'buzzer' ? 'Buzzer' : entry.partNumber;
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
