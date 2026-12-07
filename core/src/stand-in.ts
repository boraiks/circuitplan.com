// A gate, an op-amp, a transistor or an SCR drawn with a part the catalog doesn't have (or with none) can
// be built with a verified one of the same kind. The student chooses: it is a different part, and
// the circuit may behave a little differently.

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
  // One of the two: a gate or op-amp, or a transistor of some kind or an SCR.
  gate?: Gate;
  symbol?: DeviceSymbol;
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
    if (!gate && !(symbol && THREE_LEGS.has(symbol))) continue;
    const key = `${p.part ?? ''}|${gate ?? symbol}`;
    const group = groups.get(key) ?? { part: p.part ?? '', ...(gate ? { gate } : { symbol }), refs: [], choices: [] };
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
      const some = catalog.entries().filter((e) => fits(c, g, e));
      const rank = (e: CatalogEntry) => (g.gate && g.gate !== 'opamp' ? inputsOf(e) * 2 : 0) + (e.usual ? 0 : 1);
      return { ...g, refs: g.refs.sort(compareRefs), choices: some.sort((x, y) => rank(x) - rank(y)).slice(0, MOST_CHOICES) };
    })
    .filter((g) => g.choices.length > 0);
}

// The circuit with the chosen part in place of the missing one.
export const buildWith = (c: Circuit, catalog: Catalog, m: Missing, id: string): Circuit => (m.gate ? standIn(c, catalog, m.refs, id, m.power).circuit : swapChip(c, m.refs, id));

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
  return !!range && (span === 0 || (span >= range.min && span <= range.max));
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
  return `${e.description}${range ? `, ${range.min} to ${range.max} V` : ''}`;
};
