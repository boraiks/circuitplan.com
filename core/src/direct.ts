// What goes straight from one part beside the breadboard to another, and not by way of the breadboard:
// a wire of a part's own into a screw terminal, or a plug into its socket. The rule is the same for
// every circuit:
//
//   A wire goes straight where its net has just two ends, one a bare wire of a part (a motor's, or a
//   battery's) and the other a screw terminal of another part, and nothing else is on it: no supply drawn
//   there, and no name for a signal or a meter.
//   A plug goes into a socket where that is made for it (module.fits) and each of its contacts is on the
//   net of the contact of the socket that it meets (slot).
//   The plug of a servo goes onto a column of a servo driver where its signal is on that column alone, and
//   its power on the driver's.
//
// Every other net goes through the breadboard, a wire with a bare end too: with more than two ends there
// is no one place where they all could meet. But for one: a battery whose plus goes straight to a motor
// driver has its minus straight there too, where the terminal holds two wires. The other one is a jumper wire
// to the breadboard, for the other grounds, and what the motors draw goes by no rail.

import { namesOf } from './called.ts';
import type { Catalog, CatalogEntry } from './catalog.ts';
import type { Circuit, Part } from './circuit.ts';

export interface DirectJoin {
  net: string;
  // The pin of the part whose own wire or plug it is, and the one it goes to: "M1.1", "U2.OUT1".
  from: string;
  to: string;
  // In a column of three pins: which of the other two it goes onto, its plus (1) or its ground (2).
  row?: 1 | 2;
}
export interface Direct {
  joins: DirectJoin[];
  // A plug, which goes in as a whole.
  plug?: true;
  // Into a terminal that has a jumper wire in it too.
  shared?: true;
}

const refOf = (pin: string): string => pin.slice(0, pin.indexOf('.'));
const nameOf = (pin: string): string => pin.slice(pin.indexOf('.') + 1);
const pinMark = (e: CatalogEntry, name: string): string => e.pins.find((p) => p.name === name)!.labels![0];
const moduleOf = (p: Part | undefined, catalog: Catalog): CatalogEntry | undefined => {
  const entry = p?.kind === 'ic' && p.part ? catalog.entry(p.part, p.labels) : undefined;
  return entry?.module ? entry : undefined;
};

// The parts with screw terminals, wires of their own, a socket or a plug.
export const partsWithEnds = (c: Circuit, catalog: Catalog): Map<string, CatalogEntry> => new Map(c.parts.flatMap((p) => {
  const entry = moduleOf(p, catalog);
  return entry?.pins.some((x) => x.end) ? [[p.ref, entry] as const] : [];
}));

// The three contacts of a servo's plug, for a part that has one: its signal, its plus and its ground.
export const servoPlug = (entry: CatalogEntry): { signal: string; plus: string; ground: string } | undefined => {
  const of = (type: string) => entry.pins.find((p) => p.type === type && p.end === 'female')?.name;
  const [signal, plus, ground] = [of('input'), of('supply'), of('ground')];
  return entry.module?.wires === 'colours' && entry.pins.length === 3 && signal && plus && ground ? { signal, plus, ground } : undefined;
};

