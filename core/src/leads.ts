// Where the supply's leads go into the rails of a finished board. Any hole of the right rail does,
// so this picks one that is easy to see and to reach: past the end of the circuit, with two leads
// in the same pair of rails a few holes apart.

import { boxOf } from './beside.ts';
import { nearBreak, railColumn, railColumns, railHalf, railHole, railSide } from './board.ts';
import type { Half, Point, RailHole, RailName } from './board.ts';
import type { Placement, SupplyLead } from './place.ts';

// One lead of the supply: what it carries ("+9 V", "GND") and the hole it goes into. The leads of a
// bench supply end in clips, which hold a short wire in that hole; those of a battery are thin
// wires that go into it themselves.
export interface LeadEnd {
  label: string;
  clip: boolean;
  volts: number;
  at: RailHole;
}

// How far past the last column in use the first lead stands, and how far past that one the next:
// room for what is written beside each.
const PAST = 1;
const APART = 3;

// The columns where a lead into that rail reaches the circuit: on a long board the rail can stop
// halfway, so if no wire joins its halves, only those on the side where its wires are.
export function reachOf(placement: Placement, rail: RailName): (col: number) => boolean {
  const ends = placement.jumpers.flatMap((j) => [j.from, j.to]).flatMap((p) => (p.kind === 'rail' && p.rail === rail ? [p.col] : []));
  const { board } = placement;
  const sides = new Set(ends.map((c) => railSide(board, c)));
  return (col) => !board.splitRails || (!nearBreak(board, col) && (sides.size !== 1 || sides.has(railSide(board, col))));
}

const label = (volts: number): string => (volts === 0 ? 'GND' : `${volts > 0 ? '+' : ''}${volts} V`);

export function leadEnds(placement: Placement, bench: readonly SupplyLead[], battery: readonly SupplyLead[] = []): LeadEnd[] {
  const supplies = [...bench, ...battery];
  const columns = railColumns(placement.board);
  // The columns in use, and those with a wire in either rail of a half: a lead passes over the
  // rail nearer the edge on its way out.
  const used: number[] = [];
  const wired: Record<Half, number[]> = { top: [], bottom: [] };
  const note = (p: Point) => {
    if (p.kind === 'hole') used.push(p.col);
    if (p.kind === 'rail') {
      used.push(railColumn(placement.board, p.col));
      wired[railHalf(p.rail)].push(railColumn(placement.board, p.col));
    }
  };
  for (const j of placement.jumpers) [j.from, j.to].forEach(note);
  for (const part of placement.parts) part.legs.forEach((l) => note(l.hole));
  for (const ic of placement.ics) ic.pins.forEach((p) => note(p.hole));
  const next = Math.max(0, ...used) + PAST;
  // A lead goes out over the edge of the breadboard, where a module may lie.
  const modules = placement.beside.filter((b) => b.lies.side !== 'left').map((b) => ({ half: b.lies.side === 'above' ? 'top' : 'bottom', box: boxOf(b.package, b.lies) }));
  const clear = (half: Half) => (col: number) => !modules.some((m) => m.half === half && col > m.box.minX - PAST && col < m.box.maxX + PAST);
  const reach = new Map(supplies.map((s) => [s.rail, reachOf(placement, s.rail)]));

  // The columns of the leads in one half: the first free one past the circuit, then one every APART.
  // Where the board ends before that, the same a little further back, as far from its wires as it
  // goes, so that the leads stay side by side.
  const columnsFor = (half: Half, leads: SupplyLead[]): number[] => {
    const free = columns.filter((c) => !wired[half].includes(c));
    const feeds = (c: number, n: number) => !leads[n] || reach.get(leads[n].rail)!(c);
    const rows = free.filter((c) => feeds(c, 0)).flatMap((first) => {
      const row = [first];
      while (row.length < leads.length) {
        const c = free.find((x) => x >= row[row.length - 1] + APART && feeds(x, row.length));
        if (c === undefined) return [];
        row.push(c);
      }
      return [row];
    });
    const open = rows.filter((row) => row.every(clear(half)));
    const room = (row: number[]) => Math.min(...row.flatMap((c) => wired[half].map((w) => Math.abs(w - c))), columns.length);
    return open.find((row) => row[0] >= next) ?? rows.find((row) => row[0] >= next) ?? rows.reduce((a, b) => (room(b) >= room(a) ? b : a), free.slice(0, leads.length));
  };

  // Plus, then ground, then minus, from left to right.
  const inOrder = [...supplies].sort((a, b) => Number(b.volts > 0) - Number(a.volts > 0) || b.volts - a.volts);
  const halves: Record<Half, SupplyLead[]> = { top: [], bottom: [] };
  for (const s of inOrder) halves[railHalf(s.rail)].push(s);
  const at = { top: columnsFor('top', halves.top), bottom: columnsFor('bottom', halves.bottom) };
  return inOrder.map((s) => {
    const half = railHalf(s.rail);
    return { label: label(s.volts), clip: bench.includes(s), volts: s.volts, at: railHole(s.rail, at[half][halves[half].indexOf(s)]) };
  });
}
