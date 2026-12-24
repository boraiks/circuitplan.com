// What to look at when the finished circuit doesn't do what it should: one short line for each
// part and wire of this circuit, with its holes, the most likely fault first. It is read with a
// board that doesn't work in hand, so it stays short: a kind of part with too many of them for the
// list gets one line for all.

import { halfOf } from './board.ts';
import type { Hole } from './board.ts';
import type { Catalog } from './catalog.ts';
import { listed, refRanges } from './naming.ts';
import type { PackageType } from './packages.ts';
import type { Placement } from './place.ts';
import type { BuildStep } from './steps.ts';

export interface FaultCheck {
  text: string;
  // The step (its index) that puts this in, so that the board can show it. A line about several
  // things has none.
  step?: number;
}

export const MOST_CHECKS = 8;
export const LONGEST_CHECK = 80;

// The lines of one kind, and the one that stands for all of them when they don't fit.
interface Kind {
  lines: FaultCheck[];
  all: string;
  // Its one line says as much as the lines would, so it is the first to give up its room.
  yields?: boolean;
}

export interface FaultInput {
  placement: Placement;
  catalog: Catalog;
  // The steps before the last one.
  steps: BuildStep[];
  // A hole as the student's board prints it, and which way round a package goes.
  name: (h: Hole) => string;
  faces: (type: PackageType) => string;
  // What to switch off, take off or unplug before touching anything.
  first: string;
  // What the leads of the bench supply and the batteries go to, each as a line.
  supply: string[];
  // The microcontroller boards.
  boards: string[];
}

// The first of these that is short enough, or the last: a name can be of any length.
const fit = (...said: string[]): string => said.find((s) => s.length <= LONGEST_CHECK) ?? said.at(-1)!;

