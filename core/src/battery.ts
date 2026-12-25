// Batteries. A battery is drawn as a part, a long plate for its plus and a short one for its
// minus, but it doesn't go on the breadboard: its leads clip onto the rails, as a bench supply's
// do. So before a circuit is placed, checked or turned into steps, each battery becomes the
// supplies it gives: the wire at its minus is held at one voltage and the wire at its plus at
// its voltage more. Where no ground is drawn, the minus of the first battery is ground
// (docs/schematic-standard.md).

import type { Circuit, Doubt, Net, Part, Supply } from './circuit.ts';
import type { Issue } from './validate.ts';
import { dcVolts, voltagesFrom } from './wires.ts';
import type { DcSource } from './wires.ts';

export const isBattery = (p: Part): boolean => p.kind === 'battery';

// "9V", "9v", "9", "1,5 V", "9VDC", "9 V DC", "9 Volt", and "1V5" for 1.5 V: the voltage of a
// battery or a lamp.
export const batteryVolts = (value: string | undefined): number | undefined =>
  dcVolts(
    (value ?? '')
      .trim()
      .replace(',', '.')
      .replace(/(?<=\d)\s*volts?(?=\s*(?:dc)?\s*$)/i, 'V')
      .replace(/(?<=\d|v)\s*dc\s*$/i, '')
      .replace(/^([-+]?\d+)V(\d+)$/i, '$1.$2V'),
  );

export interface BatteryPower {
  // The circuit without its batteries, with a supply on every wire they hold.
  circuit: Circuit;
  // The battery leads on each supply wire ("BT1 plus"), for the steps.
  leads: Map<string, string[]>;
  // Battery leads joined only to each other, as two cells in a row are.
  joins: string[][];
  // The wire each battery leg is on here ("BT1.+"), for those on one that is still there.
  legs: Map<string, string>;
}

const netOf = (c: Circuit, pin: string): Net | undefined => c.nets.find((n) => n.pins.includes(pin));
const voltsText = (v: number) => `${v > 0 ? '+' : ''}${v} V`;

function sourcesOf(c: Circuit): DcSource[] {
  return c.parts.filter(isBattery).flatMap((p) => {
    const plus = netOf(c, `${p.ref}.+`);
    const minus = netOf(c, `${p.ref}.-`);
    const volts = batteryVolts(p.value);
    return plus && minus && volts !== undefined ? [{ ref: p.ref, plus: plus.name, minus: minus.name, volts }] : [];
  });
}

// The voltage of every wire the batteries reach, from the supplies drawn. Without a ground, the
// lowest end of the first batteries no supply reaches is ground: the minus of a lone battery, or
// of the last of two cells in a row.
function solve(c: Circuit, sources: DcSource[]) {
  // A drawn supply is a source from a ground of its own, which is not a wire.
  const zero = '\u0000';
  const drawn = c.supplies.map((s) => ({ ref: s.net, plus: s.net, minus: zero, volts: s.volts }));
  let result = voltagesFrom([zero], [...drawn, ...sources]);
  if (!c.supplies.some((s) => s.volts === 0)) {
    const first = sources.find((s) => !result.volts.has(s.minus) && !result.volts.has(s.plus));
    if (first) {
      const apart = [...voltagesFrom([first.minus], sources).volts];
      const lowest = apart.reduce((a, b) => (b[1] < a[1] ? b : a))[0];
      result = voltagesFrom([zero, lowest], [...drawn, ...sources]);
    }
  }
  result.volts.delete(zero);
  return result;
}

// What stops the batteries from being turned into supplies, in words for the student. The legs of
// a battery are checked with every other part's.
export function batteryIssues(c: Circuit): Issue[] {
  const issues: Issue[] = [];
  const batteries = c.parts.filter(isBattery);
  for (const p of batteries) {
    if (!p.value) issues.push({ code: 'MISSING_VALUE', ref: p.ref, message: `${p.ref} has no voltage. Give it one, such as 9V.` });
    else if (!((batteryVolts(p.value) ?? 0) > 0)) issues.push({ code: 'BAD_VALUE', ref: p.ref, message: `${p.ref} value "${p.value}" can't be read. Write it like 9V.` });
  }
  if (issues.length) return issues;
  const sources = sourcesOf(c).filter((s) => s.plus !== s.minus);
  if (sources.length < batteries.length) return issues;
  const { volts, clash } = solve(c, sources);
  for (const s of sources) {
    if (clash.includes(s.ref)) {
      const ends = [volts.get(s.plus), volts.get(s.minus)].map((v) => (v === undefined ? '?' : voltsText(v)));
      issues.push({ code: 'BATTERY_CLASH', ref: s.ref, message: `${s.ref} is ${s.volts} V, but its wires are at ${ends[0]} and ${ends[1]}. Check them.` });
    } else if (!volts.has(s.plus)) {
      issues.push({ code: 'LOOSE_BATTERY', ref: s.ref, message: `${s.ref} isn't joined to ground or a supply. Check its wires.` });
    }
  }
  return issues;
}

