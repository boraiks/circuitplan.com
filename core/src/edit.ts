// Edits the student makes on the Check screen. Each returns a new circuit and leaves the
// old one untouched, so the screen can keep a history for undo.

import { isBox } from './catalog.ts';
import type { Family } from './catalog.ts';
import { GENERIC_PINS } from './circuit.ts';
import type { Circuit, Doubt, Net, Part, PartKind, SchematicLayout, Supply } from './circuit.ts';

const isSupply = (c: Circuit, net: string) => c.supplies.some((s) => s.net === net);

// A net that connects fewer than two pins means nothing, unless it is a supply.
const tidy = (c: Circuit, nets: Net[]): Net[] => nets.filter((n) => n.pins.length > 1 || isSupply(c, n.name));

function freshName(c: Circuit): string {
  const taken = new Set(c.nets.map((n) => n.name));
  let i = 1;
  while (taken.has(`N${i}`)) i++;
  return `N${i}`;
}

const netOf = (c: Circuit, pin: string) => c.nets.find((n) => n.pins.includes(pin));

// A leg left open that has a wire or a name now, or whose part is gone, is no longer left open: taken
// off its wire later, it is asked about again.
function withOpen(c: Circuit): Circuit {
  if (!c.open) return c;
  const taken = new Set([...c.nets.flatMap((n) => n.pins), ...(c.terminals ?? []).map((t) => t.pin)]);
  const { open, ...rest } = c;
  const left = open.filter((pin) => !taken.has(pin) && c.parts.some((p) => pin.startsWith(`${p.ref}.`)));
  return left.length === open.length ? c : left.length ? { ...rest, open: left } : rest;
}

// A leg that has no wire on the schematic either, or not after all.
export function leaveOpen(c: Circuit, pin: string, on = true): Circuit {
  const { open = [], ...rest } = c;
  const left = [...open.filter((p) => p !== pin), ...(on ? [pin] : [])];
  return left.length ? { ...rest, open: left } : rest;
}

// Joins two pins. Their nets become one; a supply net keeps its name.
export function connectPins(c: Circuit, a: string, b: string): Circuit {
  if (a === b) return c;
  const na = netOf(c, a);
  const nb = netOf(c, b);
  if (na && na === nb) return c;
  if (!na && !nb) return withOpen({ ...c, nets: [...c.nets, { name: freshName(c), pins: [a, b] }] });
  if (na && !nb) return withOpen({ ...c, nets: c.nets.map((n) => (n === na ? { ...n, pins: [...n.pins, b] } : n)) });
  if (!na && nb) return withOpen({ ...c, nets: c.nets.map((n) => (n === nb ? { ...n, pins: [...n.pins, a] } : n)) });
  // Both on nets: keep the supply's name if one of them is a supply.
  const [keep, drop] = isSupply(c, nb!.name) && !isSupply(c, na!.name) ? [nb!, na!] : [na!, nb!];
  const merged = { ...keep, pins: [...keep.pins, ...drop.pins] };
  return { ...c, nets: c.nets.filter((n) => n !== drop).map((n) => (n === keep ? merged : n)) };
}

// Splits a net in two: `away` leaves and becomes its own net (or loose pins, if it is a
// single pin). Used when a drawn wire is removed: the pins on the far side of that wire leave.
export function splitNet(c: Circuit, net: string, away: string[]): Circuit {
  const target = c.nets.find((n) => n.name === net);
  if (!target) return c;
  const leaving = new Set(away);
  const stay = target.pins.filter((p) => !leaving.has(p));
  const go = target.pins.filter((p) => leaving.has(p));
  if (go.length === 0 || (stay.length === 0 && !isSupply(c, net))) return c;
  const nets = c.nets.map((n) => (n === target ? { ...n, pins: stay } : n));
  if (go.length > 1) nets.push({ name: freshName(c), pins: go });
  const parted = (pin: string) => go.includes(pin) && stay.length > 0;
  return { ...c, nets: tidy(c, nets), doubts: dropDoubts(c, (d) => parted(d.pins[0]) !== parted(d.pins[1])) };
}

