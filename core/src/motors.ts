// What motors, servos and their drivers ask of a circuit, as far as every guide of the part agrees: a
// supply of their own where a microcontroller board's 5 V pin is too weak, a voltage the motor takes, and a
// driver that gives what it can draw. Each is one finding, for all the parts it is about.

import { boardFed, entryOf, isController } from './boards.ts';
import type { JumperPlaces } from './boards.ts';
import { BY_REF } from './called.ts';
import type { Names } from './called.ts';
import { labelOn, rangeSaid } from './catalog.ts';
import type { Catalog, CatalogEntry } from './catalog.ts';
import type { CheckResult } from './checks.ts';
import type { Circuit } from './circuit.ts';
import { servoPlug } from './direct.ts';
import { compareRefs } from './mounting.ts';
import { few } from './naming.ts';

const volts = (v: number): string => String(Math.round(v * 10) / 10);
const amps = (milliamps: number): string => String(Math.round(milliamps / 100) / 10);

// What the motors on a driver take, as the driver's own supply: a motor gets a little less than that. For the
// question what the driver runs from (ask-power.ts).
export function motorsOn(c: Circuit, catalog: Catalog, ref: string, driver: CatalogEntry): { min?: number; max: number }[] {
  if (!driver.module) return [];
  return c.parts.flatMap((p) => {
    const entry = p.ref !== ref && p.kind === 'ic' && p.part ? catalog.entry(p.part, p.labels) : undefined;
    const range = entry?.limits?.supplyVolts;
    if (!range || (entry!.module?.wires !== 'alike' && entry!.pins[0].end !== 'plug')) return [];
    const on = entry!.pins.every((x) => c.nets.find((n) => n.pins.includes(`${p.ref}.${x.name}`))?.pins.some((q) => driver.pins.some((y) => (y.type === 'output' || y.end === 'socket') && q === `${ref}.${y.name}`)));
    const drop = driver.module!.drop ?? 0;
    return on ? [{ ...(range.min === undefined ? {} : { min: range.min + drop }), max: range.max + drop }] : [];
  });
}

