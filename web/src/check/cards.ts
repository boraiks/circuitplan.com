// Which questions about a reading a part's own card on the Check screen covers. Kept apart from
// the rest (asks.ts) so that the app takes a reading in without loading the comparison of reads.

import type { Circuit, Doubt } from '../../../core/src/circuit.ts';

// One about a part as a whole, which its own card covers: which way round it goes, or where its legs go.
export const aboutPart = (d: Doubt): boolean => !!(d.turn || d.legs);

// A reading as the Check screen takes it in: doubts its part cards cover are left to them, the part
// kept as read.
export function forPartCards(c: Circuit): Circuit {
  const doubts = c.doubts?.filter((d) => !aboutPart(d));
  return doubts?.length === c.doubts?.length ? c : { ...c, doubts: doubts?.length ? doubts : undefined };
}

// One of our own circuits as it is opened: there is no schematic behind it to ask about, so its wires are
// as it has them.
export const asExample = ({ doubts: _, ...circuit }: Circuit): Circuit => circuit;
