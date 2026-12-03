// The gates or op-amps inside a chip.

import type { CatalogEntry, CatalogPin } from './catalog.ts';
import { normCode } from './naming.ts';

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

// A pin's name without the number of its piece: "2CLK" is "CLK" on the second flip-flop.
export const inUnit = (p: CatalogPin) => normCode(p.unit !== undefined && p.name.startsWith(String(p.unit)) ? p.name.slice(String(p.unit).length) : p.name);
