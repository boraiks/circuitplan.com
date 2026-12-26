// The colour each wire on the board is drawn in: a supply by its voltage, and any other as Connect showed it
// (connect/wire-colours.ts), or, for a schematic, one after the other.

import type { Placement } from '../../../core/src/place.ts';

// The red and the blue of the rails, for plus and minus, and a black wire.
export const PLUS = 0xd93b3b;
export const MINUS = 0x2f6fd6;
export const BLACK = 0x222428;
// None of them white: the board is.
const SIGNAL_WIRES = [0x1d9e75, 0xe8743b, 0x7f77dd, 0xe3b41f, 0x3fa7d6];

export const supplyColour = (volts: number): number => (volts > 0 ? PLUS : volts === 0 ? BLACK : MINUS);

// Red and black are said by name on the page, for they are lighter or darker in the dark theme.
const drawn = (css: string): number => (css.startsWith('#') ? parseInt(css.slice(1), 16) : css.includes('plus') ? PLUS : BLACK);

export function netColours(placement: Pick<Placement, 'supplies'>, known?: ReadonlyMap<string, string>): (net: string) => number {
  const signals = new Map<string, number>();
  return (net) => {
    const supply = placement.supplies.find((s) => s.net === net);
    if (supply) return supplyColour(supply.volts);
    const shown = known?.get(net);
    if (shown) return drawn(shown);
    if (!signals.has(net)) signals.set(net, SIGNAL_WIRES[signals.size % SIGNAL_WIRES.length]);
    return signals.get(net)!;
  };
}
