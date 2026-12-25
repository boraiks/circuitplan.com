// What is on the bench of the Connect screen: a tile for each module, battery and supply, its labels, and the
// wires between those and the board. From what core worked out; nothing here decides where a wire goes.

import { batteryVolts } from '../../../core/src/battery.ts';
import type { ConnectResult, WireRow } from '../../../core/src/connect.ts';

export interface Chip {
  // "U2.Trig", or of a place on a module that others go to, "U2>MOTOR A".
  key: string;
  label: string;
  colour: string;
}
export interface Tile {
  ref: string;
  name: string;
  // The part's id in the catalog, or none for a battery or a supply.
  part?: string;
  volts?: string;
  // The name of its picture: the part's id, or "battery 6V".
  picture?: string;
  chips: Chip[];
  // Where the wires of other tiles go.
  places: Chip[];
  // The tile it goes beside: a motor by its driver, a battery by what runs from it.
  by?: string;
}
export interface Cable {
  key: string;
  // The chip it starts at, and the chip or the pin of the board ("U1.D7") it goes to.
  from: string;
  to: string;
  colour: string;
  // The tiles it belongs to: it is lit with any of them.
  refs: string[];
  // The resistors on it, each with its value. Of two, the second goes from it to ground: from its end at the chip, or
  // from the one at the pin.
  by?: { ref: string; value: string }[];
  split?: 'chip' | 'pin';
}
// A row of the table for something the student didn't say they have.
export interface Extra {
  ref: string;
  name: string;
  rows: { label: string; at: string; colour: string }[];
}
export interface BenchOf {
  tiles: Tile[];
  cables: Cable[];
  extras: Extra[];
}

export const PLUS = 'var(--rail-plus)';
export const GROUND = 'var(--wire-black)';
const MOTOR = '#8d939a';
// The colours of the other wires in the build (scene/BoardScene.ts).
export const SIGNALS = ['#1d9e75', '#e8743b', '#7f77dd', '#e3b41f', '#3fa7d6'];

const refOf = (to: string): string => (to.includes('.') ? to.slice(0, to.indexOf('.')) : to);

// The colour of each place a signal goes to. One that has a colour keeps it, whatever comes or goes; a new one
// gets the colour used least, and none that its module has already while there is another.
export function colourSignals(result: Pick<ConnectResult, 'wires'>, was: Map<string, string>): void {
  const all = result.wires.map((g) => g.rows.filter((r) => r.is === 'signal').map((r) => r.to));
  const now = new Set(all.flat());
  for (const to of [...was.keys()]) if (!now.has(to)) was.delete(to);
  for (const mine of all) {
    for (const to of mine.filter((x) => !was.has(x))) {
      const used = [...was.values()];
      const here = mine.map((x) => was.get(x));
      const cost = (c: string) => used.filter((x) => x === c).length + (here.includes(c) ? 100 : 0);
      was.set(to, SIGNALS.reduce((best, c) => (cost(c) < cost(best) ? c : best)));
    }
  }
}
export const colourOf = (row: Pick<WireRow, 'is' | 'to'>, colours: ReadonlyMap<string, string>): string =>
  row.is === 'supply' ? PLUS : row.is === 'ground' ? GROUND : row.is === 'motor' ? MOTOR : (colours.get(row.to) ?? SIGNALS[0]);

