// Reads component values the way they are written on schematics:
// "470", "4k7", "4.7k", "1M", "2R2", "10u", "10µF", "100n", "22pF", "470Ω", "1mH".
// Returns the value in base units (ohms, farads or henries), or undefined if it can't be read.

const MULTIPLIERS: Record<string, number> = {
  p: 1e-12,
  n: 1e-9,
  u: 1e-6,
  'µ': 1e-6,
  'μ': 1e-6,
  m: 1e-3,
  R: 1,
  r: 1,
  k: 1e3,
  K: 1e3,
  M: 1e6,
  G: 1e9,
};

const trim3 = (n: number) => String(Number(n.toPrecision(3)));

// "1 kΩ", "470 Ω", "4.7 MΩ"
export function formatOhms(ohms: number): string {
  if (ohms >= 1e6) return `${trim3(ohms / 1e6)} MΩ`;
  if (ohms >= 1e3) return `${trim3(ohms / 1e3)} kΩ`;
  return `${trim3(ohms)} Ω`;
}

// "10 µF", "100 nF", "22 pF"
export function formatFarads(f: number): string {
  if (f >= 1e-6) return `${trim3(f * 1e6)} µF`;
  if (f >= 1e-9) return `${trim3(f * 1e9)} nF`;
  return `${trim3(f * 1e12)} pF`;
}

// "100 µH", "10 mH", "1 H"
export function formatHenries(h: number): string {
  if (h >= 1) return `${trim3(h)} H`;
  if (h >= 1e-3) return `${trim3(h * 1e3)} mH`;
  return `${trim3(h * 1e6)} µH`;
}

// A capacitor's voltage rating written after its value: "10uF 16V", "100u/25V", "470µF,35V", or
// straight after the unit, "10uF16V". The rating is no part of the value.
const RATED = /^\s*(.*\S)\s*[\s,/]\s*\d+(?:[.,]\d+)?\s*V(?:DC)?\s*$/i;
const RATED_JOINED = /^\s*(.*[a-zµμ])\d+(?:[.,]\d+)?\s*V(?:DC)?\s*$/i;

// A capacitor written the old American way: MF or MFD for microfarads, MMF or MMFD for picofarads,
// and a bare M for MF, since no capacitor is megafarads. "22M" is 22u. A small m stays milli.
// A voltage rating after the value is left out.
export function capacitorValue(text: string): string {
  const rated = RATED.exec(text) ?? RATED_JOINED.exec(text);
  const value = rated && /\d/.test(rated[1]) ? rated[1] : text;
  const m = /^\s*(\d+(?:[.,]\d+)?|[.,]\d+)\s*(MMFD|MMF|MFD|MF|M)\s*$/i.exec(value);
  if (!m || m[2] === 'm') return value;
  return `${m[1]}${/^MM/i.test(m[2]) ? 'p' : 'u'}`;
}

// A value that a part of this kind can have: a 22M capacitor can't be, a 22M resistor can. A
// capacitor's value without its unit says nothing either way.
const PLAUSIBLE: Partial<Record<string, [number, number]>> = {
  resistor: [0.01, 1e9],
  capacitor: [1e-13, 100],
  'capacitor-polarized': [1e-8, 100],
  inductor: [1e-9, 100],
};
export function plausibleValue(kind: string, value: string): boolean {
  const range = PLAUSIBLE[kind];
  const v = kind === 'capacitor' || kind === 'capacitor-polarized' ? capacitance(value) : parseValue(value);
  return !range || v === undefined || (v >= range[0] && v <= range[1]);
}

// A number with no letter for its unit: "0.1", ".01", "100".
export const withoutUnit = (text: string): boolean => /^(\d+(?:\.\d+)?|\.\d+)$/.test(text.trim().replace(/\s+/g, '').replace(DECIMAL_COMMA, '$1.$2'));

// A capacitor's value in farads. A number without its unit ("0.1", "100") is µF on one schematic
// and pF on another, so it is not taken for farads: undefined, as for a value that can't be read.
export const capacitance = (value: string | undefined): number | undefined => (!value || withoutUnit(value) ? undefined : parseValue(value));

// "4,7k": a comma for the decimal point, as much of Europe writes it. "1,000" is left alone: it
// may be a thousand.
export const DECIMAL_COMMA = /^(\d+),(\d{1,2})(?!\d)/;

export function parseValue(text: string): number | undefined {
  let s = text.trim().replace(/\s+/g, '').replace(DECIMAL_COMMA, '$1.$2');
  s = s.replace(/(ohms?|Ω|F|H)$/i, '');
  if (s === '') return undefined;

  // "4k7" style: the multiplier letter stands where the decimal point would be.
  const infix = /^(\d+)([pnuµμmRrkKMG])(\d+)$/.exec(s);
  if (infix) {
    const [, whole, letter, frac] = infix;
    return Number(`${whole}.${frac}`) * MULTIPLIERS[letter];
  }

  // ".01uF": American schematics leave out the 0 before the point.
  const plain = /^(\d+(?:\.\d+)?|\.\d+)([pnuµμmRrkKMG])?$/.exec(s);
  if (!plain) return undefined;
  const [, num, letter] = plain;
  return Number(num) * (letter ? MULTIPLIERS[letter] : 1);
}
