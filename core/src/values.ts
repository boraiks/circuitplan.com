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

export function parseValue(text: string): number | undefined {
  let s = text.trim().replace(/\s+/g, '');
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