export function directJoins(c: Circuit, catalog: Catalog): Direct[] {
  const modules = partsWithEnds(c, catalog);
  if (!modules.size) return [];
  const batteries = new Set(c.parts.filter((p) => p.kind === 'battery').map((p) => p.ref));
  const endOf = (pin: string) => (batteries.has(refOf(pin)) ? 'bare' : modules.get(refOf(pin))?.pins.find((p) => p.name === nameOf(pin))?.end);
  const netOf = (pin: string) => c.nets.find((n) => n.pins.includes(pin))?.name;
  // Servos on a servo driver.
  const servos: Direct[] = [];
  for (const [ref, entry] of modules) {
    const plug = servoPlug(entry);
    const signal = plug && c.nets.find((n) => n.pins.includes(`${ref}.${plug.signal}`));
    const to = signal?.pins.find((p) => endOf(p) === 'column');
    if (!plug || !to || signal!.pins.length !== 2 || c.supplies.some((s) => s.net === signal!.name)) continue;
    const at = modules.get(refOf(to))!;
    const [supply, ground] = [netOf(`${ref}.${plug.plus}`), netOf(`${ref}.${plug.ground}`)];
    if (!supply || supply !== netOf(`${refOf(to)}.${at.module!.columns!.supply}`) || !ground || !at.pins.some((p) => p.type === 'ground' && netOf(`${refOf(to)}.${p.name}`) === ground)) continue;
    servos.push({ joins: [{ net: signal!.name, from: `${ref}.${plug.signal}`, to }, { net: supply, from: `${ref}.${plug.plus}`, to, row: 1 }, { net: ground, from: `${ref}.${plug.ground}`, to, row: 2 }], plug: true });
  }
  // Those are off the wires their supply and ground are on.
  const plugged = new Set(servos.flatMap((d) => d.joins.map((j) => j.from)));
  const out: Direct[] = [];
  for (const net of c.nets) {
    const pins = net.pins.filter((p) => !plugged.has(p));
    if (pins.length !== 2 || c.supplies.some((s) => s.net === net.name) || c.terminals?.some((t) => net.pins.includes(t.pin))) continue;
    const from = pins.find((p) => endOf(p) === 'bare');
    const to = pins.find((p) => endOf(p) === 'screw');
    if (from && to) out.push({ joins: [{ net: net.name, from, to }] });
  }
  // A battery's minus next to its plus.
  for (const ref of batteries) {
    const plus = out.find((d) => d.joins[0].from === `${ref}.+`)?.joins[0].to;
    const minus = c.nets.find((n) => n.pins.includes(`${ref}.-`));
    if (!plus || !minus || out.some((d) => d.joins[0].from === `${ref}.-`)) continue;
    const at = modules.get(refOf(plus))!.pins.find((p) => p.type === 'ground' && p.holds === 2 && minus.pins.includes(`${refOf(plus)}.${p.name}`));
    if (at) out.push({ joins: [{ net: minus.name, from: `${ref}.-`, to: `${refOf(plus)}.${at.name}` }], shared: true });
  }
  out.push(...servos);
  const filled = new Set<string>();
  for (const [ref, entry] of modules) {
    const plug = entry.pins.filter((p) => p.end === 'plug');
    if (!plug.length) continue;
    for (const [other, at] of modules) {
      if (filled.has(other) || at.module!.fits !== entry.module!.fits) continue;
      const joins = plug.flatMap((p): DirectJoin[] => {
        const slot = at.pins.find((x) => x.end === 'socket' && x.slot === p.slot);
        const net = netOf(`${ref}.${p.name}`);
        return slot && net !== undefined && net === netOf(`${other}.${slot.name}`) ? [{ net, from: `${ref}.${p.name}`, to: `${other}.${slot.name}` }] : [];
      });
      if (joins.length < plug.length) continue;
      filled.add(other);
      out.push({ joins, plug: true });
      break;
    }
  }
  return out;
}

// The contact that a board joins to a pin of its own, such as the one of a stepper motor's plus, is on the
// wire of that pin, though a drawing may show the two apart: the motor's plug alone is on it then.
export function withContacts(c: Circuit, catalog: Catalog): Circuit {
  const modules = partsWithEnds(c, catalog);
  let nets = c.nets;
  for (const [ref, entry] of modules) {
    for (const p of entry.pins.filter((x) => x.end === 'socket' && x.joined)) {
      const mine = nets.find((n) => n.pins.includes(`${ref}.${p.name}`));
      const other = nets.find((n) => n.pins.includes(`${ref}.${p.joined}`));
      if (!mine || !other || mine === other || !contactsAlone(mine.pins, modules) || c.supplies.some((s) => s.net === mine.name)) continue;
      nets = nets.filter((n) => n !== mine).map((n) => (n === other ? { ...n, pins: [...n.pins, ...mine.pins] } : n));
    }
  }
  return nets === c.nets ? c : { ...c, nets };
}
const contactsAlone = (pins: readonly string[], modules: Map<string, CatalogEntry>): boolean =>
  pins.every((x) => ['socket', 'plug'].includes(modules.get(refOf(x))?.pins.find((p) => p.name === nameOf(x))?.end ?? ''));

