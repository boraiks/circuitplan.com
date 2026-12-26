// What is on the table once a circuit is built, for the placer, the second check and the steps: the
// circuit with a supply on every wire that one holds, the wires that go straight from part to part
// (direct.ts), and what is left for the breadboard.
//
// A battery is a supply on the rails, as ever, but in a circuit with a motor, a servo or a driver: there its
// holder lies beside the breadboard like a module, with a red and a black wire of its own.

import { batteryVolts } from './battery.ts';
import { batteriesOf, boardFed, entryOf, jumperPlaces, withBoardPower } from './boards.ts';
import type { JumperPlaces } from './boards.ts';
import { spotsOf } from './module-board.ts';
import type { ModuleThing } from './module-board.ts';
import type { Catalog, CatalogEntry } from './catalog.ts';
import type { Circuit, Part } from './circuit.ts';
import { directJoins, partsWithEnds, withContacts } from './direct.ts';
import type { Direct } from './direct.ts';
import type { ModuleToLay } from './beside.ts';
import { compareRefs } from './mounting.ts';
import { isModule } from './packages.ts';
import type { BesidePack } from './packages.ts';

export interface Table {
  // With the batteries that lie beside the breadboard still in it, as parts on their wires.
  circuit: Circuit;
  directs: Direct[];
  // The same without what goes straight: what the breadboard is for.
  wired: Circuit;
  // The supply wires that something on the table gives, each with what does: a controller board, a module
  // or a battery beside the breadboard.
  fed: Map<string, string>;
  places: JumperPlaces;
}

const refOf = (pin: string): string => pin.slice(0, pin.indexOf('.'));

export function onTable(given: Circuit, catalog: Catalog): Table {
  const drawn = withContacts(given, catalog);
  const plain = withBoardPower(drawn, catalog);
  const places = jumperPlaces(drawn, catalog);
  const fed = boardFed(plain, catalog, places);
  const directs = directJoins(drawn, catalog);
  const cells = drawn.parts.filter((p) => p.kind === 'battery');
  if (!directs.length && !(cells.length && partsWithEnds(drawn, catalog).size)) return { circuit: plain, directs, wired: plain, fed, places };
  // Batteries that could not be made supplies are in it still, and told of elsewhere.
  const legs = plain.parts.some((p) => p.kind === 'battery') ? new Map<string, string>() : batteriesOf(drawn, catalog).legs;
  // Not one of two in a row, whose wire goes to the other.
  const aside = cells.filter((p) => directs.some((d) => refOf(d.joins[0].from) === p.ref) || (legs.has(`${p.ref}.+`) && legs.has(`${p.ref}.-`)));
  const mine = [...legs].filter(([pin]) => aside.some((p) => p.ref === refOf(pin)));
  const circuit: Circuit = !mine.length
    ? plain
    : { ...plain, parts: [...plain.parts, ...aside], nets: plain.nets.map((n) => ({ ...n, pins: [...n.pins, ...mine.filter(([, net]) => net === n.name).map(([pin]) => pin)] })) };
  for (const [pin, net] of mine) if (!fed.has(net)) fed.set(net, refOf(pin));
  // A plug's contacts are off their nets, and the pins of the socket they meet; a wire that goes straight
  // is off with its whole net. A terminal with two wires in it stays: the other one goes to the breadboard.
  const gone = new Set(directs.flatMap((d) => d.joins.flatMap((j) => (d.shared ? [j.from] : [j.from, j.to]))));
  const nets = circuit.nets.flatMap((n) => {
    const pins = n.pins.filter((p) => !gone.has(p));
    return pins.length === n.pins.length ? [n] : pins.length > 1 || (pins.length === 1 && circuit.supplies.some((s) => s.net === n.name)) ? [{ ...n, pins }] : [];
  });
  const wired: Circuit = { ...circuit, nets, supplies: circuit.supplies.filter((s) => nets.some((n) => n.name === s.net)) };
  return { circuit, directs, wired, fed, places };
}

