// What is lit of the diagram: one module, one of its wires, or all that go to one pin. A click keeps it lit, until the
// same is clicked again, or an empty place, or Escape. Only while nothing is kept does the mouse light what it is over.
// It is kept apart from React's state: what is lit changes with every move of the mouse, and nothing else has to be
// drawn again for that.

import { useSyncExternalStore } from 'react';

export interface Picked {
  // "U2", "U2.Trig" or "U1.GND".
  kept?: string;
  over?: string;
}
export type Act =
  | { do: 'over'; what: string }
  // `back`: what it is on, which is pointed at again after it.
  | { do: 'out'; back?: string }
  | { do: 'tap'; what: string }
  // Opened in the table or at its pin: lit until it is closed.
  | { do: 'keep'; what: string }
  | { do: 'let'; what: string }
  // A module that came to where the student reads the list, on a phone: it takes the place of one that was tapped.
  | { do: 'read'; what?: string }
  | { do: 'clear' }
  // The parts changed: what is no longer there is let go.
  | { do: 'only'; there: (what: string) => boolean };

const NONE: Picked = {};
export function after(now: Picked, act: Act): Picked {
  switch (act.do) {
    case 'over': return now.over === act.what ? now : { ...now, over: act.what };
    case 'out': return now.over === act.back ? now : { ...now, over: act.back };
    // Let go of, it is not lit again by the mouse that is still on it.
    case 'tap': return now.kept === act.what ? NONE : { kept: act.what };
    case 'keep': return { kept: act.what };
    case 'let': return now.kept === act.what ? NONE : now;
    case 'read': return { over: act.what };
    case 'clear': return now.kept || now.over ? NONE : now;
    case 'only': {
      const [kept, over] = [now.kept, now.over].map((x) => (x !== undefined && act.there(x) ? x : undefined));
      return kept === now.kept && over === now.over ? now : { kept, over };
    }
  }
}
export const litOf = ({ kept, over }: Picked): string | undefined => kept ?? over;

export interface Picker {
  get: () => Picked;
  act: (a: Act) => void;
  listen: (f: () => void) => () => void;
}
export function pickerOf(): Picker {
  let now = NONE;
  const all = new Set<() => void>();
  return {
    get: () => now,
    act: (a) => {
      const next = after(now, a);
      if (next.kept === now.kept && next.over === now.over) return;
      now = next;
      all.forEach((f) => f());
    },
    listen: (f) => {
      all.add(f);
      return () => all.delete(f);
    },
  };
}
export const useLit = (p: Picker): string | undefined => useSyncExternalStore(p.listen, () => litOf(p.get()));
export const useKept = (p: Picker): string | undefined => useSyncExternalStore(p.listen, () => p.get().kept);

// The tile that "U2", "U2.Trig" or "U2>MOTOR A" is of; none for a pin of the board.
export const tileIn = (what?: string): string | undefined => (what && !what.startsWith('U1.') ? what.replace(/[.>].*/, '') : undefined);

// Which wires that is.
export const isLit = (c: { from: string; to: string; refs: readonly string[] }, what?: string): boolean => !what || c.refs.includes(what) || c.from === what || c.to === what;
