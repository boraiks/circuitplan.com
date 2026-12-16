import type { BoardSize } from './work.ts';

const CHOICES: { id: BoardSize; label: string; sub: string; cols: number }[] = [
  { id: 'full-830', label: 'Full size', sub: '830 holes, 63 rows', cols: 12 },
  { id: 'half-400', label: 'Half size', sub: '400 holes, 30 rows', cols: 6 },
];

// A small board of each size, so the student can match theirs at a glance.
function Board({ cols }: { cols: number }) {
  const w = 14 + cols * 7;
  return (
    <svg viewBox={`0 0 ${w} 30`} width={w} height="30" aria-hidden="true" className="size-art">
      <rect x="1" y="1" width={w - 2} height="28" rx="3" className="size-board" />
      {Array.from({ length: cols }, (_, i) => (
        <g key={i}>
          <rect x={8 + i * 7} y="6" width="3" height="3" rx="0.6" className="size-hole" />
          <rect x={8 + i * 7} y="11" width="3" height="3" rx="0.6" className="size-hole" />
          <rect x={8 + i * 7} y="18" width="3" height="3" rx="0.6" className="size-hole" />
          <rect x={8 + i * 7} y="23" width="3" height="3" rx="0.6" className="size-hole" />
        </g>
      ))}
    </svg>
  );
}

// Most students have a half-size board. A circuit too big for one is built on a full-size board,
// and the note says so.
export function BoardPicker({ chosen, onChoose, note }: { chosen: BoardSize; onChoose: (size: BoardSize) => void; note?: string }) {
  return (
    <fieldset className="rails-pick size-pick">
      <legend>How big is your breadboard?</legend>
      <div className="edge-choice">
        {CHOICES.map((c) => (
          <button key={c.id} type="button" aria-pressed={chosen === c.id} onClick={() => onChoose(c.id)}>
            <Board cols={c.cols} />
            <span className="wire-choice">
              {c.label}
              <small>{c.sub}</small>
            </span>
          </button>
        ))}
      </div>
      {note && (
        <p className="wires-note" role="status">
          {note}
        </p>
      )}
    </fieldset>
  );
}
