// What a chip runs from, where the schematic doesn't say: an op-amp drawn the textbook way, with no
// supply pins, or with only the names V+ and V- at them. Which pins are its power pins, and whether
// one of them goes to minus, the catalog says; the voltage only the student knows, so it is asked. A
// chip the catalog says too little about is not asked about: the checks name its pins instead.

import { isBattery } from './battery.ts';
import { isController, withBoardPower } from './boards.ts';
import type { Catalog, CatalogEntry, CatalogPin } from './catalog.ts';
import { isPower } from './chip-units.ts';
import type { Circuit, PartKind } from './circuit.ts';
import { supplyNamed } from './draw.ts';
import { connectPins, connectSupply, nameWire } from './edit.ts';
import { motorsOn } from './motors.ts';
import { compareRefs } from './mounting.ts';
import { supplyIssues } from './validate.ts';

// Its supply pin on `plus`, and its minus pin on `minus`, where 0 is ground.
export interface PowerChoice {
  plus: number;
  minus: number;
}

export interface PowerAsk {
  // The chips one answer powers, by their numbers.
  refs: string[];
  // Their pins that nothing feeds, and which end of the supply each goes to.
  pins: { pin: string; to: 'plus' | 'minus' | 'ground' }[];
  // What is asked: the supply voltage, that and what the minus pin goes to (an op-amp), or only the
  // minus pin, the supply pin having its wire.
  way: 'plus' | 'pair' | 'minus';
  // The voltages there are already, then the usual ones, that every one of the chips takes.
  choices: PowerChoice[];
}

const MOST_CHOICES = 3;
// What a bench supply or a battery gives, the usual ones first; and with a minus one, for op-amps.
const SINGLE = [9, 5, 12, 15, 18, 24, 3.3];
const SPLIT = [12, 15, 9, 5];

const RESISTIVE = new Set<PartKind>(['resistor', 'photoresistor', 'thermistor']);
const netOf = (c: Circuit, pin: string) => c.nets.find((n) => n.pins.includes(pin));
const isAmp = (e: CatalogEntry) => e.gate === 'opamp' || e.gate === 'comparator' || e.gate === 'amplifier';

interface Chip {
  ref: string;
  entry: CatalogEntry;
  way: PowerAsk['way'];
  pins: PowerAsk['pins'];
  // The voltages its supply pin and its lowest pin are on already.
  top?: number;
  low?: number;
  // A motor driver: what its motors take.
  motors: { min?: number; max: number }[];
}

// Whether anything could feed the pin: a wire at a known voltage, or one that goes on to something
// other than what only takes from it: capacitors, the inputs and power pins of chips and, where the
// circuit has no voltage anywhere yet, resistors, the anodes of diodes and collectors. A resistor
// that ends at a name may bring the voltage in from there.
function fed(c: Circuit, catalog: Catalog, pin: string): boolean {
  const net = netOf(c, pin);
  if (!net) return false;
  if (c.supplies.some((s) => s.net === net.name)) return true;
  const dead = !c.supplies.some((s) => s.volts !== 0);
  return net.pins.some((id) => {
    const part = c.parts.find((p) => p.ref === id.slice(0, id.indexOf('.')));
    if (part?.kind === 'capacitor' || part?.kind === 'capacitor-polarized') return false;
    const entry = part?.part ? catalog.entry(part.part) : undefined;
    if (dead && part && (RESISTIVE.has(part.kind) || entry?.family === 'potentiometer')) return c.terminals?.some((t) => t.pin.startsWith(`${part.ref}.`) && !netOf(c, t.pin)) ?? false;
    if (dead && ((part?.kind === 'led' || part?.kind === 'diode') && id.endsWith('.A'))) return false;
    if (dead && ((entry?.family === 'transistor' && entry.polarity === 'npn' && id.endsWith('.C')) || (entry?.family === 'mosfet' && entry.polarity === 'n' && id.endsWith('.D')))) return false;
    const at = entry?.family === 'controller' ? undefined : entry?.pins.find((p) => `${part!.ref}.${p.name}` === id);
    return !at || !(isPower(at) || (at.type === 'input' && !entry!.family));
  });
}

