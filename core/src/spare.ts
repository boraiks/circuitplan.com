// The spare gates of a CMOS chip. A CMOS input (the 4000 series, 74HC and its kin) draws no
// current, so one left open floats: its gate switches at random, which can upset the gates in use
// and warm the chip. On the board the inputs of a gate nothing is wired to go to the chip's own
// ground. Only on the board: the schematic stays as it was drawn, and a TTL chip (74LS) is left
// alone, its open inputs read as high.

import type { Catalog, CatalogEntry, CatalogPin } from './catalog.ts';
import type { Circuit } from './circuit.ts';

const CMOS = [/^(?:CD|HEF|HCF|MC1|TC)4\d{3}/, /74(?:HC|HCT|AC|ACT|AHC|AHCT|VHC|LV|LVC|ALVC)\d/];
export const isCmos = (entry: CatalogEntry): boolean => CMOS.some((r) => r.test(entry.partNumber));

export interface SpareInputs {
  ref: string;
  pins: CatalogPin[];
  // The wire the chip's ground pin is on.
  ground: string;
}

// For each CMOS chip, the inputs of its gates that nothing is wired to, and its ground. A chip whose
// ground isn't wired has none here: the checks say so already.
export function spareInputs(c: Circuit, catalog: Catalog): SpareInputs[] {
  const named = new Set(c.terminals?.map((t) => t.pin));
  const wired = (pin: string) => named.has(pin) || c.nets.some((n) => n.pins.includes(pin));
  return c.parts.flatMap((part) => {
    const entry = part.part ? catalog.entry(part.part) : undefined;
    if (part.kind !== 'ic' || !entry || !isCmos(entry)) return [];
    const pin = (p: CatalogPin) => `${part.ref}.${p.name}`;
    const groundPin = entry.pins.find((p) => p.type === 'ground');
    const ground = groundPin && c.nets.find((n) => n.pins.includes(pin(groundPin)));
    if (!ground) return [];
    const units = new Set(entry.pins.flatMap((p) => (p.unit === undefined ? [] : [p.unit])));
    const pins = [...units]
      .filter((unit) => !entry.pins.some((p) => p.unit === unit && wired(pin(p))))
      .flatMap((unit) => entry.pins.filter((p) => p.unit === unit && p.type === 'input'));
    return pins.length ? [{ ref: part.ref, pins, ground: ground.name }] : [];
  });
}

// The circuit as it goes on the board, with those inputs on the ground wire.
export function withSpareTied(c: Circuit, catalog: Catalog): Circuit {
  const spare = spareInputs(c, catalog);
  if (!spare.length) return c;
  const add = new Map<string, string[]>();
  for (const { ref, pins, ground } of spare) add.set(ground, [...(add.get(ground) ?? []), ...pins.map((p) => `${ref}.${p.name}`)]);
  return { ...c, nets: c.nets.map((n) => (add.has(n.name) ? { ...n, pins: [...n.pins, ...add.get(n.name)!] } : n)) };
}
