// The gates or op-amps inside a chip.

import type { CatalogEntry, CatalogPin } from './catalog.ts';
import { bare, barred, normCode } from './naming.ts';

const POWER = new Set(['supply', 'ground', 'negative-supply']);
export const isPower = (p: CatalogPin) => POWER.has(p.type);

// The pieces of a chip. One without numbered pieces (a single op-amp) is one piece.
export function unitsOf(entry: CatalogEntry): Map<number, CatalogPin[]> {
  const units = new Map<number, CatalogPin[]>();
  const single = !entry.pins.some((p) => p.unit !== undefined);
  for (const p of entry.pins) {
    if (isPower(p) || p.type === 'nc' || p.optional) continue;
    const unit = single ? 1 : p.unit;
    if (unit !== undefined) units.set(unit, [...(units.get(unit) ?? []), p]);
  }
  return units;
}

export const inputsOf = (entry: CatalogEntry) => (unitsOf(entry).get(1) ?? []).filter((p) => p.type === 'input').length;

// A pin's name without the number of its piece: "2CLK" is "CLK" on the second flip-flop, and
// "Q1'" is "Q'" on the first.
export function inUnit(p: CatalogPin): string {
  const name = normCode(p.name);
  if (p.unit === undefined) return name;
  const unit = String(p.unit);
  if (name.startsWith(unit)) return name.slice(unit.length);
  const back = new RegExp(`^(.+?)${unit}('?)$`).exec(name);
  return back ? back[1] + back[2] : name;
}

// What a pin of a flip-flop does, whatever its datasheet calls it. A flip-flop has so few pins
// that another name for one of them is clear: CLK is its clock, S its set and R its reset, as CP,
// SD and CD are on another maker's. "C" and "CL" are left out: clock or clear.
const ROLES: Record<string, string> = {
  CLK: 'clock', CK: 'clock', CP: 'clock', CLOCK: 'clock',
  S: 'set', SD: 'set', PR: 'set', PRE: 'set', PRESET: 'set', SET: 'set',
  R: 'reset', RD: 'reset', CD: 'reset', CLR: 'reset', CLEAR: 'reset', RESET: 'reset', RST: 'reset',
};
export const roleOf = (name: string): string | undefined => ROLES[bare(normCode(name))];

// One piece of a chip is a flip-flop when it has a clock.
export const isFlipFlop = (pins: CatalogPin[]): boolean => pins.some((p) => roleOf(inUnit(p)) === 'clock');

// The pin of one piece a label drawn on that piece names: by its name in the piece ("J", "Q'"),
// or on a flip-flop by what it does ("CLK" for CP').
export function pieceNamed(label: string, pins: CatalogPin[]): CatalogPin | undefined {
  const same = pins.find((p) => barred(inUnit(p)) === barred(normCode(label)));
  if (same || !isFlipFlop(pins)) return same;
  const role = roleOf(label);
  const hits = role ? pins.filter((p) => roleOf(inUnit(p)) === role) : [];
  return hits.length === 1 ? hits[0] : undefined;
}
