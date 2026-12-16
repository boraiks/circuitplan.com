import { useEffect } from 'react';
import type { PinWords } from '../../../core/src/describe.ts';
import { listed } from '../../../core/src/naming.ts';

interface Props {
  // "R1, 220"
  name: string;
  pins: PinWords[];
  // Which one of them it is, from 0, and how many are done.
  at: number;
  done: number;
  total: number;
  // Whether there is a schematic to compare it with.
  compare: boolean;
  // A board, an Arduino or an ESP32, most of whose pins have no wire.
  board?: boolean;
  onSame: () => void;
  onFix: () => void;
  // To the one before it, if there is one.
  onBack?: () => void;
  // Every part, to go straight to any of them, and on to the next without answering.
  parts?: { key: string; label: string; done: boolean }[];
  current?: string;
  onPick?: (key: string) => void;
  onSkip?: () => void;
}

export const BackButton = ({ onBack }: { onBack: () => void }) => (
  <button className="ask-back" onClick={onBack}>
    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M8.5 3L4.5 7L8.5 11" />
    </svg>
    Back
  </button>
);

const where = (to: string[]) => (to.length ? listed(to) : 'nothing');

// What a part is joined to: one sentence for a part whose legs are the same, otherwise leg by leg.
// A chip's pins with no wire are named, as one of them may be missing a wire; a board's are only
// counted, as most of its pins have none, and those with a wire are listed above.
export function PinList({ pins, board = false }: { pins: PinWords[]; board?: boolean }) {
  const free = pins.filter((p) => p.to.length === 0);
  if (pins.length === 2 && pins.every((p) => !p.name)) {
    return (
      <div className="ask-text">
        {free.length === 2 ? 'Not joined to anything.' : `From ${where(pins[0].to)} to ${where(pins[1].to)}.`}
      </div>
    );
  }
  const few = pins.length <= 4;
  return (
    <ul className="pin-list">
      {(few ? pins : pins.filter((p) => p.to.length)).map((p) => (
        <li key={p.pin}>
          <PinTag p={p} />
          <span>{where(p.to)}</span>
        </li>
      ))}
      {!few && free.length > 0 && (
        <li className="pin-free">
          {!board ? `No wire: ${listed(free.map((p) => p.name))}` : free.length === pins.length ? 'No wire on any pin' : free.length === 1 ? 'No wire on the other pin' : `No wire on the other ${free.length} pins`}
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
export function AskCard({ name, pins, at, done, total, compare, board, onSame, onFix, onBack, parts, current, onPick, onSkip }: Props) {
  // On a keyboard: Enter when it is the same, F to fix it, S to leave it for later. Not while
  // typing; on a button, Enter presses that button instead.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const on = e.target instanceof Element ? e.target : null;
      if (e.ctrlKey || e.metaKey || e.altKey || on?.closest('input, textarea, select, [contenteditable]')) return;
      if (e.key === 'Enter' && !on?.closest('button, a, summary')) onSame();
      else if (e.key.toLowerCase() === 'f') onFix();
      else if (e.key.toLowerCase() === 's' && onSkip) onSkip();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onSame, onFix, onSkip]);
  return (
    <div className="ask" role="group" aria-label="One part at a time">
      <div className="ask-head">
        <span>{compare ? 'Same on your schematic?' : 'One part at a time'}</span>
        <span className="ask-at">
          {onBack && <BackButton onBack={onBack} />}
          {at + 1} of {total}
        </span>
      </div>
      {parts && onPick && parts.length > 1 && parts.length <= 40 ? (
        <div className="ask-parts" role="group" aria-label={`${done} of ${total} parts checked. Go to a part`}>
          {parts.map((p) => (
            <button key={p.key} type="button" title={p.label} aria-label={`${p.label}${p.done ? ', checked' : ''}`} aria-current={p.key === current ? 'true' : undefined} data-done={p.done ? '' : undefined} onClick={() => onPick(p.key)} />
          ))}
        </div>
      ) : (
        <progress className="ask-bar" value={done} max={total} aria-label="Parts checked" />
      )}
      <div className="ask-body" aria-live="polite">
        <strong>{name}</strong>
        <PinList pins={pins} board={board} />
      </div>
      <div className="doubt-actions">
        <button className="btn next" title="Enter" onClick={onSame}>
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 8.6L6.4 12L13 4.6" />
          </svg>
          {compare ? 'Same as mine' : 'Looks right'}
        </button>
        <button className="btn" title="F" onClick={onFix}>
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 13L3.6 10.2L10.6 3.2A1.5 1.5 0 0 1 12.8 5.4L5.8 12.4Z" />
          </svg>
          Fix it
        </button>
        {onSkip && (
          <button className="btn ask-skip" title="S" onClick={onSkip}>
            Later
          </button>
        )}
      </div>
    </div>
  );
}
