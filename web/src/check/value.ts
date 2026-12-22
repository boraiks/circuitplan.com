// What a value typed for a part means, and whether a part like it can have it: 1m for a resistor is
// a thousandth of an ohm, which no one means.

import type { CatalogEntry } from '../../../core/src/catalog.ts';
import type { PartKind } from '../../../core/src/circuit.ts';
import { capacitorValue, parseValue, plausibleValue } from '../../../core/src/values.ts';

// "5", "+5 V", "-12v", "3,3" to volts.
export function parseVolts(text: string): number | undefined {
  const m = /^([+-]?\d+(?:[.,]\d+)?)\s*v?$/i.exec(text.trim().replace('\u2212', '-'));
  const volts = m ? Number(m[1].replace(',', '.')) : NaN;
  return Number.isFinite(volts) && Math.abs(volts) <= 60 ? volts : undefined;
}

// What a chip runs from, typed: "9" is a plus voltage, "\u00b112", "+-12" or "+/-12" plus and minus.
export function parsePower(text: string): { volts: number; both: boolean } | undefined {
  const both = /^\s*(?:\u00b1|\+\s*\/?\s*[-\u2212])/.exec(text);
  const volts = parseVolts(both ? text.slice(both[0].length) : text);
  return volts ? { volts: Math.abs(volts), both: !!both } : undefined;
}

// What its value is counted in, as plausibleValue knows it: a potentiometer and a thermistor are
// resistors in this.
function measured(kind: PartKind, entry?: CatalogEntry): PartKind | undefined {
  if (kind === 'resistor' || kind === 'thermistor' || (kind === 'ic' && entry?.family === 'potentiometer')) return 'resistor';
  return kind === 'capacitor' || kind === 'capacitor-polarized' || kind === 'inductor' ? kind : undefined;
}

// The value most likely meant, when the one typed can't be right: M for m, or u for an old
// capacitor's M or MF.
export function meantValue(kind: PartKind, value: string, entry?: CatalogEntry): string | undefined {
  const as = measured(kind, entry);
  const v = value.trim();
  if (!as || plausibleValue(as, v) || parseValue(v) === undefined) return undefined;
  const fixed = as === 'resistor' ? v.replace('m', 'M') : as === 'inductor' ? v.replace('M', 'm') : capacitorValue(v);
  return fixed !== v && plausibleValue(as, fixed) ? fixed : undefined;
}

const UNIT: Record<string, string> = { resistor: 'ohms', capacitor: 'farads', 'capacitor-polarized': 'farads', inductor: 'henries' };
const NAME: Record<string, string> = { resistor: 'a resistor', capacitor: 'a capacitor', 'capacitor-polarized': 'a capacitor', inductor: 'an inductor' };
const PREFIX: Record<string, string> = { p: 'pico', n: 'nano', u: 'micro', m: 'milli', k: 'kilo', K: 'kilo', M: 'mega', G: 'giga' };

// What is wrong with a value, if anything.
export function valueProblem(kind: PartKind, value: string, entry?: CatalogEntry): string | undefined {
  if (kind === 'battery' || kind === 'lamp') {
    if (!value.trim()) return kind === 'battery' ? 'Enter the voltage written on your battery.' : undefined;
    return (parseVolts(value) ?? 0) > 0 ? undefined : 'Try a voltage like 9V, 4.5V or 1.5V.';
  }
  if (!value.trim()) return 'Enter a value first.';
  if (kind === 'led' || kind === 'zener' || (kind === 'ic' && entry?.family !== 'potentiometer')) return undefined;
  const example = kind === 'inductor' ? 'Try a value like 100u, 1m or 10m.' : kind === 'capacitor' || kind === 'capacitor-polarized' ? 'Try a value like 100n, 10u or 22p.' : 'Try a value like 470, 4k7 or 1M.';
  if (parseValue(value) === undefined) return example;
  const as = measured(kind, entry);
  if (!as || plausibleValue(as, value)) return undefined;
  // Said in the unit of the part, by the letter that makes it too big or too small: 1m means milliohms.
  const v = value.trim();
  const letter = /[pnumkKMG]/.exec(v.replace(/(ohms?|F|H)$/i, ''))?.[0];
  const means = letter ? `${v} means ${PREFIX[letter]}${UNIT[as]}` : `${v} ${UNIT[as]} is`;
  const far = `far too ${(parseValue(v) ?? 0) > 1 ? 'big' : 'small'} for ${NAME[as]}`;
  const meant = meantValue(kind, v, entry);
  return `${letter ? `${means}, ${far}` : `${means} ${far}`}. ${meant ? `Did you mean ${meant}?` : example}`;
}