// Takes one pin off its net (for example, a pin that should not go to the supply).
export function disconnectPin(c: Circuit, pin: string): Circuit {
  const net = netOf(c, pin);
  return net ? splitNet(c, net.name, [pin]) : c;
}

// --- supplies ---

// "+5 V", "-12 V" or "ground".
export const voltsName = (volts: number): string => (volts === 0 ? 'ground' : `${volts > 0 ? '+' : ''}${volts} V`);

function supplyName(c: Circuit, volts: number, not?: string): string {
  const name = volts === 0 ? 'GND' : `${volts > 0 ? '+' : ''}${volts}V`;
  const taken = new Set(c.nets.map((n) => n.name).filter((n) => n !== not));
  let free = name;
  for (let i = 2; taken.has(free); i++) free = `${name}_${i}`;
  return free;
}

// Joins a pin to a supply, which is made if the circuit has none like it. A pin that is on
// another supply moves from there; any other wires of the pin come along.
export function connectSupply(c: Circuit, pin: string, volts: number): Circuit {
  const have = c.supplies.find((s) => s.volts === volts);
  const now = netOf(c, pin);
  if (have && now?.name === have.net) return c;
  if (now && isSupply(c, now.name)) return connectSupply(disconnectPin(c, pin), pin, volts);
  const supply: Supply = have ?? { net: supplyName(c, volts), volts };
  const start = have ? c : { ...c, supplies: [...c.supplies, supply] };
  const pins = [...(c.nets.find((n) => n.name === supply.net)?.pins ?? []), ...(now?.pins ?? [pin])];
  const rest = start.nets.filter((n) => n.name !== supply.net && n !== now);
  return withOpen({ ...start, nets: [...rest, { name: supply.net, pins }] });
}

// Two supplies with the same voltage become one.
export function setSupplyVolts(c: Circuit, net: string, volts: number): Circuit {
  const supply = c.supplies.find((s) => s.net === net);
  if (!supply || supply.volts === volts) return c;
  const same = c.supplies.find((s) => s.volts === volts);
  if (same) {
    const moving = c.nets.find((n) => n.name === net)?.pins ?? [];
    return {
      ...c,
      supplies: c.supplies.filter((s) => s !== supply),
      nets: c.nets.filter((n) => n.name !== net).map((n) => (n.name === same.net ? { ...n, pins: [...n.pins, ...moving] } : n)),
    };
  }
  // A name that says the old voltage would be wrong now.
  const name = /^[+-]?\d/.test(net) ? supplyName(c, volts, net) : net;
  return {
    ...c,
    supplies: c.supplies.map((s) => (s === supply ? { net: name, volts } : s)),
    nets: c.nets.map((n) => (n.name === net ? { ...n, name } : n)),
  };
}

// --- names ---

// A name at a wire (IN, OUT): where a signal or a meter goes. One name for a wire; without a
// name it has none any more. A name another wire already has joins the two wires, as a label
// does on any schematic (docs/schematic-standard.md). Supplies have names of their own.
export function nameWire(c: Circuit, pin: string, name?: string): Circuit {
  const other = name ? c.terminals?.find((t) => t.name === name) : undefined;
  const nets = [netOf(c, pin), other && netOf(c, other.pin)];
  if (other && !(nets[0]?.pins ?? [pin]).includes(other.pin) && !nets.some((n) => n && isSupply(c, n.name))) {
    return nameWire(connectPins(c, other.pin, pin), pin, name);
  }
  const mine = netOf(c, pin)?.pins ?? [pin];
  const rest = (c.terminals ?? []).filter((t) => !mine.includes(t.pin) && t.name !== name);
  return withOpen({ ...c, terminals: name ? [...rest, { name, pin }] : rest });
}

// --- one leg ---

