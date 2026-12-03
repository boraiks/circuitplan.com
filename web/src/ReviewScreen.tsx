// The review page (open the app with ?review): chips that still need their second person to
// compare them with the datasheet. It shows each chip the way datasheets draw it, with a
// link to the right page. What the reviewer ticks stays in this browser; "Copy my answers"
// gives the text to send along, and the review itself is added to the catalog file by hand.

import { useEffect, useState } from 'react';
import { rowY } from '../../core/src/board.ts';
import type { CatalogEntry, Family } from '../../core/src/catalog.ts';
import { bodyOf, pinHole } from '../../core/src/packages.ts';
import { awaitingReview } from './data.ts';
import { copyText } from './read/clipboard.ts';

type Answer = 'same' | 'differs';
const KEY = 'circuitplan:reviews';

function useAnswers() {
  const [answers, setAnswers] = useState<Record<string, Answer>>(() => {
    try {
      return JSON.parse(localStorage.getItem(KEY) ?? '{}');
    } catch {
      return {};
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(answers));
    } catch {
      // Storage blocked: the answers last until the page closes.
    }
  }, [answers]);
  return [answers, setAnswers] as const;
}

// Top view, notch up: pin 1 top left, down the left side and back up the right.
function ChipDrawing({ entry }: { entry: CatalogEntry }) {
  const half = entry.package.pins / 2;
  const h = half * 34 + 24;
  return (
    <svg className="review-chip" viewBox={`0 0 380 ${h + 20}`} role="img" aria-label={`${entry.partNumber} seen from above`}>
      <rect x="120" y="10" width="140" height={h} rx="6" fill="var(--card)" stroke="var(--text)" strokeWidth="2.4" />
      <path d="M178 10a12 12 0 0 0 24 0" fill="var(--bg)" stroke="var(--text)" strokeWidth="2.4" />
      {entry.pins.map((p) => {
        const left = p.number <= half;
        const y = 10 + 12 + ((left ? p.number - 1 : entry.package.pins - p.number) + 0.5) * 34;
        return (
          <g key={p.number} fontSize="15" fill={p.type === 'nc' ? 'var(--text-2)' : 'var(--text)'}>
            <line x1={left ? 104 : 260} x2={left ? 120 : 276} y1={y} y2={y} stroke="var(--text)" strokeWidth="2.4" />
            <text x={left ? 132 : 248} y={y + 5} textAnchor={left ? 'start' : 'end'} fontFamily="var(--mono)">
              {p.number}
            </text>
            <text x={left ? 98 : 282} y={y + 5} textAnchor={left ? 'end' : 'start'} fontWeight="600">
              {p.name}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

const STEP = 56;

// The other parts, from above, the way they go into the board.
function DeviceDrawing({ entry }: { entry: CatalogEntry }) {
  const feet = entry.pins.map((p) => {
    const h = pinHole(entry.package, p.number, 0);
    return { ...p, x: h.col * STEP, y: rowY(h.row) * STEP };
  });
  const xs = feet.map((f) => f.x);
  const ys = feet.map((f) => f.y);
  const b = bodyOf(entry.package, 0);
  const box = b.shape === 'circle' ? { x: b.x - b.r, y: b.z - b.r, w: b.r * 2, h: b.r * 2 } : { x: b.minX, y: b.minZ, w: b.maxX - b.minX, h: b.maxZ - b.minZ };
  const [l, t, w, h] = [box.x, box.y, box.w, box.h].map((n) => n * STEP);
  const [x0, y0] = [Math.min(...xs, l) - 60, Math.min(...ys, t) - 60];
  const [x1, y1] = [Math.max(...xs, l + w) + 60, Math.max(...ys, t + h) + 60];
  const middle = (Math.min(...ys) + Math.max(...ys)) / 2;
  const oneRow = new Set(ys).size === 1;
  const line = { fill: 'none', stroke: 'var(--text)', strokeWidth: 2.4 };
  const at = (n: number) => feet.find((f) => f.number === n)!;
  return (
    <svg className="review-chip" viewBox={`${x0} ${y0} ${x1 - x0} ${y1 - y0}`} role="img" aria-label={`${entry.partNumber} seen from above`}>
      {b.shape === 'circle' ? (
        <circle cx={b.x * STEP} cy={b.z * STEP} r={b.r * STEP} {...line} fill="var(--card)" />
      ) : entry.family === 'transistor' ? (
        <path d={`M${l} ${t + h}h${w}v${-h * 0.35}a${w / 2} ${h * 0.65} 0 0 0 ${-w} 0Z`} {...line} fill="var(--card)" />
      ) : (
        <rect x={l} y={t} width={w} height={h} rx={6} {...line} fill="var(--card)" />
      )}
      {entry.family === 'potentiometer' && <circle cx={l + 28} cy={t + 26} r={13} {...line} />}
      {entry.family === 'button' && <path d={`M${at(1).x} ${at(1).y}V${at(2).y}M${at(3).x} ${at(3).y}V${at(4).y}`} {...line} strokeDasharray="5 5" />}
      {entry.family === 'display' && (
        <text x={l + w / 2} y={t + h / 2 + 64} fontSize="180" textAnchor="middle" fill="var(--line)" fontFamily="var(--mono)">
          8
        </text>
      )}
      {feet.map((f) => {
        const below = oneRow || f.y > middle;
        return (
          <g key={f.number} fontSize="17" textAnchor="middle">
            <circle cx={f.x} cy={f.y} r={7} fill="var(--text)" />
            {f.name !== String(f.number) && (
              <text x={f.x} y={f.y + (below ? -14 : 26)} fontFamily="var(--mono)">
                {f.number}
              </text>
            )}
            <text x={f.x} y={below ? Math.max(f.y + 8, t + h) + 24 : Math.min(f.y - 8, t) - 14} fontWeight="600">
              {f.name}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

const SEEN: Record<Family, string> = {
  transistor: 'The flat side is at the bottom here, towards you.',
  potentiometer: 'The circle is the screw.',
  button: 'The dashed lines are legs that are joined inside.',
  display: 'Seen from the front, digit upright.',
  buzzer: 'The longer pin is on the left here.',
};

export function ReviewScreen() {
  const [answers, setAnswers] = useAnswers();
  const [selected, setSelected] = useState(awaitingReview[0]?.id ?? '');
  const [copied, setCopied] = useState(false);
  const [text, setText] = useState('');
  const at = awaitingReview.findIndex((e) => e.id === selected);
  const entry = awaitingReview[at];
  const done = awaitingReview.filter((e) => answers[e.id]).length;

  if (!entry) {
    return (
      <main className="main">
        <section className="panel step-panel">
          <h1 className="title">Every part has been reviewed</h1>
        </section>
      </main>
    );
  }

  const answer = (a: Answer) => {
    const now = { ...answers, [entry.id]: a };
    setAnswers(now);
    setCopied(false);
    setText('');
    const next = [...awaitingReview.slice(at + 1), ...awaitingReview.slice(0, at)].find((e) => !now[e.id]);
    if (next) setSelected(next.id);
  };
  const copy = async () => {
    const list = (a: Answer) => awaitingReview.filter((e) => answers[e.id] === a).map((e) => e.id).join(', ') || 'none';
    const result = `Same as the datasheet: ${list('same')}\nDiffers: ${list('differs')}`;
    if (await copyText(result)) setCopied(true);
    else setText(result);
  };

  return (
    <main className="main">
      <section className="panel review-panel" aria-label={entry.partNumber}>
        {entry.family ? <DeviceDrawing key={entry.id} entry={entry} /> : <ChipDrawing key={entry.id} entry={entry} />}
      </section>
      <section className="panel step-panel">
        <div>
          <h1 className="title">{entry.partNumber}</h1>
          <div className="detail">
            {entry.description}, {entry.manufacturer}. {done} of {awaitingReview.length} answered.
          </div>
        </div>
        <ol className="paste-steps">
          <li>
            <span>Open the datasheet at page {entry.source.pinoutPage}.</span>
            <a className="btn small" href={`${entry.source.url}#page=${entry.source.pinoutPage}`} target="_blank" rel="noreferrer">
              Open
            </a>
          </li>
          <li>
            <span>
              Find: {entry.source.pinoutReference}. Use only that drawing. A ' here is a line over the name there.
            </span>
          </li>
          <li>
            <span>
              Compare every pin number and name with the drawing here.{entry.family && ` ${SEEN[entry.family]}`}
            </span>
          </li>
        </ol>
        <div className="snap-actions">
          <button className="btn next" onClick={() => answer('same')}>
            Same
          </button>
          <button className="btn" onClick={() => answer('differs')}>
            Differs
          </button>
        </div>
        <ul className="debug-list">
          {awaitingReview.map((e) => (
            <li key={e.id}>
              <button aria-pressed={e.id === selected} onClick={() => setSelected(e.id)}>
                <span className="debug-dot" data-state={answers[e.id] === 'same' ? 'ok' : answers[e.id] === 'differs' ? 'fail' : ''} aria-hidden="true" />
                <span className="debug-name">{e.partNumber}</span>
                <span className="debug-meta">{answers[e.id] ?? e.description}</span>
              </button>
            </li>
          ))}
        </ul>
        <button className="btn" onClick={copy} disabled={done === 0}>
          {copied ? 'Copied' : 'Copy my answers'}
        </button>
        {text && <textarea className="paste-box" readOnly rows={4} value={text} onFocus={(e) => e.target.select()} aria-label="Your answers" />}
      </section>
    </main>
  );
}
