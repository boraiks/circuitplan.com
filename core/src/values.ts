// Reads component values the way they are written on schematics:
// "470", "4k7", "4.7k", "1M", "2R2", "10E", "1meg", "10u", "10µF", "100n", "22pF", "470Ω", "1mH".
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
  E: 1,
  k: 1e3,
  K: 1e3,
  M: 1e6,
  G: 1e9,
  // Written in capitals, as some drawings print every value: "22U", "20P". M stays mega. A capital
  // N is not read: where it was seen, it was a µ read wrong ("100NF" for 100µF), and 1N4148 and
  // 2N2222 are part numbers.
  U: 1e-6,
  P: 1e-12,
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
// and a bare M for MF, since no capacitor is megafarads. "22M" is 22u. A small m stays milli. PF
// in capitals is picofarads, and KPF a thousand of them: "1KPF" is 1n.
// A voltage rating after the value is left out.
export function capacitorValue(text: string): string {
  const rated = RATED.exec(text) ?? RATED_JOINED.exec(text);
  const value = rated && /\d/.test(rated[1]) ? rated[1] : text;
  const m = /^\s*(\d+(?:[.,]\d+)?|[.,]\d+)\s*(MMFD|MMF|MFD|MF|M|KPF|PF)\s*$/i.exec(value);
  if (!m || m[2] === 'm') return value;
  return `${m[1]}${/^MM|^PF/i.test(m[2]) ? 'p' : /^KPF/i.test(m[2]) ? 'n' : 'u'}`;
}

