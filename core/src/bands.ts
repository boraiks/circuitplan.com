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