// Where a leg is put: on a wire, on a pin that has none, on a supply, or nowhere.
export type LegTarget = { net: string } | { pin: string } | { volts: number } | undefined;

// Takes a leg off whatever it is on and puts it somewhere else. Nothing else moves with it.
export function moveLeg(c: Circuit, pin: string, to: LegTarget): Circuit {
  const now = netOf(c, pin);
  if (to && 'net' in to && now?.name === to.net) return c;
  if (to && 'volts' in to && c.supplies.some((s) => s.volts === to.volts && s.net === now?.name)) return c;
  // A name printed at the old wire stays there, if anything is left of it.
  const left = now?.pins.find((p) => p !== pin);
  const terminals = c.terminals?.flatMap((t) => (t.pin !== pin ? [t] : left ? [{ ...t, pin: left }] : []));
  const off: Circuit = { ...disconnectPin(c, pin), ...(terminals ? { terminals } : {}) };
  if (!to) return off;
  if ('volts' in to) return connectSupply(off, pin, to.volts);
  if ('pin' in to) return connectPins(off, pin, to.pin);
  return withOpen({ ...off, nets: off.nets.map((n) => (n.name === to.net ? { ...n, pins: [...n.pins, pin] } : n)) });
}

export const renamePins = (c: Circuit, name: (pin: string) => string): Circuit => ({
  ...c,
  nets: c.nets.map((n) => ({ ...n, pins: n.pins.map(name) })),
  ...(c.terminals ? { terminals: c.terminals.map((t) => ({ ...t, pin: name(t.pin) })) } : {}),
  ...(c.open ? { open: c.open.map(name) } : {}),
  ...(c.doubts ? { doubts: c.doubts.map((d) => ({ ...d, pins: [name(d.pins[0]), name(d.pins[1])] as [string, string], ...(d.away ? { away: d.away.map(name) } : {}) })) } : {}),
});

// The other way round: each of the two pins gets the other's wires.
export const swapLegs = (c: Circuit, a: string, b: string): Circuit => renamePins(c, (pin) => (pin === a ? b : pin === b ? a : pin));

// The wires on each leg of a part named move to the leg it names: { C: 'E', E: 'C' } swaps two
// legs, { C: 'B', B: 'E', E: 'C' } moves all three round.
export const moveLegs = (c: Circuit, ref: string, take: Record<string, string>): Circuit =>
  renamePins(c, (pin) => {
    const leg = pin.startsWith(`${ref}.`) ? take[pin.slice(ref.length + 1)] : undefined;
    return leg ? `${ref}.${leg}` : pin;
  });

// --- parts ---

const STORES_VALUE: Partial<Record<PartKind, string>> = { capacitor: 'farads', 'capacitor-polarized': 'farads', resistor: 'ohms', thermistor: 'ohms', inductor: 'henries' };

// A part with two legs that is really another kind: its wires stay where they are. The value
// stays only where it means the same.
export function changeKind(c: Circuit, ref: string, kind: PartKind): Circuit {
  const part = c.parts.find((p) => p.ref === ref);
  const [from, to] = [part && GENERIC_PINS[part.kind], GENERIC_PINS[kind]];
  if (!part || !from || !to || part.kind === kind) return c;
  const same = STORES_VALUE[kind] !== undefined && STORES_VALUE[kind] === STORES_VALUE[part.kind];
  const value = same ? part.value : kind === 'led' ? 'red' : undefined;
  const renamed = renamePins(c, (pin) => {
    const i = from.findIndex((name) => pin === `${ref}.${name}`);
    return i < 0 ? pin : `${ref}.${to[i]}`;
  });
  return { ...renamed, parts: c.parts.map((p) => (p === part ? { ref, kind, ...(value === undefined ? {} : { value }) } : p)) };
}

