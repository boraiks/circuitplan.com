// The same pin on another piece of a chip: what IN A- is on op-amp A, IN B- is on op-amp B. Two
// reads, or a read and an answer, may use a chip's alike pieces in another order, and their wires
// only compare once each pin is taken for its twin.
//
// Chips mark the piece in a pin's name in many ways: a number in front or behind ("1IN+", "IN1+",
// "Q1'"), or a letter ("IN A-", "VOUTA", "Q1A"). Some don't mark it at all and name every pin
// apart (a CD4011's gates are A, B and J, then C, D and K): there a pin's twin is the pin of the
// same kind in the same place among those of its kind.

import type { CatalogEntry, CatalogPin } from './catalog.ts';
import { unitsOf } from './chip-units.ts';
import { normCode } from './naming.ts';

// What is left of a pin's name with its piece's mark taken out, each way a chip may mark it.
const WAYS: ((name: string, unit: number) => string)[] = [
  // The number, wherever it is: "1IN+", "IN1-", "OUT2".
  (name, unit) => normCode(name).replace(String(unit), ''),
  // The letter, standing alone or at the end before a sign: "IN A-", "OUT A", "VINA-", "Q1A".
  (name, unit) => normCode(name.toUpperCase().replace(new RegExp(`(?<![A-Z])${String.fromCharCode(64 + unit)}(?![A-Z])|${String.fromCharCode(64 + unit)}(?=[+-]?'?$)`), '')),
];

// Each pin of piece `from` paired with the pin that does the same on piece `to`, or nothing where
// the two pieces don't pair up one for one.
export function twinPins(entry: CatalogEntry, from: number, to: number): Map<string, CatalogPin> | undefined {
  const units = unitsOf(entry);
  const [a, b] = [units.get(from), units.get(to)];
  if (!a || !b || a.length !== b.length) return undefined;
  for (const way of WAYS) {
    const pairs = new Map<string, CatalogPin>();
    for (const p of a) {
      const hits = b.filter((q) => q.type === p.type && way(q.name, to) === way(p.name, from));
      if (hits.length !== 1) break;
      pairs.set(p.name, hits[0]);
    }
    if (pairs.size === a.length && new Set(pairs.values()).size === a.length) return pairs;
  }
  // Names that don't say: the pins of each kind in the order the chip numbers them.
  const byType = (pins: CatalogPin[]) => {
    const kinds = new Map<string, CatalogPin[]>();
    for (const p of [...pins].sort((x, y) => x.number - y.number)) kinds.set(p.type, [...(kinds.get(p.type) ?? []), p]);
    return kinds;
  };
  const [ka, kb] = [byType(a), byType(b)];
  if (ka.size !== kb.size || [...ka].some(([type, pins]) => kb.get(type)?.length !== pins.length)) return undefined;
  // Pins of one kind told apart only by their place are only twins where the piece is a gate whose
  // inputs may be swapped, or where there is one of that kind.
  const pairs = new Map<string, CatalogPin>();
  for (const [type, pins] of ka) {
    if (pins.length > 1 && !(type === 'input' && SWAPPABLE.has(entry.gate ?? ''))) return undefined;
    pins.forEach((p, i) => pairs.set(p.name, kb.get(type)![i]));
  }
  return pairs;
}

const SWAPPABLE = new Set(['and', 'or', 'nand', 'nor', 'xor', 'xnor', 'not', 'buffer']);

// The twin of one pin on piece `to`.
export const twinOf = (entry: CatalogEntry, pin: CatalogPin, to: number): CatalogPin | undefined => (pin.unit === undefined ? undefined : twinPins(entry, pin.unit, to)?.get(pin.name));
