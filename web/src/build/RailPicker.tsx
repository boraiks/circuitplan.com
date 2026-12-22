import { useState } from 'react';
import { ALL_ROWS, DEFAULT_RAIL_ORDER, FULL_830, isRailHoleColumn, LETTERINGS, printedRow, RAIL_ORDERS, railLines } from '../../../core/src/board.ts';
import type { Half, Lettering, RailOrder, RowLetter } from '../../../core/src/board.ts';

type Colour = 'red' | 'blue';
type Edges = Partial<Record<Half, Colour>>;

// What the student says about their board, held so that its numbers grow from left to right:
// which colour is at each edge, and which letters it prints by its rows.
export interface BoardLook {
  rails: RailOrder;
  lettering: Lettering;
}

const INK: Record<Colour, string> = { red: '#d93b3b', blue: '#2f6fd6' };
const other = (c: Colour): Colour => (c === 'red' ? 'blue' : 'red');
// The board's off-white plastic as the 3D board shows it, its outline, its channel, and its holes
// in the small picture and in the larger ones.
const FACE = '#faf8f3';
const OUTLINE = '#dfdcd4';
const CHANNEL = '#f1efe9';
const HOLE = { small: '#a8a49c', large: '#b0aca4' };

// The line nearest the board's edge: the first one at the top, the last one at the bottom.
export const edgesOf = (o: RailOrder): { top: Colour; bottom: Colour } => ({
  top: o.top.split('-')[0] as Colour,
  bottom: o.bottom.split('-')[1] as Colour,
});
const orderOf = (top: Colour, bottom: Colour): RailOrder =>
  RAIL_ORDERS.find((o) => edgesOf(o).top === top && edgesOf(o).bottom === bottom)!;
// The colours at the edges the 3D board shows until the student has picked them.
const DEFAULT_EDGES = edgesOf(DEFAULT_RAIL_ORDER);

// The letters of the rows from the top down: "a to j" or "j to a".
export const rowsDown = (lettering: Lettering): string => `${printedRow('a', lettering)} to ${printedRow('j', lettering)}`;

// The student's board: its lines stay grey until they have said which colour is where, and its
// rows have no letters until they have said which. Its rails start and end a little in from the
// ends of its rows, as on a real board.
function Board({ edges, lettering }: { edges: Edges; lettering?: Lettering }) {
  const line = (y: number, colour: Colour | undefined) => (
    <path d={`M23 ${y}H173`} stroke={colour ? INK[colour] : '#c2beb5'} strokeWidth="5" strokeDasharray={colour ? undefined : '7 5'} />
  );
  const holes = (y: number, from = 0, to = 12) =>
    Array.from({ length: to - from }, (_, i) => <rect key={i} x={20 + (i + from) * 13.6} y={y - 3} width="6" height="6" rx="1" fill={HOLE.small} />);
  // A row of holes, its letter in the place of the first one.
  const row = (y: number, r: RowLetter) =>
    lettering ? (
      <>
        <text x="23" y={y + 5} fontSize="14" fontWeight="600" textAnchor="middle" fill="#5c6168">
          {printedRow(r, lettering)}
        </text>
        {holes(y, 1)}
      </>
    ) : (
      holes(y)
    );
  const { top, bottom } = edges;
  return (
    <svg viewBox="0 0 200 152" aria-hidden="true">
      <rect x="1" y="1" width="198" height="150" rx="9" fill={FACE} stroke={OUTLINE} strokeWidth="2" />
      {line(13, top)}
      {holes(25, 1, 11)}
      {line(37, top && other(top))}
      {row(53, 'a')}
      <rect x="2" y="70" width="196" height="12" fill={CHANNEL} />
      {row(99, 'j')}
      {line(115, bottom && other(bottom))}
      {holes(127, 1, 11)}
      {line(139, bottom)}
    </svg>
  );
}

// The picture of a board's left end, in px. It is drawn at this size; in a narrower space its right
// side, where the board goes on, is cut off.
const END_W = 212;
const END_H = 238;