// The circuit with its batteries turned into supplies. A circuit whose batteries can't be (one has
// no voltage, a leg with no wire) comes back as it is, and the validator says why.
// `apart`: wires that go straight from a battery to a screw terminal (direct.ts), which are never made one
// with another of the same voltage.
export function batteryPower(c: Circuit, apart: ReadonlySet<string> = new Set()): BatteryPower {
  const batteries = c.parts.filter(isBattery);
  const none = { circuit: c, leads: new Map<string, string[]>(), joins: [], legs: new Map<string, string>() };
  if (!batteries.length || batteryIssues(c).length) return none;
  const sources = sourcesOf(c);
  if (sources.length < batteries.length || sources.some((s) => s.plus === s.minus)) return none;
  const { volts } = solve(c, sources);

  const legs = new Set(batteries.flatMap((p) => [`${p.ref}.+`, `${p.ref}.-`]));
  const leadName = (pin: string) => `${pin.slice(0, pin.lastIndexOf('.'))} ${pin.endsWith('+') ? 'plus' : 'minus'}`;
  const joins: string[][] = [];
  const leadsOn = new Map<string, string[]>();
  const legOn = new Map<string, string>();
  let nets: Net[] = [];
  for (const net of c.nets) {
    const mine = net.pins.filter((p) => legs.has(p));
    const rest = net.pins.filter((p) => !legs.has(p));
    if (mine.length && !rest.length && !c.supplies.some((s) => s.net === net.name)) {
      // Nothing but batteries on it: the wire between two cells, which needs no rail.
      if (mine.length > 1) joins.push(mine.map(leadName));
      continue;
    }
    if (mine.length) leadsOn.set(net.name, mine.map(leadName));
    for (const leg of mine) legOn.set(leg, net.name);
    nets.push(rest.length === net.pins.length ? net : { ...net, pins: rest });
  }

  // A supply on every wire the batteries hold, and those with the same voltage are one, as they are
  // anywhere else (the first one drawn keeps its name). A supply drawn on no wire joins nothing:
  // left in, a second one of its voltage would be dropped with it, whatever the order they are in.
  let supplies: Supply[] = c.supplies.filter((s) => nets.some((n) => n.name === s.net));
  for (const [net, v] of volts) {
    if (nets.some((n) => n.name === net) && !supplies.some((s) => s.net === net)) supplies.push({ net, volts: v });
  }
  for (const s of [...supplies]) {
    const first = apart.has(s.net) ? s : supplies.find((x) => x.volts === s.volts && !apart.has(x.net))!;
    if (first === s) continue;
    const into = nets.find((n) => n.name === first.net);
    const from = nets.find((n) => n.name === s.net);
    if (into && from) {
      nets = nets.filter((n) => n !== from).map((n) => (n === into ? { ...n, pins: [...n.pins, ...from.pins] } : n));
    }
    supplies = supplies.filter((x) => x !== s);
    for (const [leg, net] of legOn) if (net === s.net) legOn.set(leg, first.net);
    const moved = leadsOn.get(s.net);
    if (moved) {
      leadsOn.set(first.net, [...(leadsOn.get(first.net) ?? []), ...moved]);
      leadsOn.delete(s.net);
    }
  }
  supplies = supplies.filter((s) => nets.some((n) => n.name === s.net));

  // A name printed at a battery leg moves to another pin on its wire.
  const terminals = c.terminals?.flatMap((t) => {
    if (!legs.has(t.pin)) return [t];
    const other = c.nets.find((n) => n.pins.includes(t.pin))?.pins.find((p) => !legs.has(p));
    return other ? [{ ...t, pin: other }] : [];
  });
  const circuit: Circuit = { ...c, parts: c.parts.filter((p) => !isBattery(p)), nets, supplies, ...(terminals ? { terminals } : {}) };
  return { circuit, leads: leadsOn, joins, legs: legOn };
}

// On most drawings with one battery and a ground symbol, the ground symbol is the battery's minus,
// though nothing on the paper joins the two, and a reading leaves them apart. They are joined, and
// the Check screen asks: removing the join puts them apart again.
export const GROUND_NOTE = 'The battery minus and the ground symbol were read as two wires. On most schematics the ground symbol is the battery minus, so they are joined here. Remove the join if your schematic keeps them apart.';

export function groundToMinus(c: Circuit): Circuit {
  const batteries = c.parts.filter(isBattery);
  const grounds = c.supplies.filter((s) => s.volts === 0);
  if (batteries.length !== 1 || grounds.length !== 1 || c.supplies.some((s) => s.volts < 0)) return c;
  const ref = batteries[0].ref;
  const minus = netOf(c, `${ref}.-`);
  const plus = netOf(c, `${ref}.+`);
  const ground = c.nets.find((n) => n.name === grounds[0].net);
  if (!minus || !ground?.pins.length || minus === ground || plus === ground || c.supplies.some((s) => s.net === minus.name)) return c;
  const doubt: Doubt = { pins: [`${ref}.-`, ground.pins[0]], note: GROUND_NOTE, away: minus.pins };
  return {
    ...c,
    nets: c.nets.filter((n) => n !== minus).map((n) => (n === ground ? { ...n, pins: [...n.pins, ...minus.pins] } : n)),
    doubts: [...(c.doubts ?? []), doubt],
  };
}
