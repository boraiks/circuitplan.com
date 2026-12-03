// Edits the student makes on the Check screen. Each returns a new circuit and leaves the
// old one untouched, so the screen can keep a history for undo.

import type { Circuit, Doubt, Net, Part, PartKind, SchematicLayout } from './circuit.ts';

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

// Joins two pins. Their nets become one; a supply net keeps its name.
export function connectPins(c: Circuit, a: string, b: string): Circuit {
  if (a === b) return c;
  const na = netOf(c, a);
  const nb = netOf(c, b);
  if (na && na === nb) return c;
  if (!na && !nb) return { ...c, nets: [...c.nets, { name: freshName(c), pins: [a, b] }] };
  if (na && !nb) return { ...c, nets: c.nets.map((n) => (n === na ? { ...n, pins: [...n.pins, b] } : n)) };
  if (!na && nb) return { ...c, nets: c.nets.map((n) => (n === nb ? { ...n, pins: [...n.pins, a] } : n)) };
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

// Removes a part the reader saw by mistake, with every connection to its pins.
export function removePart(c: Circuit, ref: string): Circuit {
  const mine = (pin: string) => pin.startsWith(`${ref}.`);
  const nets = tidy(
    c,
    c.nets.map((n) => ({ ...n, pins: n.pins.filter((p) => !mine(p)) })),
  );
  const without = <T>(of: Record<string, T>) => Object.fromEntries(Object.entries(of).filter(([r]) => r !== ref));
  const layout = c.layout ? { ...c.layout, parts: without(c.layout.parts), ...(c.layout.units ? { units: without(c.layout.units) } : {}), ...(c.layout.symbols ? { symbols: without(c.layout.symbols) } : {}) } : undefined;
  const terminals = c.terminals?.filter((t) => !mine(t.pin));
  return { ...c, parts: c.parts.filter((p) => p.ref !== ref), nets, layout, ...(terminals ? { terminals } : {}), doubts: dropDoubts(c, (d) => d.pins.some(mine)) };
}

const PREFIX: Record<PartKind, string> = { resistor: 'R', capacitor: 'C', 'capacitor-polarized': 'C', led: 'D', diode: 'D', zener: 'D', ic: 'U' };

// Adds a part the reader missed. It starts unconnected, drawn beside the rest, and gets
// the next free reference for its kind (R4, C3, ...).
export function addPart(c: Circuit, kind: PartKind, value?: string, partId?: string): { circuit: Circuit; ref: string } {
  const prefix = PREFIX[kind];
  const used = new Set(c.parts.map((p) => p.ref));
  let n = 1;
  while (used.has(`${prefix}${n}`)) n++;
  const ref = `${prefix}${n}`;
  const spots = Object.values(c.layout?.parts ?? {});
  const x = spots.length ? Math.max(...spots.map((s) => s.x)) + 90 : 100;
  const y = spots.length ? Math.round(spots.reduce((t, s) => t + s.y, 0) / spots.length / 10) * 10 : 100;
  const part: Part = kind === 'ic' ? { ref, kind, part: partId } : { ref, kind, value };
  const rot: 0 | 90 = kind === 'ic' ? 0 : 90;
  const layout: SchematicLayout = { ...(c.layout ?? { parts: {} }), parts: { ...(c.layout?.parts ?? {}), [ref]: { x, y, rot } } };
  return { circuit: { ...c, parts: [...c.parts, part], layout }, ref };
}

// Doubts about a connection that no longer exists are settled. A doubted wire whose two
// ends left together still exists, so its doubt stays.
function dropDoubts(c: Circuit, gone: (d: Doubt) => boolean) {
  const left = (c.doubts ?? []).filter((d) => !gone(d));
  return left.length ? left : undefined;
}