// Another catalog part in its place, with the same pin names. Drawn as that part is drawn; the labels
// picked and the place of its jumpers were those of the part before.
export function changePart(c: Circuit, ref: string, id: string): Circuit {
  const { [ref]: _, ...symbols } = c.layout?.symbols ?? {};
  return {
    ...c,
    parts: c.parts.map((p) => {
      if (p.ref !== ref) return p;
      const { labels: _labels, jumpers: _jumpers, ...same } = p;
      return { ...same, part: id };
    }),
    ...(c.layout ? { layout: { ...c.layout, ...(c.layout.symbols ? { symbols } : {}) } } : {}),
  };
}

type Spot = { x: number; y: number };

// Moves a part on the drawing. `key` is the part's reference; with "/2" it is the second piece
// of a chip drawn piece by piece, with "/power" the box with the rest of such a chip's pins.
export function movePart(c: Circuit, key: string, to: Spot): Circuit {
  const [ref, piece] = key.split('/');
  const layout: SchematicLayout = c.layout ?? { parts: {} };
  if (piece === 'power') return { ...c, layout: { ...layout, power: { ...layout.power, [ref]: to } } };
  const units = layout.units?.[ref];
  if (piece !== undefined && units) return { ...c, layout: { ...layout, units: { ...layout.units, [ref]: units.map((u) => (String(u.unit) === piece ? { ...u, ...to } : u)) } } };
  return { ...c, layout: { ...layout, parts: { ...layout.parts, [ref]: { ...layout.parts[ref], ...to } } } };
}

// A quarter turn clockwise on the drawing, for a part that isn't a box.
export function turnPart(c: Circuit, key: string, from: Spot): Circuit {
  const [ref, piece] = key.split('/');
  const layout: SchematicLayout = c.layout ?? { parts: {} };
  const turned = <T extends { rot?: 0 | 90 | 180 | 270 }>(p: T): T => ({ ...p, rot: (((p.rot ?? 0) + 90) % 360) as 0 | 90 | 180 | 270 });
  const units = layout.units?.[ref];
  if (piece !== undefined && units) return { ...c, layout: { ...layout, units: { ...layout.units, [ref]: units.map((u) => (String(u.unit) === piece ? turned(u) : u)) } } };
  return { ...c, layout: { ...layout, parts: { ...layout.parts, [ref]: turned(layout.parts[ref] ?? { ...from }) } } };
}

// Removes a part the reader saw by mistake, with every connection to its pins.
export function removePart(c: Circuit, ref: string): Circuit {
  const mine = (pin: string) => pin.startsWith(`${ref}.`);
  const nets = tidy(
    c,
    c.nets.map((n) => ({ ...n, pins: n.pins.filter((p) => !mine(p)) })),
  );
  const without = <T>(of: Record<string, T>) => Object.fromEntries(Object.entries(of).filter(([r]) => r !== ref));
  const l = c.layout;
  const layout = l && { ...l, parts: without(l.parts), ...(l.units ? { units: without(l.units) } : {}), ...(l.symbols ? { symbols: without(l.symbols) } : {}), ...(l.power ? { power: without(l.power) } : {}), ...(l.seen ? { seen: without(l.seen) } : {}) };
  // A name printed at one of its legs stays with the wire, if the wire stays.
  const terminals = c.terminals?.flatMap((t) => {
    if (!mine(t.pin)) return [t];
    const net = netOf(c, t.pin);
    const left = net?.pins.filter((p) => !mine(p)) ?? [];
    const stays = left.length > 1 || (left.length > 0 && isSupply(c, net!.name));
    return stays && !c.terminals!.some((o) => o.pin === left[0]) ? [{ ...t, pin: left[0] }] : [];
  });
  return withOpen({ ...c, parts: c.parts.filter((p) => p.ref !== ref), nets, layout, ...(terminals ? { terminals } : {}), doubts: dropDoubts(c, (d) => d.pins.some(mine)) });
}

