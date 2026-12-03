// One picture often holds several circuits: the same lab drawn twice, or one drawing per
// question. Parts that share nothing but supplies belong to different circuits.

import type { Circuit } from './circuit.ts';
import { removePart } from './edit.ts';
import { compareRefs } from './mounting.ts';

// Fewer parts than this are an extra of a circuit (a capacitor across the supply, a power
// light), not a circuit of their own.
const ENOUGH_PARTS = 4;

// The separate circuits in the picture, as lists of references. One list, or none, means
// there is nothing to choose.
export function circuitsIn(c: Circuit): string[][] {
  const supply = new Set(c.supplies.map((s) => s.net));
  const group = new Map(c.parts.map((p) => [p.ref, p.ref]));
  const find = (ref: string): string => {
    const up = group.get(ref)!;
    return up === ref ? ref : find(up);
  };
  for (const net of c.nets) {
    if (supply.has(net.name)) continue;
    const refs = net.pins.map((p) => p.slice(0, p.indexOf('.'))).filter((r) => group.has(r));
    for (const r of refs.slice(1)) group.set(find(r), find(refs[0]));
  }
  const sets = new Map<string, string[]>();
  for (const p of c.parts) sets.set(find(p.ref), [...(sets.get(find(p.ref)) ?? []), p.ref]);
  const big = [...sets.values()].filter((s) => s.length >= ENOUGH_PARTS);
  if (big.length < 2) return [];

  // The extras go with the circuit they are drawn nearest to.
  const at = (ref: string) => c.layout?.parts[ref] ?? { x: 0, y: 0 };
  const middle = (refs: string[]) => ({ x: refs.reduce((t, r) => t + at(r).x, 0) / refs.length, y: refs.reduce((t, r) => t + at(r).y, 0) / refs.length });
  const centres = big.map(middle);
  for (const small of [...sets.values()].filter((s) => s.length < ENOUGH_PARTS)) {
    const m = middle(small);
    const far = centres.map((k) => Math.hypot(k.x - m.x, k.y - m.y));
    big[far.indexOf(Math.min(...far))].push(...small);
  }
  // Top to bottom, left to right.
  return big
    .map((refs, i) => ({ refs: refs.sort(compareRefs), at: centres[i] }))
    .sort((a, b) => (Math.abs(a.at.y - b.at.y) > 60 ? a.at.y - b.at.y : a.at.x - b.at.x))
    .map((x) => x.refs);
}

// The circuit with only these parts. A supply nothing uses any more goes too.
export function only(c: Circuit, refs: string[]): Circuit {
  const keep = new Set(refs);
  const left = c.parts.filter((p) => !keep.has(p.ref)).reduce((out, p) => removePart(out, p.ref), c);
  const ground = new Set(left.supplies.filter((s) => s.volts === 0).map((s) => s.net));
  const nets = left.nets.filter((n) => n.pins.length > 0 || ground.has(n.name));
  const names = new Set(nets.map((n) => n.name));
  return { ...left, nets, supplies: left.supplies.filter((s) => names.has(s.net)) };
}
