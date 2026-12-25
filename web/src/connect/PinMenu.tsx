import { useMemo } from 'react';
import type { Moves } from './Bench.tsx';
import { HEADINGS, SAYS } from './texts.ts';

// Why a wire goes where it goes, and the other pins it can go to.
export function PinMenu({ why, moves, onMove }: { why: string[]; moves?: Moves; onMove: (pin: string) => void }) {
  const others = useMemo(() => moves?.pins.filter((p) => p.name !== moves.now) ?? [], [moves]);
  return (
    <div className="cn-pin">
      {why.map((w) => (
        <p key={w}>{w}</p>
      ))}
      {moves && !others.length && <p>{SAYS.noOther}</p>}
      {others.length > 0 && (
        <div role="group" aria-label={HEADINGS.move}>
          <span className="cn-pin-move">{HEADINGS.move}</span>
          <div className="cn-pins">
            {others.map((p) => (
              <button key={p.name} className="mono" onClick={() => onMove(p.name)}>
                {p.at}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
