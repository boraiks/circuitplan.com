// The review page (#/review): parts that no person has compared with the
// datasheet yet, only AI. It shows each part the way datasheets draw it, with a
// link to the right page. What the reviewer ticks stays in this browser; "Copy my answers"
// gives the text to send along, and the review itself is added to the catalog file by hand.

import { useEffect, useState } from 'react';
import { rowY } from '../../core/src/board.ts';
import { pageUrl } from '../../core/src/catalog.ts';
import type { CatalogEntry } from '../../core/src/catalog.ts';
import { bodyOf, isBeside, isBoard, isDevice, pinHole } from '../../core/src/packages.ts';
import { outlineOf, pinOn } from '../../core/src/beside.ts';
import type { BesidePack, DevicePackage } from '../../core/src/packages.ts';
import { awaitingPerson } from './data.ts';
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
        <>
          <circle cx={b.x * STEP} cy={b.z * STEP} r={b.r * STEP} {...line} fill="var(--card)" />
          {entry.package.type === 'TO-18' && <rect x={(b.x - b.r) * STEP - 20} y={b.z * STEP - 9} width={22} height={18} {...line} fill="var(--card)" />}
        </>
      ) : entry.package.type === 'TO-92' ? (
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

// A board that lies beside the breadboard, from above, USB socket on the left: its headers or rows
// of pins along both long edges, each pin's name beside it. A module has one row, and labels only.
function BesideDrawing({ entry }: { entry: CatalogEntry }) {
  const pack = entry.package as BesidePack;
  const { length, width, usb, antenna } = outlineOf(pack);
  const uno = pack.type === 'UNO';
  const module = pack.type === 'MODULE';
  // The USB socket, and on an Uno the power jack; an antenna past the end, 18 mm wide.
  const socket = uno ? { u: -2.6, v: 3.7, length: 6.1, width: 4.5 } : { u: -usb, v: width / 2 - 1.5, length: 2.25, width: 3 };
  const reach = 18 / 2.54;
  const line = { stroke: 'var(--text)', strokeWidth: 2.4 };
  const [x0, y0, x1, y1] = [-usb * STEP - 30, -80, (length + antenna) * STEP + 30, width * STEP + 80];
  return (
    <svg className="review-chip" viewBox={`${x0} ${y0} ${x1 - x0} ${y1 - y0}`} role="img" aria-label={`${entry.partNumber} seen from above`}>
      <rect x={0} y={0} width={length * STEP} height={width * STEP} rx={10} {...line} fill="var(--card)" />
      {antenna > 0 && <rect x={length * STEP} y={(width - reach) * STEP / 2} width={antenna * STEP} height={reach * STEP} {...line} fill="var(--bg)" />}
      {!module && (
        <>
          <rect x={socket.u * STEP} y={socket.v * STEP} width={socket.length * STEP} height={socket.width * STEP} rx={4} {...line} fill="var(--bg)" />
          <text x={(socket.u + socket.length / 2) * STEP} y={(socket.v + socket.width / 2) * STEP + 16} fontSize={uno ? 48 : 36} textAnchor="middle" fontWeight="600">
            USB
          </text>
        </>
      )}
      {uno && <rect x={-1 * STEP} y={16.1 * STEP} width={5.5 * STEP} height={4 * STEP} rx={4} {...line} fill="var(--bg)" />}
      {entry.pins.map((p) => {
        const { u, v } = pinOn(pack, p.number);
        const [x, y] = [u * STEP, v * STEP];
        const far = v < width / 2;
        return (
          <g key={p.number} fontSize="38" fill={p.type === 'nc' ? 'var(--text-2)' : 'var(--text)'}>
            <rect x={x - 14} y={y - 14} width={28} height={28} fill="var(--text)" />
            {!module && (
              <text x={x} y={far ? -22 : width * STEP + 52} textAnchor="middle" fontSize="32" fontFamily="var(--mono)">
                {p.number}
              </text>
            )}
            <text transform={`translate(${x + 13} ${far ? y + 26 : y - 26}) rotate(-90)`} textAnchor={far ? 'end' : 'start'} fontWeight="600">
              {p.name}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

const SEEN: Record<DevicePackage, string> = {
  'TO-92': 'The flat side is at the bottom here, towards you.',
  'TO-220': 'The side with the marking is at the bottom here, towards you.',
  'TO-225': 'The side with the marking is at the bottom here, towards you.',
  'TO-18': 'Seen from above, the tab on the rim of the can on the left.',
  TRIMMER: 'The circle is the screw.',
  SLIDE: 'The middle leg is the one that moves.',
  BUTTON: 'The dashed lines are legs that are joined inside.',
  DISPLAY: 'Seen from the front, digit upright.',
  ROUND: 'The longer pin is on the left here.',
  DIPSW4: 'Seen from above, the side marked ON at the top. Each switch joins the two pins above and below it.',
  DIPSW8: 'Seen from above, the side marked ON at the top. Each switch joins the two pins above and below it.',
  RELAY: 'Seen from the top, the coil end on the left. The datasheet draws it from below.',
  SPEAKER: 'Either way round is the same.',
  NANO: 'Seen from the top, the USB socket on the left.',
  PICO: 'Seen from the top, the USB socket on the left.',
};

export function ReviewScreen() {
  const [answers, setAnswers] = useAnswers();
  const [selected, setSelected] = useState(awaitingPerson[0]?.id ?? '');
  const [copied, setCopied] = useState(false);
  const [text, setText] = useState('');
  const at = awaitingPerson.findIndex((e) => e.id === selected);
  const entry = awaitingPerson[at];
  const done = awaitingPerson.filter((e) => answers[e.id]).length;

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
    const next = [...awaitingPerson.slice(at + 1), ...awaitingPerson.slice(0, at)].find((e) => !now[e.id]);
    if (next) setSelected(next.id);
  };
  const copy = async () => {
    const list = (a: Answer) => awaitingPerson.filter((e) => answers[e.id] === a).map((e) => e.id).join(', ') || 'none';
    const result = `Same as the datasheet: ${list('same')}\nDiffers: ${list('differs')}`;
    if (await copyText(result)) setCopied(true);
    else setText(result);
  };

  return (
    <main className="main">
      <section className="panel review-panel" aria-label={entry.partNumber}>
        {isBeside(entry.package.type) ? (
          <BesideDrawing key={entry.id} entry={entry} />
        ) : entry.family ? (
          <DeviceDrawing key={entry.id} entry={entry} />
        ) : (
          <ChipDrawing key={entry.id} entry={entry} />
        )}
      </section>
      <section className="panel step-panel">
        <div>
          <h1 className="title">{entry.partNumber}</h1>
          <div className="detail">
            {entry.description}, {entry.manufacturer}. {done} of {awaitingPerson.length} answered.
          </div>
        </div>
        <ol className="paste-steps">
          <li>
            <span>
              Open the {entry.module ? 'guide' : 'datasheet'}
              {entry.source.pinoutPage === undefined ? '' : ` at page ${entry.source.pinoutPage}`}.
            </span>
            <a className="btn small" href={pageUrl(entry.source)} target="_blank" rel="noreferrer">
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
              {entry.module ? 'Compare every label with the drawing here. Their order does not count.' : 'Compare every pin number and name with the drawing here.'}
              {isDevice(entry.package.type) ? ` ${SEEN[entry.package.type]}` : isBoard(entry.package.type) && ' Seen from the top, the USB socket on the left.'}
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
          {awaitingPerson.map((e) => (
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