export function benchOf(result: ConnectResult, colours: ReadonlyMap<string, string>): BenchOf {
  const tiles: Tile[] = result.wires.map((g) => ({ ref: g.ref, name: g.name, part: g.part, picture: g.part, chips: [], places: [] }));
  const tile = (ref: string) => tiles.find((t) => t.ref === ref);
  const extras: Extra[] = [];
  // The battery or the supply a wire goes to, once.
  const source = (row: WireRow, by: string): Tile => {
    const ref = refOf(row.to);
    let t = tile(ref);
    if (!t) {
      const value = result.added.find((p) => p.ref === ref)?.value;
      const volts = batteryVolts(value);
      t = { ref, name: ref === 'VM' ? '5 V supply' : 'Battery', ...(volts === undefined ? {} : { volts: `${volts} V`, picture: `battery ${value}` }), chips: [], places: [], by };
      tiles.push(t);
    }
    return t;
  };
  const values = new Map(result.added.map((p) => [p.ref, p.value ?? '']));
  const cables: Cable[] = [];
  const netOf = (pin: string) => result.circuit.nets.find((n) => n.pins.includes(pin));
  const ground = result.circuit.nets.find((n) => n.name === 'GND')?.pins.find((p) => p.startsWith('U1.'));
  for (const g of result.wires) {
    const mine = tile(g.ref)!;
    for (const row of g.rows) {
      const colour = colourOf(row, colours);
      const key = `${g.ref}.${row.pin}`;
      const to = refOf(row.to);
      let target = row.to;
      if (to !== 'U1') {
        const other = tile(to) && to !== 'VM' && !to.startsWith('BT') ? tile(to)! : source(row, g.ref);
        if (other.part) {
          // Two wires of a motor go to the two terminals that have one name.
          const label = row.at.replace(`${to} `, '');
          target = `${to}>${label}`;
          if (!other.places.some((c) => c.key === target)) other.places.push({ key: target, label, colour });
          mine.by ??= to;
        } else target = `${to}.+`;
      }
      // Two pins with one name that go to the same place are one line.
      if (mine.chips.some((c) => c.label === row.label && cables.some((x) => x.from === c.key && x.to === target))) continue;
      mine.chips.push({ key, label: row.label, colour });
      cables.push({ key: `${key}-${target}`, from: key, to: target, colour, refs: [g.ref, ...(to === 'U1' ? [] : [to])], ...(row.by ? { by: row.by.map((ref) => ({ ref, value: values.get(ref) ?? '' })) } : {}), ...(row.by?.[1] ? { split: netOf(key)?.pins.some((p) => p.startsWith(`${row.by![1]}.`)) ? ('chip' as const) : ('pin' as const) } : {}) });
    }
  }
  // A motor whose driver is still asked about is beside it already.
  for (const t of tiles) {
    const host = result.kept.pins[t.ref];
    if (host && tile(refOf(host))) t.by ??= refOf(host);
  }
  for (const t of tiles.filter((x) => !x.part)) {
    t.chips.push({ key: `${t.ref}.+`, label: '+', colour: PLUS }, { key: `${t.ref}.-`, label: '-', colour: GROUND });
    const users = cables.filter((c) => c.to === `${t.ref}.+`);
    if (ground) cables.push({ key: `${t.ref}.-`, from: `${t.ref}.-`, to: ground, colour: GROUND, refs: [t.ref, ...users.map((c) => c.refs[0])] });
    const labels = users.map((c) => `${c.refs[0]} ${tile(c.refs[0])!.chips.find((x) => x.key === c.from)!.label}`);
    extras.push({ ref: t.ref, name: [t.name, t.volts].filter(Boolean).join(', '), rows: [{ label: '+', at: labels.join(', '), colour: PLUS }, { label: '-', at: 'GND', colour: GROUND }] });
  }
  return { tiles, cables, extras };
}

// Which side of the board each tile is on: the one with less on it when it comes, and there it stays. One that
// goes with another is right under that.
export function sidesOf(tiles: Tile[], was: Map<string, 'left' | 'right'>, weigh: (t: Tile) => number): { left: Tile[]; right: Tile[] } {
  const own = tiles.filter((t) => !t.by || !tiles.some((x) => x.ref === t.by));
  const group = (t: Tile): Tile[] => [t, ...tiles.filter((x) => x.by === t.ref && x !== t).flatMap(group)];
  const sides = { left: [] as Tile[], right: [] as Tile[] };
  const heavy = (side: 'left' | 'right') => sides[side].reduce((n, t) => n + weigh(t), 0);
  for (const t of own.filter((x) => was.has(x.ref))) sides[was.get(t.ref)!].push(...group(t));
  for (const t of own.filter((x) => !was.has(x.ref))) {
    const side = heavy('right') <= heavy('left') ? 'right' : 'left';
    was.set(t.ref, side);
    sides[side].push(...group(t));
  }
  for (const ref of [...was.keys()]) if (!own.some((t) => t.ref === ref)) was.delete(ref);
  return sides;
}
