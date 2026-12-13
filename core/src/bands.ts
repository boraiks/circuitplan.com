// Four-band resistor colour code (two digits, multiplier, tolerance), IEC 60062.

export const BAND_COLORS = ['black', 'brown', 'red', 'orange', 'yellow', 'green', 'blue', 'violet', 'grey', 'white'] as const;
export type BandColor = (typeof BAND_COLORS)[number] | 'gold' | 'silver';

// Bands for a resistance in ohms, assuming the common 5 % (gold) tolerance band.
// Values are rounded to two significant digits, which is what a four-band resistor can show.
export function resistorBands(ohms: number): BandColor[] | undefined {
  if (!(ohms > 0) || !Number.isFinite(ohms)) return undefined;
  let exp = Math.floor(Math.log10(ohms)) - 1;
  let digits = Math.round(ohms / 10 ** exp);
  if (digits >= 100) {
    digits = Math.round(digits / 10);
    exp += 1;
  }
  if (exp < -2 || exp > 9) return undefined;
  const multiplier: BandColor = exp === -1 ? 'gold' : exp === -2 ? 'silver' : BAND_COLORS[exp];
  return [BAND_COLORS[Math.floor(digits / 10)], BAND_COLORS[digits % 10], multiplier, 'gold'];
}

// What each colour stands for as a digit, and as a multiplier (gold 0.1, silver 0.01).
const BAND_DIGIT: Record<string, number> = { ...Object.fromEntries(BAND_COLORS.map((c, i) => [c, i])), gray: 8, purple: 7, gold: -1, silver: -2 };

// The value a resistor's colour bands spell, as a value is written: "brown, black, orange" is
// "10k". Three bands are two digits and a multiplier, four have a tolerance band after them, and
// five have three digits. Undefined unless every word is a colour.
export function bandsValue(text: string): string | undefined {
  const words = text.toLowerCase().split(/[^a-z]+/).filter(Boolean);
  if (words.length < 3 || words.length > 5 || words.some((w) => !(w in BAND_DIGIT))) return undefined;
  const bands = words.map((w) => BAND_DIGIT[w]).slice(0, words.length === 3 ? 3 : words.length - 1);
  const digits = bands.slice(0, -1);
  if (digits.some((d) => d < 0)) return undefined;
  const ohms = Number((Number(digits.join('')) * 10 ** bands.at(-1)!).toPrecision(3));
  return ohms >= 1e6 ? `${ohms / 1e6}M` : ohms >= 1e3 ? `${ohms / 1e3}k` : String(ohms);
}