// The chips nothing feeds, that the catalog says enough about: one supply pin, or an op-amp's. A
// regulator is fed at its input.
function unfed(c: Circuit, catalog: Catalog, not: { wires?: string[]; refs?: string[] }): Chip[] {
  return [...c.parts].sort((a, b) => compareRefs(a.ref, b.ref)).flatMap((p): Chip[] => {
    const entry = p.part ? catalog.entry(p.part, p.labels) : undefined;
    if (!entry || not.refs?.includes(p.ref) || (entry.family && entry.family !== 'sensor' && entry.family !== 'module' && entry.family !== 'regulator')) return [];
    const of = (type: CatalogPin['type']) => entry.pins.filter((x) => x.type === type).map((x) => `${p.ref}.${x.name}`);
    const [supply, ground, negative] = [of('supply'), of('ground'), of('negative-supply')];
    if (!supply.length || (supply.length > 1 && !isAmp(entry))) return [];
    const wireOf = (pin: string) => netOf(c, pin)?.name;
    const loose = (pins: string[]) => pins.filter((pin) => !fed(c, catalog, pin) && !not.wires?.includes(wireOf(pin) ?? ''));
    const tops = loose(supply);
    // A minus pin beside a ground pin, as on an analog switch, is left to the checks.
    const lows = ground.length ? [] : loose(negative);
    if (!tops.length && (!lows.length || supply.some((pin) => !fed(c, catalog, pin)))) return [];
    const voltsAt = (pins: string[]) => pins.flatMap((pin) => c.supplies.find((s) => s.net === wireOf(pin))?.volts ?? [])[0];
    return [
      {
        ref: p.ref,
        entry,
        motors: motorsOn(c, catalog, p.ref, entry),
        way: !tops.length ? 'minus' : lows.length ? 'pair' : 'plus',
        pins: [...tops.map((pin) => ({ pin, to: 'plus' as const })), ...lows.map((pin) => ({ pin, to: 'minus' as const })), ...(tops.length ? loose(ground) : []).map((pin) => ({ pin, to: 'ground' as const }))],
        top: voltsAt(supply),
        low: lows.length ? undefined : (voltsAt(ground.length ? ground : negative) ?? 0),
      },
    ];
  });
}

// Whether the chip takes it, from its supply pin to its ground or minus pin.
// A module never more than any of its guides allows, or its motors take.
function takes({ entry, top, low, motors }: Chip, x: PowerChoice): boolean {
  const { supplyVolts, absoluteMaxSupplyVolts, mostGuides } = entry.limits ?? {};
  const span = (top ?? x.plus) - (low ?? x.minus);
  const ranges: ({ min?: number; max: number } | undefined)[] = [supplyVolts, mostGuides, ...motors];
  return span <= (absoluteMaxSupplyVolts ?? Infinity) && ranges.every((range) => !range || (span >= (range.min ?? 0) && span <= range.max));
}

// Whether the schematic shows it runs on plus and minus: by the name at its minus pin, or by an
// input that is straight on ground, as far as an op-amp on one supply can go.
const usesMinus = (c: Circuit, { ref, entry, pins }: Chip): boolean =>
  pins.some(({ pin, to }) => to === 'minus' && c.terminals?.some((t) => (netOf(c, pin)?.pins ?? [pin]).includes(t.pin) && supplyNamed(t.name) === 'minus')) ||
  (entry.gate === 'opamp' && entry.pins.some((p) => p.type === 'input' && c.supplies.some((s) => s.volts === 0 && s.net === netOf(c, `${ref}.${p.name}`)?.name)));

