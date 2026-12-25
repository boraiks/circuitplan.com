// A gate, an op-amp, a transistor, an SCR or a regulator drawn with a part the catalog doesn't have (or
// with none) can be built with a verified one of the same kind. The student chooses: it is a different part, and
// the circuit may behave a little differently.

import { rangeSaid } from './catalog.ts';
import type { Catalog, CatalogEntry, Gate } from './catalog.ts';
import { inputsOf, isPower, unitsOf } from './chip-units.ts';
import type { Circuit, Net, Part, SchematicLayout } from './circuit.ts';
import { symbolOf } from './devices.ts';
import type { DeviceSymbol } from './devices.ts';
import { compareRefs } from './mounting.ts';
import { labelAgrees } from './naming.ts';
import { powerFor } from './power.ts';

export interface Missing {
  // As printed: "TL072".
  part: string;
  // One of the three: a gate or op-amp, a transistor of some kind or an SCR, or a box with the
  // legs of a regulator.
  gate?: Gate;
  symbol?: DeviceSymbol;
  regulator?: true;
  refs: string[];
  // Units drawn with nothing but the supply pins of the same chip (U1C beside U1A and U1B): they go
  // with the chip that takes the place of the others.
  power?: string[];
  choices: CatalogEntry[];
}

// More than this is no help with choosing.
const MOST_CHOICES = 4;
const THREE_LEGS = new Set<DeviceSymbol>(['npn', 'pnp', 'nmos', 'pmos', 'njf', 'pjf', 'scr', 'triac', 'put', 'ujt']);

// The drawn gates, transistors and SCRs that have no usable part, with the parts that could do their
// job: those used most first.
export function missingChips(c: Circuit, catalog: Catalog): Missing[] {
  const groups = new Map<string, Missing>();
  for (const p of c.parts) {
    if (p.kind !== 'ic' || (p.part && catalog.entry(p.part))) continue;
    const gate = c.layout?.units?.[p.ref]?.[0].gate;
    const symbol = c.layout?.symbols?.[p.ref];
    const regulator = !gate && !symbol && !!regulatorBox(pinsOf(c, p.ref));
    if (!gate && !(symbol && THREE_LEGS.has(symbol)) && !regulator) continue;
    // Each regulator by itself: its legs have the names its own box gives them.
    const key = regulator ? `|regulator|${p.ref}` : `${p.part ?? ''}|${gate ?? symbol}`;
    const group = groups.get(key) ?? { part: p.part ?? '', ...(gate ? { gate } : regulator ? { regulator } : { symbol }), refs: [], choices: [] };
    group.refs.push(p.ref);
    groups.set(key, group);
  }
  for (const p of c.parts) {
    if (p.kind !== 'ic' || (p.part && catalog.entry(p.part)) || c.layout?.units?.[p.ref]) continue;
    const pins = pinsOf(c, p.ref);
    if (!pins.length || !pins.every((name) => SUPPLY_PIN.test(name))) continue;
    const same = [...groups.values()].filter((g) => g.gate && g.part === (p.part ?? ''));
    const group = same.find((g) => g.refs.some((r) => chipOf(r) === chipOf(p.ref))) ?? (p.part ? same[0] : undefined);
    if (group) (group.power ??= []).push(p.ref);
  }
  return [...groups.values()]
    .map((g) => {
      if (g.regulator) return { ...g, choices: regulatorsFor(c, catalog, g.refs[0], g.part) };
      const some = catalog.entries().filter((e) => fits(c, g, e));
      const rank = (e: CatalogEntry) => (g.gate && g.gate !== 'opamp' ? inputsOf(e) * 2 : 0) + (e.usual ? 0 : 1);
      return { ...g, refs: g.refs.sort(compareRefs), choices: some.sort((x, y) => rank(x) - rank(y)).slice(0, MOST_CHOICES) };
    })
    .filter((g) => g.choices.length > 0);
}

// The circuit with the chosen part in place of the missing one.
export const buildWith = (c: Circuit, catalog: Catalog, m: Missing, id: string): Circuit =>
  m.gate ? standIn(c, catalog, m.refs, id, m.power).circuit : m.regulator ? asRegulator(c, catalog, m.refs[0], id) : swapChip(c, m.refs, id);

