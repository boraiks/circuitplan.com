// On a phone a long circuit shown whole has holes too small to find. The picture then holds only as
// many columns as are easy to read, and slides along when a step uses others.

export interface Span {
  min: number;
  max: number;
}

// The free columns beside the holes of a step, with room for their names.
const BESIDE_HOLES = 3;
// A circuit a little longer than that is still shown whole, which is easier to follow.
const A_LITTLE = 1.35;

// The columns to show: `all` the circuit's, `holes` the columns this step uses, `room` how many are
// easy to read at once, `now` what is shown already. Nothing when the whole circuit is to be shown.
// What is shown stays as it is for as long as it holds the step, so that the board seldom moves.
export function nearSpan(all: Span, holes: number[], room: number, now?: Span): Span | undefined {
  if (!holes.length || all.max - all.min <= room * A_LITTLE) return undefined;
  const from = Math.max(all.min, Math.min(...holes) - BESIDE_HOLES);
  const to = Math.min(all.max, Math.max(...holes) + BESIDE_HOLES);
  const wide = Math.min(all.max - all.min, Math.max(room, to - from));
  if (now && Math.abs(now.max - now.min - wide) < 0.01 && now.min <= from && now.max >= to) return now;
  const min = Math.min(all.max - wide, Math.max(all.min, (from + to - wide) / 2));
  return { min, max: min + wide };
}