const PREFIX: Record<PartKind, string> = { resistor: 'R', capacitor: 'C', 'capacitor-polarized': 'C', inductor: 'L', led: 'D', diode: 'D', zener: 'D', photoresistor: 'LDR', thermistor: 'TH', diac: 'D', photodiode: 'D', phototransistor: 'Q', microphone: 'MK', battery: 'BT', lamp: 'LA', ic: 'U' };
const FAMILY_PREFIX: Record<Family, string> = { transistor: 'Q', mosfet: 'Q', jfet: 'Q', regulator: 'U', sensor: 'U', potentiometer: 'RV', button: 'SW', switch: 'SW', dipswitch: 'SW', display: 'DS', buzzer: 'BZ', controller: 'U', scr: 'Q', triac: 'Q', put: 'Q', ujt: 'Q', relay: 'K', speaker: 'LS', module: 'U' };

// Adds a part the reader missed. It starts unconnected, drawn beside the rest unless it is
// given a place, and gets the next free reference for its kind (R4, C3, ...).
export function addPart(c: Circuit, kind: PartKind, value?: string, partId?: string, family?: Family, at?: Spot): { circuit: Circuit; ref: string } {
  const prefix = family ? FAMILY_PREFIX[family] : PREFIX[kind];
  const used = new Set(c.parts.map((p) => p.ref));
  let n = 1;
  while (used.has(`${prefix}${n}`)) n++;
  const ref = `${prefix}${n}`;
  const spots: Spot[] = [...Object.values(c.layout?.parts ?? {}), ...Object.values(c.layout?.units ?? {}).flat()];
  // A chip's box is wider than a part with two legs, whichever of the two is new.
  const box = kind === 'ic' && (isBox({ family }) || family === 'display');
  const boxes = c.parts.some((p) => p.kind === 'ic');
  const x = at ? at.x : spots.length ? Math.max(...spots.map((s) => s.x)) + (box || boxes ? 170 : 90) : 100;
  const y = at ? at.y : spots.length ? Math.round(spots.reduce((t, s) => t + s.y, 0) / spots.length / 10) * 10 : 100;
  const part: Part = kind === 'ic' ? { ref, kind, part: partId, ...(value ? { value } : {}) } : { ref, kind, value };
  const rot: 0 | 90 = kind === 'ic' ? 0 : 90;
  const layout: SchematicLayout = { ...(c.layout ?? { parts: {} }), parts: { ...(c.layout?.parts ?? {}), [ref]: { x, y, rot } } };
  return { circuit: { ...c, parts: [...c.parts, part], layout }, ref };
}

// One more like a part: the same kind and value, turned the same way, with the next free
// reference of its letters (R2 after R1) and no wires, at `at`. Another module can have other labels.
export function duplicatePart(c: Circuit, ref: string, at: Spot): { circuit: Circuit; ref: string } {
  const part = c.parts.find((p) => p.ref === ref);
  if (!part) return { circuit: c, ref };
  const { labels: _labels, jumpers: _jumpers, ...same } = part;
  const prefix = /^\D*/.exec(ref)![0];
  const used = new Set(c.parts.map((p) => p.ref));
  let n = 1;
  while (used.has(`${prefix}${n}`)) n++;
  const copy = `${prefix}${n}`;
  const layout: SchematicLayout = c.layout ?? { parts: {} };
  const rot = layout.parts[ref]?.rot;
  const symbol = layout.symbols?.[ref];
  return {
    circuit: {
      ...c,
      parts: [...c.parts, { ...same, ref: copy }],
      layout: { ...layout, parts: { ...layout.parts, [copy]: { ...at, ...(rot === undefined ? {} : { rot }) } }, ...(symbol ? { symbols: { ...layout.symbols, [copy]: symbol } } : {}) },
    },
    ref: copy,
  };
}

// Doubts about a connection that no longer exists are settled. A doubted wire whose two
// ends left together still exists, so its doubt stays.
function dropDoubts(c: Circuit, gone: (d: Doubt) => boolean) {
  const left = (c.doubts ?? []).filter((d) => !gone(d));
  return left.length ? left : undefined;
}
