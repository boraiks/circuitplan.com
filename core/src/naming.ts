// How references, part numbers and pin labels printed on schematics are compared with names
// in the catalog.

import type { Catalog, CatalogEntry, CatalogPin } from './catalog.ts';

export const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
export const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
export const normRef = (v: unknown) => text(v).toUpperCase().replace(/\s+/g, '');
// "-" at the end is part of the name ("IN-", "V-"); anywhere else it only separates.
export const normCode = (v: string) =>
  v
    .replace(/[µμ]/g, 'u')
    .replace(/[\u2212\u2013]/g, '-')
    .toUpperCase()
    .replace(/[\s_]|-(?!$)/g, '');
// The point of "2.5 V" must not turn it into 25 V.
export const normNet = (v: string) =>
  v
    .replace(/[\u2212\u2013]/g, '-')
    .toUpperCase()
    .replace(/(\d)\.(\d)/g, '$1_$2')
    .replace(/[^A-Z0-9_+-]/g, '');

// A chip label matches a catalog pin name when they are the same ignoring case, or when one
// is the other cut short ("THR" for "THRES", "DIS" for "DISCH").
export function labelMatches(label: string, name: string): boolean {
  const a = normCode(label);
  const b = normCode(name);
  if (a === b) return true;
  return Math.min(a.length, b.length) >= 3 && (a.startsWith(b) || b.startsWith(a));
}

// Short names that schematics and simulators print for a pin. Only used beside a printed pin
// number, to tell that the label agrees with it. They never decide which pin is meant.
const SHORT_NAMES: Record<string, readonly string[]> = {
  VCC: ['VDD', 'V+'],
  GND: ['VSS', '0V'],
  'V+': ['VCC', 'VCC+', 'VDD'],
  'V-': ['VEE', 'VCC-', 'VSS', 'GND'],
  'VCC+': ['V+', 'VCC', 'VDD'],
  'VCC-': ['V-', 'VEE', 'VSS', 'GND'],
  OUT: ['Q'],
  RESET: ['R', 'RST', 'MR'],
  CONT: ['CV', 'CTRL', 'CTL'],
  TRIG: ['TR', 'TRG'],
  THRES: ['TH'],
  DISCH: ['DC'],
};
export const labelAgrees = (label: string, pin: CatalogPin) => labelNames(label, pin) || !!SHORT_NAMES[pin.name]?.includes(normCode(label));

// A bare "+" or "-" inside an op-amp symbol marks its inputs, never its supply pins.
export function labelNames(label: string, pin: CatalogPin): boolean {
  const sign = normCode(label);
  if (sign === '+' || sign === '-') return pin.type === 'input' && pin.name.endsWith(sign);
  return labelMatches(label, pin.name);
}

// The printed part number to a catalog entry: exact, one of the names it is also printed
// as ("7400" -> "SN74LS00N"), or the catalog part with only a package suffix more
// ("NE555" -> "NE555P"). Two or more candidates means no match.
export function matchPart(printed: string, catalog: Catalog): { entry?: CatalogEntry; widened: boolean } {
  const p = normCode(printed);
  if (!p) return { widened: false };
  const entries = catalog.entries();
  const exact = entries.find((e) => normCode(e.id) === p || normCode(e.partNumber) === p);
  if (exact) return { entry: exact, widened: false };
  const named = entries.find((e) => e.printedAs?.some((n) => normCode(n) === p));
  if (named) return { entry: named, widened: true };
  const near = entries.filter((e) => {
    const n = normCode(e.partNumber);
    return n.startsWith(p) && /^[A-Z]{1,3}$/.test(n.slice(p.length));
  });
  return near.length === 1 ? { entry: near[0], widened: true } : { widened: false };
}

// "U1", "U1 and U2", "U1, U2 and U3".
export const listed = (items: string[]) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);