// The left end of a board held with its numbers growing to the right, the same above and below
// its channel: a rail at the top and at the bottom, the line at the edge in the colour given and
// the other colour inside it, each with its + or - past its end, and by each of its ten rows the
// letter it prints, the top one larger and darker. The board is off-white in both themes, so its
// letters are dark in both.
function LeftEnd({ lettering, top, bottom }: { lettering: Lettering; top: Colour; bottom: Colour }) {
  const mid = END_H / 2;
  // Rows a to e 17 apart above the channel and f to j below it, each as far from its middle as
  // the row it mirrors.
  const y = (i: number) => mid + (i < 5 ? -(15 + (4 - i) * 17) : 15 + (i - 5) * 17);
  // Columns 1 to 11, 17 apart.
  const x = (col: number) => 17 + col * 17;
  const holes = (at: number, rail = false) =>
    Array.from({ length: 11 }, (_, c) => c + 1)
      .filter((col) => !rail || isRailHoleColumn(FULL_830, col))
      .map((col) => <rect key={col} x={x(col) - 2.5} y={at - 2.5} width="5" height="5" rx="1" fill={HOLE.large} />);
  // A rail past the outer row on one side (-1 above, 1 below): a line 14 from that row, a row of
  // holes 7 further out, and the line in the colour at the edge 7 further out again. Its holes and
  // lines start where those of a full-size board do, and the + or - half a column before a line.
  const first = railLines(FULL_830)[0][0];
  const start = x(first);
  const sign = x(first - 0.5);
  const line = (y: number, colour: Colour) => (
    <>
      <path d={`M${start} ${y}H${END_W}`} stroke={INK[colour]} strokeWidth="3.5" />
      <path d={`M${sign - 4} ${y}h8${colour === 'red' ? `M${sign} ${y - 4}v8` : ''}`} stroke={INK[colour]} strokeWidth="1.8" />
    </>
  );
  const rail = (side: -1 | 1, edge: Colour) => {
    const row = mid + side * (15 + 4 * 17);
    return (
      <>
        {line(row + side * 14, other(edge))}
        {holes(row + side * 21, true)}
        {line(row + side * 28, edge)}
      </>
    );
  };
  return (
    <span className="end-pic">
      <svg width={END_W} height={END_H} viewBox={`0 0 ${END_W} ${END_H}`} preserveAspectRatio="xMinYMid slice" aria-hidden="true">
      <path d={`M${END_W} 1H10a9 9 0 0 0-9 9v${END_H - 20}a9 9 0 0 0 9 9H${END_W}`} fill={FACE} stroke={OUTLINE} strokeWidth="2" />
      {rail(-1, top)}
      <rect x="2" y={mid - 5} width={END_W - 2} height="10" fill={CHANNEL} />
      {ALL_ROWS.map((r, i) => (
        <g key={r}>
          <text x="15" y={y(i) + (i ? 4.5 : 5.6)} fontSize={i ? 13 : 16} fontWeight={i ? 600 : 800} textAnchor="middle" fill={i ? '#5c6168' : '#16191d'}>
            {printedRow(r, lettering)}
          </text>
          {holes(y(i))}
        </g>
      ))}
      {rail(1, bottom)}
    </svg>
    </span>
  );
}

// What is still to pick, in a sentence: "the colour at the top edge, and the picture that looks
// like your board".
function stillOpen(edges: Half[], letters: boolean): string {
  const colours = edges.length === 2 ? 'the colour at each edge' : edges.length === 1 ? `the colour at the ${edges[0]} edge` : '';
  const look = letters ? 'the picture that looks like your board' : '';
  return colours && look ? `${colours}, and ${look},` : colours || look;
}

// Boards differ in where the red and the blue line are, and in the letters by their rows. Getting
// the colours wrong swaps two supplies, and the letters wrong puts a chip in mirrored, so the
// student says once what their board looks like, held so that its numbers grow from left to
// right: one question for each edge, and for the letters two pictures of the left end of a board
// to pick from. Each time they try to go on without (nudge), it says what is still to pick.
export function RailPicker({ chosen, onChoose, nudge = 0 }: { chosen: Partial<BoardLook>; onChoose: (look: BoardLook) => void; nudge?: number }) {
  const [edges, setEdges] = useState<Edges>(chosen.rails ? edgesOf(chosen.rails) : {});
  const [letters, setLetters] = useState<Lettering | undefined>(chosen.lettering);
  const open = (['top', 'bottom'] as const).filter((half) => !edges[half]);
  const nudged = nudge > 0 && (open.length > 0 || !letters);
  // Passed on once all three are picked, and again at each change after that.
  const answer = (next: Edges, lettering: Lettering | undefined) => {
    if (next.top && next.bottom && lettering) onChoose({ rails: orderOf(next.top, next.bottom), lettering });
  };
  const choose = (half: Half, colour: Colour) => {
    const next = { ...edges, [half]: colour };
    setEdges(next);
    answer(next, letters);
  };
  const chooseLetters = (lettering: Lettering) => {
    setLetters(lettering);
    answer(edges, lettering);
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
      <legend>How is your board marked?</legend>
      <p>Hold it so that its numbers grow from left to right.</p>
      <div className="rails-board">
        <Board edges={edges} lettering={letters} />
        <div className="edges">
          {question('top', 'Top edge')}
          {question('bottom', 'Bottom edge')}
        </div>
      </div>
      <div className="edge ends" role="group" aria-label="Which one looks like your board?" aria-describedby="ends-hint" data-open={letters ? undefined : ''}>
        <span className="edge-label">Which one looks like your board?</span>
        <span className="ends-hint" id="ends-hint">
          Look at the letters at the left end of your board.
        </span>
        <div className="edge-choice">
          {LETTERINGS.map((l) => (
            <button key={l} type="button" aria-pressed={letters === l} aria-label={`Rows ${rowsDown(l)} from the top`} onClick={() => chooseLetters(l)}>
              <LeftEnd lettering={l} top={edges.top ?? DEFAULT_EDGES.top} bottom={edges.bottom ?? DEFAULT_EDGES.bottom} />
            </button>
          ))}
        </div>
      </div>
      {nudged && (
        <p key={nudge} className="rails-nudge" role="alert">
          Pick {stillOpen(open, !letters)} first.
        </p>
      )}
    </fieldset>
  );
}