// What the legs of a box say it is, where there are three and they are a regulator's: where the
// voltage comes in, where it goes out, and its ground or, on one that can be set, the leg it is set from.
type Leg = 'in' | 'out' | 'ground' | 'adjust';
const LEG: Record<Leg, RegExp> = { in: /^(VI|VIN|UIN|IN|INPUT|I)$/, out: /^(VO|VOUT|UOUT|OUT|OUTPUT|O)$/, ground: /^(GND|GROUND|COM|COMMON|G|0V)$/, adjust: /^(ADJ|ADJUST|A)$/ };

export function regulatorBox(names: string[]): Map<string, Leg> | undefined {
  if (names.length !== 3) return undefined;
  const legs = new Map<string, Leg>();
  for (const name of names) {
    const leg = (Object.keys(LEG) as Leg[]).find((l) => LEG[l].test(name.toUpperCase().replace(/[^A-Z0-9]/g, '')));
    if (leg) legs.set(name, leg);
  }
  const drawn = new Set(legs.values());
  return drawn.size === 3 && drawn.has('in') && drawn.has('out') ? legs : undefined;
}

const legPin = (e: CatalogEntry, leg: Leg) =>
  e.pins.find((p) => (leg === 'in' ? p.type === 'supply' || p.type === 'negative-supply' : leg === 'out' ? p.type === 'output' : leg === 'ground' ? p.type === 'ground' : p.type === 'terminal'));

// More of these, as they differ in what they put out.
const MOST_REGULATORS = 6;

// The 78xx and 79xx first, the big ones before the small: they are what a kit has.
const common = (e: CatalogEntry) => (/7[89]\d\d/.test(e.id) ? 0 : /7[89]L\d\d/.test(e.id) ? 1 : 2);

// The regulators with those three legs that can stand where this one is drawn: made for the side of
// ground its input is on and for the voltage that comes in. A voltage printed at the box or on its
// output wire leaves only those that make it; with none, one for each voltage, the lowest first.
function regulatorsFor(c: Circuit, catalog: Catalog, ref: string, printed: string): CatalogEntry[] {
  const legs = regulatorBox(pinsOf(c, ref))!;
  const netAt = (leg: Leg) => c.nets.find((n) => n.pins.some((p) => p.startsWith(`${ref}.`) && legs.get(p.slice(ref.length + 1)) === leg));
  const vin = c.supplies.find((s) => s.net === netAt('in')?.name)?.volts;
  const said = [printed, netAt('out')?.name ?? ''].map((t) => /^\+?(\d+(?:\.\d+)?)\s*V\b/i.exec(t.trim())?.[1]).find(Boolean);
  const third: Leg = [...legs.values()].includes('adjust') ? 'adjust' : 'ground';
  const some = catalog.entries().filter((e) => {
    if (e.family !== 'regulator' || e.pins.length !== 3 || !legPin(e, 'in') || !legPin(e, 'out') || !legPin(e, third)) return false;
    if ((legPin(e, 'in')!.type === 'negative-supply') !== (vin !== undefined && vin < 0)) return false;
    if (vin === undefined || vin === 0) return true;
    const range = e.limits?.supplyVolts;
    return (e.outputVolts === undefined || Math.abs(e.outputVolts) < Math.abs(vin)) && (!range || (Math.abs(vin) >= (range.min ?? 0) && Math.abs(vin) <= range.max));
  }).sort((x, y) => common(x) - common(y));
  const made = said ? some.filter((e) => Math.abs(e.outputVolts ?? 0) === Number(said)) : [];
  if (made.length) return made.slice(0, MOST_CHOICES);
  const each = some.filter((e, i) => some.findIndex((x) => x.outputVolts === e.outputVolts) === i);
  return each.sort((x, y) => Math.abs(x.outputVolts ?? 0) - Math.abs(y.outputVolts ?? 0)).slice(0, MOST_REGULATORS);
}

// The drawn box as the chosen regulator: every leg under the name that part gives it.
function asRegulator(c: Circuit, catalog: Catalog, ref: string, id: string): Circuit {
  const entry = catalog.entry(id)!;
  const legs = regulatorBox(pinsOf(c, ref))!;
  const move = (pin: string) => {
    const leg = pin.startsWith(`${ref}.`) ? legs.get(pin.slice(ref.length + 1)) : undefined;
    return leg ? `${ref}.${legPin(entry, leg)!.name}` : pin;
  };
  return {
    ...c,
    parts: c.parts.map((p) => (p.ref === ref ? { ...p, part: id } : p)),
    nets: c.nets.map((n) => ({ ...n, pins: n.pins.map(move) })),
    ...(c.terminals ? { terminals: c.terminals.map((t) => ({ ...t, pin: move(t.pin) })) } : {}),
    ...(c.doubts ? { doubts: c.doubts.map((d) => ({ ...d, pins: [move(d.pins[0]), move(d.pins[1])] as [string, string], ...(d.away ? { away: d.away.map(move) } : {}) })) } : {}),
  };
}