// A resistor's power rating written after its value: "100R 1W", "470Ω 1/4W", "1k/0.5W". The
// rating is no part of the value.
const WATTS = /^\s*(.*?\S)\s*[\s,/]\s*(?:\d+\/\d+|\d+(?:[.,]\d+)?)\s*W\s*$/i;
export function resistorValue(text: string): string {
  const rated = WATTS.exec(text);
  return rated && /\d/.test(rated[1]) ? rated[1] : text;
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

// Resistors are made in the values of the E24 and E96 series: 4.7k and 4.75k, never 420. True for
// a resistor value in them, and for anything that isn't a resistor or can't be read.
const E24 = [1, 1.1, 1.2, 1.3, 1.5, 1.6, 1.8, 2, 2.2, 2.4, 2.7, 3, 3.3, 3.6, 3.9, 4.3, 4.7, 5.1, 5.6, 6.2, 6.8, 7.5, 8.2, 9.1];
const SERIES = [...E24, ...Array.from({ length: 96 }, (_, i) => Math.round(10 ** (i / 96) * 100) / 100)];
export function onSeries(kind: string, value: string): boolean {
  const v = kind === 'resistor' ? parseValue(value) : undefined;
  if (!v || v <= 0) return true;
  const m = v / 10 ** Math.floor(Math.log10(v) + 1e-9);
  return SERIES.some((s) => Math.abs(m - s) <= 0.001 * s);
}

// The value a capacitor more likely has where the one read is unusual for it: an electrolytic in
// nanofarads or picofarads, or any capacitor in millifarads, is taken for microfarads ("470n" ->
// "470u", "4m7" -> "4u7"), as a handwritten µ is read as n or m. Undefined where the value is usual.
export function usualCapacitance(kind: string, value: string): string | undefined {
  const odd = kind === 'capacitor-polarized' ? 'pnm' : kind === 'capacitor' ? 'm' : '';
  const m = /^(\d+(?:\.\d+)?|\.\d+)([pnm])(\d*)$/.exec(value.trim());
  if (!m || !odd.includes(m[2]) || parseValue(value) === undefined) return undefined;
  return `${m[1]}u${m[3]}`;
}

// A number with no letter for its unit: "0.1", ".01", "100".
export const withoutUnit = (text: string): boolean => /^(\d+(?:\.\d+)?|\.\d+)$/.test(text.trim().replace(/\s+/g, '').replace(DECIMAL_COMMA, '$1.$2'));

// A capacitor's value in farads. A number without its unit ("0.1", "100") is µF on one schematic
// and pF on another, so it is not taken for farads: undefined, as for a value that can't be read.
export const capacitance = (value: string | undefined): number | undefined => (!value || withoutUnit(value) ? undefined : parseValue(value));

// A resistor's, capacitor's or inductor's value as a SPICE simulator reads it, where case doesn't
// matter: M and m are milli and MEG is mega, F is femto, and a unit after the letter is left out
// (10uF, 1kohm). A value CircuitPlan reads the same way stays as written, but for MEG; any other
// is written with the letters CircuitPlan reads: 10M as 10m, 1MEG as 1M, 1e-6 as 1u. A number without a
// letter stays as it is. Undefined for anything that isn't a number.
const SPICE_SCALE: Record<string, number> = { t: 1e12, g: 1e9, meg: 1e6, k: 1e3, '': 1, m: 1e-3, u: 1e-6, µ: 1e-6, μ: 1e-6, n: 1e-9, p: 1e-12, f: 1e-15 };
const WRITTEN: [number, string][] = [
  [1e9, 'G'],
  [1e6, 'M'],
  [1e3, 'k'],
  [1, ''],
  [1e-3, 'm'],
  [1e-6, 'u'],
  [1e-9, 'n'],
  [1e-12, 'p'],
];
export function spiceValue(text: string): string | undefined {
  const s = text.trim();
  // LTspice also reads 4k7 as 4.7k.
  const infix = /^(\d+)(meg|[tgkmuµμnpfr])(\d{1,3})([a-zΩ]*)$/i.exec(s);
  const plain = /^([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)(meg|[tgkmuµμnpf])?([a-zΩ]*)$/i.exec(s);
  const [num, scale] = infix ? [`${infix[1]}.${infix[3]}`, infix[2].toLowerCase() === 'r' ? '' : infix[2]] : plain ? [plain[1], plain[2] ?? ''] : [];
  if (num === undefined) return undefined;
  if (plain && !scale && !/e/i.test(num)) return num;
  const v = Number(num) * SPICE_SCALE[scale!.toLowerCase()];
  if (!Number.isFinite(v)) return undefined;
  const ours = scale!.toLowerCase() === 'meg' || /^[UP]$/.test(scale!) ? undefined : parseValue(s);
  if (ours !== undefined && Math.abs(ours - v) <= 1e-9 * Math.abs(v)) return s;
  if (v === 0) return '0';
  const [size, letter] = WRITTEN.find(([n]) => Math.abs(v) >= n * 0.9999999) ?? WRITTEN.at(-1)!;
  return `${Number((v / size).toPrecision(6))}${letter}`;
}

// "4,7k": a comma for the decimal point, as much of Europe writes it. "1,000" is left alone: it
// may be a thousand.
export const DECIMAL_COMMA = /^(\d+),(\d{1,2})(?!\d)/;

// The unit after a value: "Ω" (either sign for it), "kohm", "F", "H".
export const UNIT = /(ohms?|[Ω\u2126]|F|H)$/i;

export function parseValue(text: string): number | undefined {
  let s = text.trim().replace(/\s+/g, '').replace(DECIMAL_COMMA, '$1.$2');
  s = s.replace(UNIT, '');
  if (s === '') return undefined;

  // "1meg": mega, as SPICE writes it.
  const meg = /^(\d+(?:\.\d+)?|\.\d+)meg$/i.exec(s);
  if (meg) return Number(meg[1]) * 1e6;

  // "4k7" style: the multiplier letter stands where the decimal point would be. E stands for ohms
  // as R does: "10E", "4E7". A capital U or P only with one digit after it ("2U2", "4P7").
  const infix = /^(\d+)([pnuµμmRrEkKMG])(\d+)$/.exec(s) ?? /^(\d+)([UP])(\d)$/.exec(s);
  if (infix) {
    const [, whole, letter, frac] = infix;
    return Number(`${whole}.${frac}`) * MULTIPLIERS[letter];
  }

  // ".01uF": American schematics leave out the 0 before the point.
  const plain = /^(\d+(?:\.\d+)?|\.\d+)([pnuµμmRrEkKMGUP])?$/.exec(s);
  if (!plain) return undefined;
  const [, num, letter] = plain;
  return Number(num) * (letter ? MULTIPLIERS[letter] : 1);
}
