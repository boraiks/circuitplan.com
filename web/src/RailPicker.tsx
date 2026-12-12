import { useState } from 'react';
import { RAIL_ORDERS } from '../../core/src/board.ts';
import type { Half, RailOrder } from '../../core/src/board.ts';

type Colour = 'red' | 'blue';
type Edges = Partial<Record<Half, Colour>>;

const INK: Record<Colour, string> = { red: '#d93b3b', blue: '#2f6fd6' };
const other = (c: Colour): Colour => (c === 'red' ? 'blue' : 'red');

// The line nearest the board's edge: the first one at the top, the last one at the bottom.
export const edgesOf = (o: RailOrder): { top: Colour; bottom: Colour } => ({
  top: o.top.split('-')[0] as Colour,
  bottom: o.bottom.split('-')[1] as Colour,
});
const orderOf = (top: Colour, bottom: Colour): RailOrder =>
  RAIL_ORDERS.find((o) => edgesOf(o).top === top && edgesOf(o).bottom === bottom)!;

// The student's board: its lines stay grey until they have said which colour is where.
function Board({ edges }: { edges: Edges }) {
  const line = (y: number, colour: Colour | undefined) => (
    <path d={`M14 ${y}H186`} stroke={colour ? INK[colour] : '#c9cdc6'} strokeWidth="5" strokeDasharray={colour ? undefined : '7 5'} />
  );
  const holes = (y: number, from = 0) =>
    Array.from({ length: 12 - from }, (_, i) => <rect key={i} x={20 + (i + from) * 13.6} y={y - 3} width="6" height="6" rx="1" fill="#aab0a8" />);
  const { top, bottom } = edges;
  return (
    <svg viewBox="0 0 200 152" aria-hidden="true">
      <rect x="1" y="1" width="198" height="150" rx="9" fill="#fff" stroke="#d5d9d2" strokeWidth="2" />
      {line(13, top)}
      {holes(25)}
      {line(37, top && other(top))}
      <text x="23" y="58" fontSize="14" fontWeight="600" textAnchor="middle" fill="#5c6168">a</text>
      {holes(53, 1)}
      <rect x="2" y="70" width="196" height="12" fill="#eceee9" />
      <text x="23" y="103" fontSize="14" fontWeight="600" textAnchor="middle" fill="#5c6168">j</text>
      {holes(99, 1)}
      {line(115, bottom && other(bottom))}
      {holes(127)}
      {line(139, bottom)}
    </svg>
  );
}

// Boards differ in where the red and the blue line are. Getting it wrong swaps two supplies, so
// the student says once what their board looks like: one question for each edge. Each time they
// try to go on without (nudge), it says which edge is still to pick.
export function RailPicker({ chosen, onChoose, nudge = 0 }: { chosen: RailOrder | undefined; onChoose: (order: RailOrder) => void; nudge?: number }) {
  const [edges, setEdges] = useState<Edges>(chosen ? edgesOf(chosen) : {});
  const open = (['top', 'bottom'] as const).filter((half) => !edges[half]);
  const nudged = nudge > 0 && open.length > 0;
  const choose = (half: Half, colour: Colour) => {
    const next = { ...edges, [half]: colour };
    setEdges(next);
    if (next.top && next.bottom) onChoose(orderOf(next.top, next.bottom));
  };
  const question = (half: Half, label: string) => (
    <div className="edge" role="group" aria-label={label} data-open={edges[half] ? undefined : ''}>
      <span className="edge-label">{label}</span>
      <div className="edge-choice">
        {(['red', 'blue'] as const).map((c) => (
          <button key={c} type="button" aria-pressed={edges[half] === c} onClick={() => choose(half, c)}>
            <span className="edge-ink" style={{ background: INK[c] }} />
            {c === 'red' ? 'Red' : 'Blue'}
          </button>
        ))}
      </div>
    </div>
  );
  return (
    <fieldset className="rails-pick" data-nudged={nudged ? '' : undefined}>
      <legend>Which colour is at each edge?</legend>
      <p>Hold your board with row a at the top.</p>
      <div className="rails-board">
        <Board edges={edges} />
        <div className="edges">
          {question('top', 'Top edge')}
          {question('bottom', 'Bottom edge')}
        </div>
      </div>
      {nudged && (
        <p key={nudge} className="rails-nudge" role="alert">
          {open.length === 2 ? 'Pick the colour at each edge first.' : `Pick the colour at the ${open[0]} edge first.`}
        </p>
      )}
    </fieldset>
  );
}