// A battery that lies beside the breadboard: a holder with a red wire for its plus and a black one for its
// minus, as every maker's has. How many cells are drawn in it goes by its voltage.
export const BATTERY = 'battery';
// 1.5 V each, or 1.2 V for those that can be charged, or 3.7 V.
const each = (volts: number, cell: number): number | undefined => (Math.abs(volts / cell - Math.round(volts / cell)) < 0.01 ? Math.round(volts / cell) : undefined);
const cellsOf = (volts: number): number => each(volts, 3.7) ?? Math.min(6, Math.max(1, each(volts, 1.5) ?? each(volts, 1.2) ?? Math.round(volts / 1.5)));
// One of 9 V is the flat block with both contacts at one end, in a holder of its own.
const isBlock = (volts: number): boolean => volts === 9;
const holders = new Map<number, CatalogEntry>();
export function holderEntry(part: Part): CatalogEntry {
  const volts = batteryVolts(part.value) ?? 6;
  const block = isBlock(volts);
  const cells = block ? 0 : cellsOf(volts);
  const known = holders.get(cells);
  if (known) return known;
  const pins: CatalogEntry['pins'] = [
    { number: 1, name: '+', type: 'supply', labels: ['red'], end: 'bare' },
    { number: 2, name: '-', type: 'ground', labels: ['black'], end: 'bare' },
  ];
  const [across, deep] = block ? [30, 57] : [cells * 15.5 + 3, 58];
  const holds: ModuleThing[] = [{ shape: 'holder', x: across / 2, y: deep / 2, across, deep, high: block ? 19.5 : 15, count: cells || 1, ...(block ? { block } : {}) }];
  const board = { across, deep, header: 'none' as const, bare: true as const, holds };
  const entry: CatalogEntry = {
    id: BATTERY,
    kind: 'ic',
    description: 'Battery holder',
    manufacturer: '',
    partNumber: 'Battery',
    family: 'module',
    module: { does: '', facts: 'web-guide', wires: 'colours', sets: [{ labels: { '+': 'red', '-': 'black' }, seen: [] }] },
    package: { type: 'MODULE', pins: 2, board, spots: spotsOf(board, pins) },
    pins,
    source: { title: '', document: '', revision: '', url: '', pinoutView: '', pinoutReference: '' },
    reviews: [],
  };
  holders.set(cells, entry);
  return entry;
}

// What a part that lies beside the breadboard is: a catalog part as it is on the student's table, or a
// battery in its holder.
export const besideEntry = (part: Part | undefined, catalog: Catalog, places?: JumperPlaces): CatalogEntry | undefined => (part?.kind === 'battery' ? holderEntry(part) : entryOf(part, catalog, places));

export interface OnTheTable {
  part: Part;
  entry: CatalogEntry;
  lay: ModuleToLay;
}

// The modules in the order they are laid down (layModules), each with the one its wires or its plug go
// straight to right after that. The batteries come last of all of those.
export function modulesOf({ circuit, directs, places }: Pick<Table, 'circuit' | 'directs' | 'places'>, catalog: Catalog): OnTheTable[] {
  const all = circuit.parts
    .flatMap((part) => {
      const entry = besideEntry(part, catalog, places);
      return entry && isModule(entry.package.type) ? [{ part, entry }] : [];
    })
    .sort((a, b) => Number(a.part.kind === 'battery') - Number(b.part.kind === 'battery') || compareRefs(a.part.ref, b.part.ref));
  // The module each goes straight to, and on which half of that it does. A battery goes with the one it
  // feeds, a motor driver first.
  const hostOf = new Map<string, NonNullable<ModuleToLay['to']>>();
  for (const { part } of all) {
    const pins = directs.flatMap((d) => d.joins).filter((j) => refOf(j.from) === part.ref).map((j) => j.to);
    const fedBy = part.kind === 'battery' && !pins.length ? circuit.nets.find((n) => n.pins.includes(`${part.ref}.+`))?.pins ?? [] : [];
    const takers = all.filter((m) => m.part.kind !== 'battery' && m.entry.pins.some((p) => p.type === 'supply' && fedBy.includes(`${m.part.ref}.${p.name}`)));
    const host = pins.length ? all.find((m) => m.part.ref === refOf(pins[0])) : (takers.find((m) => m.entry.pins.some((p) => p.unit !== undefined)) ?? takers[0]);
    if (!host) continue;
    if (part.kind === 'battery') {
      hostOf.set(part.ref, { ref: host.part.ref, right: false, battery: true });
      continue;
    }
    const spots = pins.filter((p) => refOf(p) === host.part.ref).flatMap((p) => host.entry.package.spots?.pins[host.entry.pins.find((x) => `${host.part.ref}.${x.name}` === p)!.number] ?? []);
    const x = spots.reduce((sum, s) => sum + s.x, 0) / spots.length;
    hostOf.set(part.ref, { ref: host.part.ref, right: x >= host.entry.package.board!.across / 2 });
  }
  const laid = ({ part, entry }: { part: Part; entry: CatalogEntry }): OnTheTable => ({ part, entry, lay: { ref: part.ref, pack: entry.package as BesidePack, ...(hostOf.has(part.ref) ? { to: hostOf.get(part.ref)! } : {}) } });
  const hosts = new Set([...hostOf.values()].map((h) => h.ref));
  const first = all.filter((m) => hosts.has(m.part.ref));
  return [...first.flatMap((h) => [h, ...all.filter((m) => hostOf.get(m.part.ref)?.ref === h.part.ref)]), ...all.filter((m) => !hosts.has(m.part.ref) && !hostOf.has(m.part.ref))].map(laid);
}
