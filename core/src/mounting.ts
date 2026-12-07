// How each kind of two-legged part sits on the board.
//
// spans: allowed distances between the two legs, in hole pitches.
// axial parts (resistors, diodes) lie flat along a row or across the channel, and their
// bodies cover the holes between the legs. radial parts (LEDs, capacitors) stand up with
// their legs close together.
//
// These are conservative defaults for common through-hole parts, chosen so a student can
// bend and insert the part without forcing it. They are not datasheet values.

import type { PartKind } from './circuit.ts';

export interface Mount {
  style: 'axial' | 'radial';
  spans: readonly number[];
  preferred: number;
}

export const MOUNTS: Partial<Record<PartKind, Mount>> = {
  resistor: { style: 'axial', spans: [3, 4, 5, 6], preferred: 4 },
  diode: { style: 'axial', spans: [3, 4, 5, 6], preferred: 4 },
  zener: { style: 'axial', spans: [3, 4, 5, 6], preferred: 4 },
  diac: { style: 'axial', spans: [3, 4, 5, 6], preferred: 4 },
  inductor: { style: 'axial', spans: [4, 5, 6], preferred: 4 },
  capacitor: { style: 'radial', spans: [1, 2], preferred: 1 },
  'capacitor-polarized': { style: 'radial', spans: [1], preferred: 1 },
  led: { style: 'radial', spans: [1], preferred: 1 },
  photoresistor: { style: 'radial', spans: [1, 2], preferred: 1 },
  thermistor: { style: 'radial', spans: [1, 2], preferred: 1 },
  photodiode: { style: 'radial', spans: [1], preferred: 1 },
  phototransistor: { style: 'radial', spans: [1], preferred: 1 },
  // Its two pins are 2.54 mm apart (Same Sky CMA-4544PF-W).
  microphone: { style: 'radial', spans: [1], preferred: 1 },
  // A small bulb on two wire legs, which bend to the next hole or the one after.
  lamp: { style: 'radial', spans: [1, 2], preferred: 1 },
};

// Natural order for refs, so R2 comes before R10.
export function compareRefs(a: string, b: string): number {
  const pa = /^([A-Za-z]*)(\d*)(.*)$/.exec(a)!;
  const pb = /^([A-Za-z]*)(\d*)(.*)$/.exec(b)!;
  if (pa[1] !== pb[1]) return pa[1] < pb[1] ? -1 : 1;
  const na = pa[2] === '' ? -1 : Number(pa[2]);
  const nb = pb[2] === '' ? -1 : Number(pb[2]);
  if (na !== nb) return na - nb;
  return pa[3] < pb[3] ? -1 : pa[3] > pb[3] ? 1 : 0;
}