// The nets of the wires that go straight, which need nothing on the breadboard.
export const straightNets = (directs: readonly Direct[]): Set<string> => new Set(directs.filter((d) => !d.plug && !d.shared).map((d) => d.joins[0].net));

// The plugs that can't go into a socket as they are wired, and what else is wired to a socket.
export function plugsAstray(c: Circuit, catalog: Catalog): { ref: string; message: string }[] {
  const directs = directJoins(c, catalog).filter((d) => d.plug);
  const used = (pin: string) => c.nets.find((n) => n.pins.includes(pin));
  const plugged = new Set(directs.flatMap((d) => d.joins.flatMap((j) => [j.from, j.to])));
  return c.parts.flatMap((part) => {
    const entry = moduleOf(part, catalog);
    // What is on a column of pins, but no servo with its power there too.
    for (const p of entry?.pins.filter((x) => x.end === 'column' && !plugged.has(`${part.ref}.${x.name}`)) ?? []) {
      const others = used(`${part.ref}.${p.name}`)?.pins.filter((x) => refOf(x) !== part.ref) ?? [];
      if (!others.length) continue;
      const servo = others.map(refOf).find((ref) => {
        const e = moduleOf(c.parts.find((x) => x.ref === ref), catalog);
        return e && servoPlug(e);
      });
      const { supply, ground } = entry!.module!.columns!;
      return servo && others.length === 1
        ? [{ ref: servo, message: namesOf(c, catalog).fit(90, `The plug of ${servo} goes onto ${part.ref} as a whole: wire its power to ${part.ref} ${pinMark(entry!, supply)} and ${pinMark(entry!, ground)}.`, `The plug of ${servo} goes onto ${part.ref} as a whole. Check its wires.`) }]
        : [{ ref: part.ref, message: `Only the plug of a servo goes onto number ${p.name} of ${part.ref}.` }];
    }
    const contacts = entry?.pins.filter((p) => p.end === 'plug' || p.end === 'socket') ?? [];
    const pin = (p: { name: string }) => `${part.ref}.${p.name}`;
    if (!entry || !contacts.some((p) => used(pin(p)))) return [];
    if (!contacts.some((p) => plugged.has(pin(p)))) {
      if (contacts[0].end === 'plug') return [{ ref: part.ref, message: `The plug of ${part.ref} goes into a socket as a whole. Check its wires.` }];
      // Said of the plug, where that is wired here.
      const others = contacts.flatMap((p) => used(pin(p))?.pins ?? []);
      if (others.some((x) => moduleOf(c.parts.find((p) => p.ref === refOf(x)), catalog)?.pins.some((p) => p.end === 'plug'))) return [];
      return [{ ref: part.ref, message: `The socket on ${part.ref} takes a plug as a whole. Check its wires.` }];
    }
    if (contacts[0].end === 'plug') return [];
    // Something else on the net of a contact: that has to be on a pin which the board joins to it.
    const more = contacts.some((p) => {
      const rest = used(pin(p))!.pins.filter((x) => !plugged.has(x));
      const joined = entry.pins.filter((x) => x.joined === p.name || x.name === p.joined).map(pin);
      return rest.length > 0 && !rest.some((x) => joined.includes(x));
    });
    return more ? [{ ref: part.ref, message: `Only a plug goes into the socket on ${part.ref}. Take the other wires off it.` }] : [];
  });
}