// `c`: with what its boards, modules and batteries give as supplies. `voltsOf`: of the wire a pin is on.
// `plugged`: the servos on a servo driver, which run from what that does.
export function motorChecks(c: Circuit, catalog: Catalog, places: JumperPlaces, voltsOf: (pin: string) => number | undefined, plugged: ReadonlySet<string> = new Set(), names: Names = BY_REF): CheckResult[] {
  const out: CheckResult[] = [];
  const parts = [...c.parts].sort((a, b) => compareRefs(a.ref, b.ref)).flatMap((p) => {
    const entry = p.kind === 'ic' ? entryOf(p, catalog, places) : undefined;
    return entry ? [{ ref: p.ref, entry }] : [];
  });
  const modules = parts.filter((p) => p.entry.module);
  const netOf = (pin: string) => c.nets.find((n) => n.pins.includes(pin));
  const say = (code: CheckResult['code'], severity: CheckResult['severity'], refs: string[], ...messages: string[]) =>
    void out.push({ severity, code, message: names.fit(90, ...messages), refs });

  // Fed by a board's own supply pin, or by the 5 V a motor driver gives out. Where no guide lets it, it needs a
  // supply of its own; where some do and some don't, that is all that is said. None speaks of a pin below 5 V.
  // A servo driver's servos run from the supply of its columns, and a motor has none but its two wires.
  const fed = boardFed(c, catalog, places);
  const onBoard = new Map<string, { board: string; pin: string; v: number; entry: CatalogEntry; refs: string[] }>();
  for (const { ref, entry } of modules) {
    if (entry.module!.fromBoard === undefined || plugged.has(ref)) continue;
    const pins = entry.module!.wires === 'alike' ? entry.pins : entry.pins.filter((p) => p.name === (entry.module!.columns?.supply ?? entry.pins.find((x) => x.type === 'supply')?.name));
    const net = pins.map((p) => netOf(`${ref}.${p.name}`)).find((n) => n && fed.has(n.name) && (voltsOf(n.pins[0]) ?? 0) > 0);
    if (!net) continue;
    const board = fed.get(net.name)!;
    const v = voltsOf(net.pins[0])!;
    const host = parts.find((p) => p.ref === board)!.entry;
    const from = host.pins.find((p) => p.volts === v && net.pins.includes(`${board}.${p.name}`));
    const pin = isController(host) || !from ? `the ${volts(v)} V pin` : `the ${labelOn(host, from.name, c.parts.find((p) => p.ref === board)!.labels)} terminal`;
    const key = `${entry.id} ${net.name}`;
    const on = onBoard.get(key) ?? { board, pin, v, entry, refs: [] };
    on.refs.push(ref);
    onBoard.set(key, on);
  }
  for (const { board, pin, v, entry, refs } of onBoard.values()) {
    const many = refs.length > 1;
    const own = many ? 'their' : 'its';
    const { fromBoard } = entry.module!;
    if (fromBoard === 'short') {
      say('OWN_SUPPLY', 'warning', [...refs, board], `${many ? 'Long strips need their' : 'A long strip needs its'} own 5 V supply, not ${pin} of ${board}.`);
      continue;
    }
    const some = v >= 5 && refs.length <= fromBoard!;
    // One small servo on a board's 5 V: what it looks like when that is too weak, and what to do then.
    if (some && servoPlug(entry) && isController(parts.find((p) => p.ref === board)!.entry)) {
      say('OWN_SUPPLY', 'warning', [...refs, board], `If ${board} resets when ${refs[0]} moves, use a battery.`);
      continue;
    }
    say('OWN_SUPPLY', 'warning', [...refs, board], some ? `Some guides want a supply of ${own} own for ${few(refs)}, not ${pin} of ${board}.` : `${few(refs)} ${many ? 'need' : 'needs'} a supply of ${own} own, not ${pin} of ${board}.`);
  }

  // Motors with two wires that are alike. One with a plug is told below.
  const motors = modules.filter((m) => m.entry.module!.wires === 'alike');
  const ends = new Map(motors.map(({ ref, entry }) => [ref, entry.pins.map((p) => ({ pin: `${ref}.${p.name}`, net: netOf(`${ref}.${p.name}`) }))]));
  // Straight on a pin that a program sets.
  for (const { ref } of motors) {
    const on = ends.get(ref)!.flatMap((e) => e.net?.pins ?? []).find((q) => {
      const other = parts.find((p) => q.startsWith(`${p.ref}.`));
      return isController(other?.entry) && ['input-output', 'output', 'input'].includes(other!.entry.pins.find((p) => q === `${other!.ref}.${p.name}`)?.type ?? '');
    });
    if (on) say('MOTOR_ON_PIN', 'danger', [ref, on.slice(0, on.indexOf('.'))], `${ref} is on ${on.replace('.', ' pin ')}, which can't drive a motor. Put a motor driver between.`);
  }
  // Too much or too little for them, and which driver it comes through.
  const got = new Map<string, { v: number; entry: CatalogEntry; driver?: string; about: 'about' | 'up to' | ''; refs: string[] }>();
  const pulled = new Map<string, { driver: string; channel: number; refs: string[]; each: number[] }>();
  for (const { ref, entry } of motors) {
    const wires = ends.get(ref)!;
    const gets = (v: number, about: 'about' | 'up to' | '', driver?: string) => {
      const range = entry.limits?.supplyVolts;
      if (!range || (v <= range.max && v >= (range.min ?? 0))) return;
      const key = `${driver} ${v}`;
      got.set(key, { v, entry, driver, about, refs: [...(got.get(key)?.refs ?? []), ref] });
    };
    const host = modules.find((d) => d.ref !== ref && wires.every((w) => w.net?.pins.some((q) => d.entry.pins.some((p) => p.type === 'output' && q === `${d.ref}.${p.name}`))));
    if (host) {
      const outputs = host.entry.pins.filter((p) => p.type === 'output' && wires.some((w) => w.net!.pins.includes(`${host.ref}.${p.name}`)));
      const supply = host.entry.pins.find((p) => p.type === 'supply')!;
      const ground = host.entry.pins.find((p) => p.type === 'ground')!;
      const top = voltsOf(`${host.ref}.${supply.name}`);
      const takes = supply.takes ?? host.entry.limits?.supplyVolts;
      const span = top === undefined ? undefined : top - (voltsOf(`${host.ref}.${ground.name}`) ?? 0);
      const drop = host.entry.module!.drop;
      // Where the driver itself gets too much or too little, that is said of it.
      if (span !== undefined && span > 0 && (!takes || (span <= takes.max && span >= (takes.min ?? 0)))) gets(span - (drop ?? 0), drop ? 'about' : 'up to', host.ref);
      const [most, stall] = [host.entry.limits?.outputMilliamps, entry.limits?.stallMilliamps];
      if (most !== undefined && stall !== undefined) {
        const key = `${host.ref} ${outputs.map((p) => p.unit ?? p.name).join()}`;
        const on = pulled.get(key) ?? { driver: host.ref, channel: most, refs: [], each: [] };
        on.refs.push(ref);
        on.each.push(stall);
        pulled.set(key, on);
      }
      continue;
    }
    const at = wires.map((w) => voltsOf(w.pin));
    if (at.length === 2 && at[0] !== undefined && at[1] !== undefined && at[0] !== at[1]) gets(Math.abs(at[0] - at[1]), '');
  }
  for (const { v, entry, driver, about, refs } of got.values()) {
    const range = entry.limits!.supplyVolts!;
    const many = refs.length > 1;
    const less = v < (range.min ?? 0);
    const is = `${few(refs)} ${many ? 'get' : 'gets'} ${about ? `${about} ` : ''}${volts(v)} V${driver ? ` through ${driver}` : ''} and ${many ? 'take' : 'takes'} ${rangeSaid(range)}`;
    say('MOTOR_VOLTAGE', 'warning', [...refs, ...(driver ? [driver] : [])], `${is}. Use a ${less ? 'higher' : 'lower'} supply.`, `${is}.`);
  }
  // What a motor draws when it is held still, against what its channel gives: said once for a driver whose
  // channels all have as much.
  const weak = [...pulled.values()].filter((x) => x.each.reduce((a, b) => a + b, 0) > x.channel);
  for (const driver of new Set(weak.map((x) => x.driver))) {
    const mine = weak.filter((x) => x.driver === driver);
    const together = mine.some((x) => x.refs.length > 1);
    if (together) {
      for (const x of mine) say('MOTOR_STALL', 'warning', [...x.refs, driver], stallSaid(x.refs, x.refs.length > 1, x.each.reduce((a, b) => a + b, 0), x.channel, driver));
      continue;
    }
    const refs = mine.flatMap((x) => x.refs);
    say('MOTOR_STALL', 'warning', [...refs, driver], stallSaid(refs, false, Math.max(...mine.flatMap((x) => x.each)), mine[0].channel, driver));
  }
  return out;
}

// Of several motors, each on a channel of its own, any one that is blocked is meant; two on one channel draw together.
const stallSaid = (refs: string[], together: boolean, draws: number, gives: number, driver: string): string =>
  `If ${together ? `${few(refs)} are` : `${few(refs).replace(/ and (?=[^,]*$)/, ' or ')} is`} blocked, ${together ? 'they' : 'it'} can draw ${amps(draws)} A${together ? ' together' : ''}. A channel of ${driver} gives ${amps(gives)} A.`;

// A motor with a plug, whose voltage is not that of its driver: a board made for 5 to 12 V drives a 5 V
// stepper only from 5 V.
export function plugVolts(ref: string, entry: CatalogEntry, host: string, v: number): CheckResult | undefined {
  const range = entry.limits?.supplyVolts;
  if (!range || (v <= range.max && v >= (range.min ?? 0))) return undefined;
  return { severity: v > range.max ? 'danger' : 'warning', code: 'MOTOR_VOLTAGE', message: `${ref} takes ${rangeSaid(range)} and gets ${volts(v)} V through ${host}. Use a ${v > range.max ? 'lower' : 'higher'} supply.`, refs: [ref, host] };
}
