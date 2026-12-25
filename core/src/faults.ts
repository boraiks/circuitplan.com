// What to look at when the finished circuit doesn't do what it should: one short line for each
// part and wire of this circuit, with its holes, the most likely fault first. It is read with a
// board that doesn't work in hand, so it stays short: a kind of part with too many of them for the
// list gets one line for all.

import { halfOf } from './board.ts';
import type { Hole } from './board.ts';
import type { Names } from './called.ts';
import { markedPin, pinLabelled } from './catalog.ts';
import type { Catalog } from './catalog.ts';
import { listed } from './naming.ts';
import type { PackageType } from './packages.ts';
import type { Placement } from './place.ts';
import type { BuildStep } from './steps.ts';

export interface FaultCheck {
  text: string;
  // The step (its index) that puts this in, so that the board can show it, and the steps of what is
  // shown with it. A line about several things has none.
  step?: number;
  also?: number[];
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
  // The lines are written with refs, which are named after (steps.ts), and are short enough with those names.
  names: Names;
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
  // The modules: for each of their power wires, what is printed at its pin and where it goes.
  modules: { ref: string; power: { mark: string; to: string; wire: string }[] }[];
  // With screw terminals or parts that have wires of their own: whether a screw terminal is in use, the
  // battery holders, where each jumper is, and the parts whose two wires are alike.
  ends?: { screws: boolean; holders: { ref: string; called: string }[]; jumpers: { ref: string; text: string }[]; alike: string[] };
}

// Where a module prints a sign at a pin, "+ goes to +" would say nothing: pins and rails are named so. And so is
// a pin with no label, or with a symbol.
export function signs(power: readonly { mark: string; to: string }[]): { pin: (mark: string) => string; rail: (to: string) => string } {
  const signed = power.some((p) => p.mark === '+' || p.mark === '-');
  return { pin: (mark) => (pinLabelled(mark) !== `pin ${mark}` ? markedPin(mark) : signed ? `pin ${mark}` : mark), rail: (to) => (signed && (to === '+' || to === '-') ? `rail ${to}` : to) };
}

export function faultChecks({ placement, catalog, names, steps, name, faces, first, supply, boards, modules, ends }: FaultInput): FaultCheck[] {
  // The first of these that is short enough, or the last: a name can be of any length.
  const fit = (...said: string[]): string => names.fit(LONGEST_CHECK, ...said);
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
    const at = j.from;
    const board = at.kind === 'socket' ? placement.beside.find((b) => b.ref === at.ref) : undefined;
    const end = at.kind === 'socket' ? board?.package.spots?.pins[board.pins.find((p) => p.name === at.pin)?.number ?? 0]?.end : undefined;
    const start = at.kind !== 'socket' ? from : end === 'screw' ? `${at.ref} terminal ${at.mark}` : end ? from : `${at.ref} ${pinLabelled(at.mark)}`;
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
  const refsOf = (refs: string[], many: string, all: string) => fit(`${names.ranges(refs)}: ${all}.`, `${many}: ${all}.`);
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
    // A module with its power the wrong way round or in the wrong rail is dead, or soon is.
    {
      lines: [...modules.flatMap(({ ref, power }) => {
        const steps = power.map((p) => stepOf('jumper', p.wire)!);
        if (!steps.length) return [];
        const { pin, rail } = signs(power);
        return [{ text: fit(`${ref}: ${power.map((p) => `${pin(p.mark)}${pin(p.mark) === p.mark ? ' wire' : ''} on ${rail(p.to)}`).join(', ')}.`, 'Modules: each power wire is where its step says.'), step: steps[0], ...(steps.length > 1 ? { also: steps.slice(1) } : {}) }];
      }), ...(ends?.jumpers ?? []).map((j) => ({ text: fit(`${j.ref}: ${j.text}.`, 'Modules: each jumper is where its step says.'), step: stepOf('ic', j.ref) }))],
      all: `Modules: each power wire${ends?.jumpers.length ? ' and jumper' : ''} is where its step says.`,
    },
    {
      lines: (ends?.holders ?? []).map(({ called }) => ({ text: fit(`${called}: its batteries are in, each the right way round.`, 'Batteries: each is in, the right way round.'), step: powerOn })),
      all: 'Batteries: each is in, the right way round.',
    },
    {
      lines: [
        ...(ends?.screws ? [{ text: 'Screw terminals: each wire is held tight. Pull it gently.' }] : []),
        ...(placement.direct ?? []).filter((d) => d.plug).map((d) => {
          const [{ from, to }, , ground] = d.joins;
          const onPins = ground?.to.row !== undefined;
          return { text: fit(onPins ? `${from.ref}: its plug is on number ${to.mark} of ${to.ref}, its ${ground.from.mark} wire at GND.` : `${from.ref}: its plug is all the way in the socket on ${to.ref}.`, 'Plugs: each is all the way in its socket.'), step: stepOf('jumper', d.id) };
        }),
        // Nothing is wrong with one that turns the other way.
        ...(ends?.alike.length ? [{ text: fit(ends.alike.length > 1 ? `${names.ranges(ends.alike)}: one turns the wrong way? Swap its two wires.` : `${ends.alike[0]}: turns the wrong way? Swap its two wires.`, 'A motor turns the wrong way? Swap its two wires.'), ...(ends.alike.length === 1 ? { step: stepOf('ic', ends.alike[0]) } : {}) }] : []),
      ],
      all: 'Screw terminals and plugs hold tight. A motor turns backwards? Swap its wires.',
    },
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
  // A module's power wires have their line already.
  const inModules = new Set(modules.flatMap((m) => m.power.map((p) => p.wire)));
  const wires = wiresOf((j) => j.purpose !== 'rail-bridge' && j.purpose !== 'rail-join' && !feeds(j) && !inModules.has(j.id));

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