function askOf(drawn: Circuit, c: Circuit, catalog: Catalog, chips: Chip[]): PowerAsk {
  const way = chips.some((x) => x.way === 'pair') ? 'pair' : chips[0].way;
  const ask: PowerAsk = { refs: chips.map((x) => x.ref), pins: chips.flatMap((x) => x.pins), way, choices: [] };
  const have = (sign: number) => c.supplies.filter((s) => Math.sign(s.volts) === sign && Number.isFinite(s.volts)).map((s) => s.volts).sort((a, b) => b - a);
  const [plus, minus] = [have(1), have(-1)];
  const crowded = (x: Circuit) => supplyIssues(x, catalog).some((i) => i.code === 'TOO_MANY_SUPPLIES');
  const full = crowded(drawn);
  const fit = (list: PowerChoice[]) => list.filter((x) => chips.every((y) => takes(y, x)) && (full || !crowded(givePower(drawn, catalog, ask, x))));
  // Usual voltages only for a chip whose limits are known, or a kind that works on any of them.
  const usual = chips.every((x) => x.entry.limits?.supplyVolts || x.entry.limits?.absoluteMaxSupplyVolts !== undefined || isAmp(x.entry) || x.entry.family === 'regulator');
  const ofUsual = (volts: number[]) => (usual ? volts : []);
  const tops = way === 'minus' ? chips.flatMap((x) => x.top ?? []).slice(0, 1) : plus;
  const one = fit(tops.map((v) => ({ plus: v, minus: 0 })));
  // A regulator needs a few volts more than it gives.
  const enough = chips.some((x) => x.entry.family === 'regulator') ? 9 : 0;
  const single = one.length || way === 'minus' ? one : fit(ofUsual(SINGLE).filter((v) => v >= enough).map((v) => ({ plus: v, minus: 0 }))).slice(0, way === 'plus' ? MOST_CHOICES : 1);
  if (way === 'plus') return { ...ask, choices: single.slice(0, MOST_CHOICES) };
  const both = fit(tops.flatMap((p) => minus.map((m) => ({ plus: p, minus: m }))));
  const split = both.length ? both : fit((tops.length ? tops : ofUsual(SPLIT)).map((v) => ({ plus: v, minus: -v }))).slice(0, 1);
  // Nor is more than 15 V what a student has at hand.
  const high = !one.length && (single[0]?.plus ?? 0) > 15;
  const first = high || minus.length > 0 || chips.some((x) => usesMinus(c, x)) ? [...split, ...single] : [...single, ...split];
  return { ...ask, choices: first.slice(0, MOST_CHOICES) };
}

// The one question about it, for as many of the chips as one answer can power: the rest are asked
// about after it. Nothing where every chip has its power, or the catalog can't say which pins are.
// `not`: wires whose voltage is asked for by their name (compare.ts), and chips already asked about.
export function askPower(drawn: Circuit, catalog: Catalog, not: { wires?: string[]; refs?: string[] } = {}): PowerAsk | undefined {
  const c = withBoardPower(drawn, catalog);
  // A battery without its voltage yet: that comes first, as the chip most likely runs from it.
  if (c.parts.some(isBattery)) return undefined;
  const [first, ...rest] = unfed(c, catalog, not);
  if (!first) return undefined;
  let group = [first];
  let ask = askOf(drawn, c, catalog, group);
  for (const chip of rest) {
    if ((chip.way === 'minus') !== (first.way === 'minus')) continue;
    const more = askOf(drawn, c, catalog, [...group, chip]);
    if (more.choices.length || !ask.choices.length) [group, ask] = [[...group, chip], more];
  }
  return ask;
}

// The pins asked about on the voltages the student gave. A name at such a wire, V+, said it was a
// supply; now it is one, so the name goes.
export const givePower = (c: Circuit, catalog: Catalog, { pins }: Pick<PowerAsk, 'pins'>, { plus, minus }: PowerChoice): Circuit =>
  pins.reduce((x, { pin, to }) => toVolts(x, catalog, pin, to === 'plus' ? plus : to === 'minus' ? minus : 0), c);

// A pin and its wire joined to a voltage: to the wire that has it, a battery's or a board's among
// them, or to a supply of its own.
// A motor, a servo or its driver gets one of its own rather than a board's pin (motors.ts), and any other module
// the pin of the one board there is that gives just that.
function toVolts(drawn: Circuit, catalog: Catalog, pin: string, volts: number): Circuit {
  const c = nameWire(drawn, pin);
  const part = c.parts.find((p) => pin.startsWith(`${p.ref}.`));
  const module = part?.part ? catalog.entry(part.part)?.module : undefined;
  if (module?.fromBoard !== undefined && volts > 0) return connectSupply(c, pin, volts);
  if (module && volts > 0 && !withBoardPower(c, catalog).supplies.some((s) => s.volts === volts)) {
    const gives = c.parts.flatMap((p) => {
      const board = p.part ? catalog.entry(p.part) : undefined;
      const from = isController(board) ? board!.pins.find((x) => x.volts === volts && !x.joined) : undefined;
      return from && !netOf(c, `${p.ref}.${from.name}`) ? [`${p.ref}.${from.name}`] : [];
    });
    if (gives.length === 1) return connectPins(c, gives[0], pin);
  }
  const at = c.supplies.some((s) => s.volts === volts) ? undefined : withBoardPower(c, catalog).supplies.find((s) => s.volts === volts);
  const there = at && c.nets.find((n) => n.name === at.net)?.pins.find((p) => p !== pin);
  return there ? connectPins(c, there, pin) : connectSupply(c, pin, volts);
}
