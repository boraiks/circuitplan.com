import { useEffect, useState } from 'react';
import type { PinWords } from '../../../core/src/describe.ts';
import { listed } from '../../../core/src/naming.ts';
import type { Says } from './says.ts';

interface Props {
  // "R1, 220"
  name: string;
  pins: PinWords[];
  // Which one of them it is, from 0, and how many are done.
  at: number;
  done: number;
  total: number;
  // A board, an Arduino or an ESP32, most of whose pins have no wire.
  board?: boolean;
  // Its legs with no wire that may be left so, and a tap that says they have none on the schematic.
  // Offered once what was found has been opened from this card: a wire the reading missed looks the same.
  mayOpen: string[];
  onOpen: (pin: string) => void;
  onSame: () => void;
  onFix: () => void;
  // To the one before it, if there is one.
  onBack?: () => void;
  // What the checks found, kept in sight while the parts are gone through.
  found?: Says;
  onFound?: () => void;
  // How many parts have no value yet, and the list to type them in.
  blanks: number;
  onBlanks: () => void;
}

// What the checks found, on a card: a tap brings it into view above the card.
export const SaysLine = ({ says, onShow }: { says: Says; onShow: () => void }) =>
  says.tone === 'clear' ? (
    <span>{says.line}</span>
  ) : (
    <button className="card-says" data-tone={says.tone} onClick={onShow}>
      {says.full && <span className="says-full">{says.full}</span>}
      <span className="says-count">{says.line}</span>
    </button>
  );

export const BackButton = ({ onBack }: { onBack: () => void }) => (
  <button className="ask-back" onClick={onBack}>
    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M8.5 3L4.5 7L8.5 11" />
    </svg>
    Back
  </button>
);

export const OpenPill = ({ on, onOpen }: { on?: boolean; onOpen: () => void }) => (
  <button className="open-pill" aria-pressed={on} onClick={onOpen}>
    Leave open
  </button>
);

// Said of a leg: "goes to R1 and ground", or that it has no wire, on the schematic either or not yet.
const goes = ({ to, open }: PinWords) => (to.length ? `goes to ${listed(to)}` : open ? 'is left open' : 'has no wire');

// What a part is joined to, leg by leg, said as one would say it: "anode goes to R1"; for a part
// whose legs are the same, "one end goes to R1" and "other end goes to ground".
// A chip's pins with no wire are named, as one of them may be missing a wire; a board's are only
// counted, as most of its pins have none, and those with a wire are listed above.
function PinList({ pins, board = false, mayOpen, onOpen }: { pins: PinWords[]; board?: boolean; mayOpen: string[]; onOpen: (pin: string) => void }) {
  const free = pins.filter((p) => p.to.length === 0);
  // A part whose two legs are the same has no names for them: one end and the other.
  const ends = pins.length === 2 && pins.every((p) => !p.name);
  const few = pins.length <= 4;
  return (
    <ul className="pin-list">
      {(few ? pins : pins.filter((p) => p.to.length)).map((p, i) => (
        <li key={p.pin}>
          {ends ? <span className="pin-tag">{i === 0 ? 'one end' : 'other end'}</span> : <PinTag p={p} />}
          <span>
            {goes(p)}
            {!p.open && mayOpen.includes(p.pin) && <OpenPill onOpen={() => onOpen(p.pin)} />}
          </span>
        </li>
      ))}
      {!few && free.length > 0 && (
        <li className="pin-free">
          {!board ? `No wire on ${listed(free.map((p) => p.name))}.` : free.length === pins.length ? 'No pin has a wire.' : free.length === 1 ? 'The other pin has no wire.' : `The other ${free.length} pins have no wire.`}
        </li>
      )}
    </ul>
  );
}

const PinTag = ({ p }: { p: PinWords }) => (
  <span className="pin-tag">
    {p.number !== undefined && <i>{p.number}</i>}
    {p.name || `leg ${p.pin.slice(p.pin.indexOf('.') + 1)}`}
  </span>
);

// One part at a time, ringed in both pictures: is it the same on the student's schematic?
export function AskCard({ name, pins, at, done, total, board, mayOpen, onOpen, onSame, onFix, onBack, found, onFound, blanks, onBlanks }: Props) {
  // On a keyboard: Enter when it is the same, F to fix it. Not while typing; on a button, Enter
  // presses that button instead.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const on = e.target instanceof Element ? e.target : null;
      if (e.ctrlKey || e.metaKey || e.altKey || on?.closest('input, textarea, select, [contenteditable]')) return;
      if (e.key === 'Enter' && !on?.closest('button, a, summary')) onSame();
      else if (e.key.toLowerCase() === 'f') onFix();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onSame, onFix]);
  // The part whose card opened what was found.
  const [looked, setLooked] = useState<string>();
  const show = found && onFound && (
    <SaysLine
      says={found}
      onShow={() => {
        setLooked(name);
        onFound();
      }}
    />
  );
  return (
    <div className="ask" role="group" aria-label="One part at a time">
      <div className="ask-head">
        <span>Same on your schematic?</span>
        <span className="ask-at">
          {onBack && <BackButton onBack={onBack} />}
          {at + 1} of {total}
        </span>
      </div>
      <progress className="ask-bar" value={done} max={total} aria-label="Parts checked" />
      <div className="ask-body" aria-live="polite">
        <strong>{name}</strong>
        <PinList pins={pins} board={board} mayOpen={looked === name ? mayOpen : []} onOpen={onOpen} />
      </div>
      {blanks > 0 ? (
        <div className="card-lines">
          <button className="card-says" onClick={onBlanks}>
            {blanks} {blanks === 1 ? 'value' : 'values'} to type
          </button>
          {show}
        </div>
      ) : (
        show
      )}
      <div className="doubt-actions">
        <button className="btn next" title="Enter" onClick={onSame}>
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 8.6L6.4 12L13 4.6" />
          </svg>
          Same as mine
        </button>
        <button className="btn" title="F" onClick={onFix}>
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 13L3.6 10.2L10.6 3.2A1.5 1.5 0 0 1 12.8 5.4L5.8 12.4Z" />
          </svg>
          Fix it
        </button>
      </div>
    </div>
  );
}