export function faultChecks({ placement, catalog, steps, name, faces, first, supply, boards }: FaultInput): FaultCheck[] {
  const stepOf = (type: 'ic' | 'part' | 'jumper', id: string): number | undefined => {
    const i = steps.findIndex((s) => s.item?.type === type && s.item.id === id);
    return i < 0 ? undefined : i;
  };
  const powerOn = steps.findIndex((s) => s.power);
  // "red rail (+9 V)" without its voltage.
  const short = (at: string) => at.split(' (')[0];

  // Wires by the names of their two ends, as on their steps.
  const wireLine = (j: Placement['jumpers'][number]): FaultCheck => {
    const step = stepOf('jumper', j.id)!;
    const [from, to] = steps[step].at.map(short);
    const start = j.from.kind === 'socket' ? `${j.from.ref} pin ${j.from.mark}` : from;
    return { text: fit(`Wire: ${start} to ${to}.`, 'Wire: both ends are where its step says.'), step };
  };
  // A wire from the pin of a board that feeds a rail: that rail has no other supply.
  const feeds = (j: Placement['jumpers'][number]): boolean => {
    const s = placement.supplies.find((x) => x.by && x.net === j.net);
    const ends = [j.from, j.to];
    if (!s || !ends.some((p) => p.kind === 'rail')) return false;
    const pins = placement.ics.find((ic) => ic.ref === s.by)?.pins ?? [];
    return ends.some((p) => (p.kind === 'socket' ? p.ref === s.by : p.kind === 'hole' && pins.some((pin) => pin.hole.col === p.col && halfOf(pin.hole.row) === halfOf(p.row))));
  };
  const wiresOf = (which: (j: Placement['jumpers'][number]) => boolean) =>
    placement.jumpers.filter(which).map(wireLine).sort((a, b) => a.step! - b.step!);

  // Parts of one kind, each with its line; `all` is said of each of them.
  const refsOf = (refs: string[], many: string, all: string) => fit(`${refRanges(refs)}: ${all}.`, `${many}: ${all}.`);
  const twoLegged = (kinds: string[], many: string, all: string, say: (at: (pin: string) => string, kind: string) => string): Kind => {
    const parts = placement.parts.filter((p) => kinds.includes(p.kind));
    return {
      lines: parts.map((p) => ({ text: fit(`${p.ref}: ${say((pin) => name(p.legs.find((l) => l.pin === pin)!.hole), p.kind)}.`, `${many}: ${all}.`), step: stepOf('part', p.ref) })),
      all: refsOf(parts.map((p) => p.ref), many, all),
    };
  };
  type Ic = Placement['ics'][number];
  const placed = (which: (ic: Ic) => boolean, many: string, all: string, say: (ic: Ic) => string[]): Kind => {
    const ics = placement.ics.filter(which);
    return {
      lines: ics.map((ic) => ({ text: fit(...say(ic).map((s) => `${ic.ref}: ${s}.`), `${many}: ${all}.`), step: stepOf('ic', ic.ref) })),
      all: refsOf(ics.map((ic) => ic.ref), many, all),
    };
  };
  const family = (ic: Ic) => catalog.entry(ic.part)!.family;
  const pin = (ic: Ic, which: string) => name(ic.pins.find((p) => p.name === which)!.hole);
  const pin1 = (ic: Ic) => name(ic.pins.find((p) => p.number === 1)!.hole);
  const legs = (ic: Ic) => `legs in ${ic.pins.map((p) => name(p.hole)).join(', ')}`;
  const standing = (types: PackageType[], many: string, all: string) =>
    placed((ic) => types.includes(ic.package.type), many, all, (ic) => [`${faces(ic.package.type)}, ${legs(ic)}`, faces(ic.package.type)]);

  const eachLead = 'Each supply or battery lead is where its step says.';
  const kinds: Kind[] = [
    // The power reaches the rails.
    { lines: supply.map((text) => ({ text: fit(text, eachLead), step: powerOn })), all: eachLead },
    { lines: wiresOf(feeds), all: fit(`Each wire from ${listed(boards)} to a rail is where its step says.`, 'Each wire from a board to a rail is where its step says.') },
    { yields: true, lines: wiresOf((j) => j.purpose === 'rail-bridge'), all: 'A wire joins the red rails, and another the blue rails.' },
    {
      yields: true,
      lines: placement.jumpers
        .filter((j) => j.purpose === 'rail-join')
        .map((j) => {
          const step = stepOf('jumper', j.id)!;
          const rail = steps[step].title.replace(/^Join the (.*) in the middle$/, '$1');
          return { text: `${rail[0].toUpperCase()}${rail.slice(1)}: if its line has a gap, a wire joins its two halves.`, step };
        }),
      all: 'Each rail with a gap in the middle has a wire across it.',
    },
    { lines: boards.map((ref) => ({ text: fit(`${ref}: your program is uploaded.`, 'Your program is uploaded.'), step: powerOn })), all: 'Your program is uploaded to each board.' },
    // The parts that work one way round only.
    twoLegged(['led'], 'LEDs', 'each long leg is in the hole its step says', (at) => `long leg in ${at('A')}, short leg in ${at('K')}`),
    twoLegged(['capacitor-polarized'], 'Tall capacitors', 'each stripe (minus) is in the hole its step says', (at) => `stripe (minus) in ${at('-')}, plus in ${at('+')}`),
    twoLegged(['diode', 'zener'], 'Diodes', 'each stripe (cathode) is in the hole its step says', (at) => `stripe (cathode) in ${at('K')}`),
    twoLegged(['photodiode', 'phototransistor'], 'Light sensors', 'each flat side is where its step says', (at, kind) =>
      kind === 'photodiode' ? `short leg (flat side) in ${at('K')}, long leg in ${at('A')}` : `short leg (flat side) in ${at('C')}, long leg in ${at('E')}`,
    ),
    twoLegged(['microphone'], 'Microphones', 'each pin joined to the metal case is where its step says', (at) => `pin joined to the metal case in ${at('-')}, the other in ${at('+')}`),
    placed((ic) => !family(ic), 'Chips', 'each notch faces left', (ic) => [`${faces(ic.package.type)}, pin 1 in ${pin1(ic)}`]),
    placed((ic) => family(ic) === 'controller', 'Boards', 'each USB socket is on the left', (ic) => {
      const corner = steps[stepOf('ic', ic.ref)!].targets.flatMap((t) => ic.pins.filter((p) => p.hole === t).map((p) => `${p.name} in ${name(p.hole)}`));
      return [[faces(ic.package.type), ...corner].join(', ')];
    }),
    standing(['TO-92'], 'Small parts with three legs', 'each flat side faces you'),
    standing(['TO-220', 'TO-225'], 'Power parts', 'each printed side faces you, metal at the back'),
    standing(['TO-18'], 'Metal cans', 'each tab on the rim points left'),
    placed((ic) => family(ic) === 'buzzer', 'Buzzers', 'each longer pin is on the left', (ic) => [`${faces(ic.package.type)}, in ${pin(ic, '+')}`]),
    placed((ic) => family(ic) === 'relay', 'Relays', 'each coil end is on the left', (ic) => [`coil end (pins further apart) on the left, in ${pin(ic, 'COIL1')} and ${pin(ic, 'COIL2')}`]),
    placed((ic) => family(ic) === 'dipswitch', 'DIP switches', 'each side marked ON is away from you', (ic) => [`${faces(ic.package.type)}, each switch set as you want it`]),
    placed((ic) => family(ic) === 'display', 'Displays', 'each decimal point is at the bottom right', (ic) => [`${faces(ic.package.type)}, pin 1 in ${pin1(ic)}`]),
  ].filter((k) => k.lines.length);
  const wires = wiresOf((j) => j.purpose !== 'rail-bridge' && j.purpose !== 'rail-join' && !feeds(j));

  // Room for the first line and the last one, which are always there. The power has fewer kinds than
  // there is room for, so only parts ever share a line for being of too many kinds.
  let room = MOST_CHECKS - 2;
  while (kinds.length > room) {
    const [a, b] = kinds.splice(-2);
    kinds.push({ lines: [...a.lines, ...b.lines], all: 'The other parts are the way round their steps say.' });
  }
  // One line for each kind; then each in turn gets a line for each of its parts, if they fit.
  room -= kinds.length;
  const told = new Set<Kind>();
  for (const kind of [...kinds].sort((a, b) => Number(!!a.yields) - Number(!!b.yields))) {
    if (kind.lines.length - 1 > room) continue;
    room -= kind.lines.length - 1;
    told.add(kind);
  }
  const checks: FaultCheck[] = [{ text: first }, ...kinds.flatMap((k) => (told.has(k) ? k.lines : [{ text: k.all }]))];
  if (wires.length && wires.length <= room) checks.push(...wires, { text: 'Every wire is pushed all the way in.' });
  else checks.push({ text: `Every wire is pushed all the way in, and in the right hole${placement.beside.length ? ' or socket' : ''}.` });
  return checks;
}