// The names a drawn unit gives the supply pins of its chip.
const SUPPLY_PIN = /^(V[+-]|VCC|VDD|VSS|VEE|GND)$/i;
// U1 for U1A, U1B and U1C.
const chipOf = (ref: string) => ref.replace(/(?<=\d)[A-Z]$/i, '');

const pinsOf = (c: Circuit, ref: string) =>
  [...new Set([...c.nets.flatMap((n) => n.pins), ...(c.terminals ?? []).map((t) => t.pin)])].filter((p) => p.startsWith(`${ref}.`)).map((p) => p.slice(ref.length + 1));

// Same kind, as many inputs, and made for the voltage the schematic gives it.
function fits(c: Circuit, g: Missing, e: CatalogEntry): boolean {
  if (!g.gate) return symbolOf(e) === g.symbol;
  // An open output needs a resistor the schematic doesn't show.
  if (e.gate !== g.gate || e.openOutput) return false;
  if (g.gate !== 'opamp' && g.refs.some((r) => pinsOf(c, r).filter((p) => p.startsWith('IN')).length > inputsOf(e))) return false;
  // A stand-in should go into the board as it is.
  return e.package.type === 'DIP' && madeFor(c, e);
}

function madeFor(c: Circuit, e: CatalogEntry): boolean {
  const range = e.limits?.supplyVolts;
  const volts = c.supplies.map((s) => s.volts);
  const span = Math.max(0, ...volts) - Math.min(0, ...volts);
  return !!range && (span === 0 || (span >= (range.min ?? 0) && span <= range.max));
}

export interface NeedsAdapter {
  chip: CatalogEntry;
  refs: string[];
  choices: CatalogEntry[];
}

// Chips that only fit a breadboard on an adapter board, with the chips that have the same pins
// and fit as they are.
export function needsAdapter(c: Circuit, catalog: Catalog): NeedsAdapter[] {
  const groups = new Map<string, NeedsAdapter>();
  for (const p of c.parts) {
    const chip = p.part ? catalog.entry(p.part) : undefined;
    if (chip?.package.type !== 'SOIC') continue;
    const group = groups.get(chip.id) ?? { chip, refs: [], choices: catalog.entries().filter((e) => e.package.type === 'DIP' && samePins(chip, e) && madeFor(c, e)).sort((x, y) => Number(!x.usual) - Number(!y.usual)) };
    group.refs.push(p.ref);
    groups.set(chip.id, group);
  }
  return [...groups.values()];
}

const samePins = (a: CatalogEntry, b: CatalogEntry): boolean =>
  a.pins.length === b.pins.length && a.pins.every((p) => b.pins.some((q) => q.number === p.number && q.name === p.name && q.type === p.type && q.unit === p.unit));

// Only for a part with the same pins: every wire stays where it is.
export const swapChip = (c: Circuit, refs: string[], id: string): Circuit => ({
  ...c,
  parts: c.parts.map((p) => (refs.includes(p.ref) ? { ...p, part: id } : p)),
});

