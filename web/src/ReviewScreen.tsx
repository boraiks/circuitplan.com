// The review page (open the app with ?review): chips that still need their second person to
// compare them with the datasheet. It shows each chip the way datasheets draw it, with a
// link to the right page. What the reviewer ticks stays in this browser; "Copy my answers"
// gives the text to send along, and the review itself is added to the catalog file by hand.

import { useEffect, useState } from 'react';
import type { CatalogEntry } from '../../core/src/catalog.ts';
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
          <h1 className="title">Every chip has been reviewed</h1>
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
        <ChipDrawing key={entry.id} entry={entry} />
      </section>
      <section className="panel step-panel">
        <div>
          <h1 className="title">{entry.partNumber}</h1>
          <div className="detail">
            {entry.description}, {entry.manufacturer}. {done} of {awaitingReview.length} chips answered.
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
            <span>Compare every pin number and name with the drawing here.</span>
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