export function standIn(c: Circuit, catalog: Catalog, refs: string[], id: string, power: string[] = []): { circuit: Circuit; note: string } {
  const entry = catalog.entry(id)!;
  const units = [...unitsOf(entry)].sort(([a], [b]) => a - b);
  const replaced = [...refs, ...power];
  const others = new Set(c.parts.map((p) => p.ref).filter((r) => !replaced.includes(r)));
  const used = new Set<string>();
  const chips: { ref: string; members: string[] }[] = [];
  const order = [...refs].sort((a, b) => place(c, a).y - place(c, b).y || place(c, a).x - place(c, b).x);
  for (let i = 0; i < order.length; i += units.length) {
    let n = 1;
    while (others.has(`U${n}`) || used.has(`U${n}`)) n++;
    used.add(`U${n}`);
    chips.push({ ref: `U${n}`, members: order.slice(i, i + units.length) });
  }

  // Every pin of the drawn symbols on its pin of the new chip.
  const to = new Map<string, string>();
  for (const chip of chips) {
    chip.members.forEach((ref, i) => {
      const pins = units[i][1];
      const inputs = pins.filter((p) => p.type === 'input');
      for (const name of pinsOf(c, ref)) {
        const sign = /^IN([+-])$/.exec(name)?.[1];
        const pin =
          name === 'OUT'
            ? pins.find((p) => p.type === 'output')
            : sign
              ? inputs.find((p) => p.name.endsWith(sign))
              : name.startsWith('IN')
                ? inputs[Number(name.slice(2)) - 1]
                : entry.pins.find((p) => isPower(p) && labelAgrees(name, p));
        if (pin) to.set(`${ref}.${name}`, `${chip.ref}.${pin.name}`);
      }
    });
  }
  // A unit with only the supply pins: onto those of the chip its letters belong to.
  for (const ref of power) {
    const chip = chips.find((x) => x.members.some((m) => chipOf(m) === chipOf(ref))) ?? chips[0];
    for (const name of pinsOf(c, ref)) {
      const pin = entry.pins.find((p) => isPower(p) && labelAgrees(name, p));
      if (pin) to.set(`${ref}.${name}`, `${chip.ref}.${pin.name}`);
    }
  }
  const gone = (pin: string) => replaced.includes(pin.slice(0, pin.indexOf('.')));
  const move = (pin: string) => (gone(pin) ? to.get(pin) : pin);

  const nets: Net[] = c.nets.map((n) => ({ name: n.name, pins: [...new Set(n.pins.flatMap((p) => move(p) ?? []))] }));
  const supplies = [...c.supplies];
  const parts: Part[] = [...c.parts.filter((p) => !replaced.includes(p.ref)), ...chips.map((chip): Part => ({ ref: chip.ref, kind: 'ic', part: entry.id }))];
  let how = '';
  for (const chip of chips) {
    const plan = powerFor(entry, (p) => nets.some((n) => n.pins.includes(`${chip.ref}.${p.name}`)), supplies, 'GND');
    if (plan.added) supplies.push(plan.added);
    for (const { pin, net } of plan.joins) {
      const at = nets.find((n) => n.name === net);
      if (at) at.pins.push(`${chip.ref}.${pin.name}`);
      else nets.push({ name: net, pins: [`${chip.ref}.${pin.name}`] });
      if (net === 'GND' && !supplies.some((s) => s.net === 'GND')) supplies.push({ net: 'GND', volts: 0 });
    }
    how ||= plan.how;
  }

  const layout: SchematicLayout = { ...c.layout, parts: { ...c.layout?.parts }, units: { ...c.layout?.units }, seen: { ...c.layout?.seen } };
  for (const ref of replaced) {
    delete layout.parts[ref];
    delete layout.units![ref];
    delete layout.seen![ref];
  }
  for (const chip of chips) {
    const at = chip.members.map((r) => place(c, r));
    layout.parts[chip.ref] = { x: mean(at.map((p) => p.x)), y: mean(at.map((p) => p.y)) };
    layout.units![chip.ref] = chip.members.map((r, i) => ({ ...c.layout!.units![r][0], unit: units[i][0] }));
    const spots = chip.members.flatMap((r) => c.layout?.seen?.[r]?.[0] ?? []);
    if (spots.length === chip.members.length) layout.seen![chip.ref] = spots;
  }
  const doubts = c.doubts?.flatMap((d) => {
    const ends = d.pins.map(move);
    return ends[0] && ends[1] ? [{ ...d, pins: [ends[0], ends[1]] as [string, string], ...(d.away ? { away: d.away.flatMap((p) => move(p) ?? []) } : {}) }] : [];
  });
  const terminals = c.terminals?.flatMap((t) => {
    const pin = move(t.pin);
    return pin ? [{ ...t, pin }] : [];
  });
  const circuit: Circuit = {
    ...c,
    parts,
    nets: nets.filter((n) => n.pins.length > 1 || supplies.some((s) => s.net === n.name)),
    supplies,
    layout,
    ...(terminals ? { terminals } : {}),
    ...(doubts ? { doubts } : {}),
  };
  return { circuit, note: how };
}

const place = (c: Circuit, ref: string) => c.layout?.units?.[ref]?.[0] ?? { x: 0, y: 0 };
const mean = (ns: number[]) => Math.round(ns.reduce((t, n) => t + n, 0) / ns.length / 10) * 10;

// What the choice means, in one line each.
export const describeChoice = (e: CatalogEntry): string => {
  const range = e.limits?.supplyVolts;
  return `${e.description}${range ? `, ${rangeSaid(range)}` : ''}`;
};
