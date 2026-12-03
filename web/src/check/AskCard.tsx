import type { PinWords } from '../../../core/src/describe.ts';
import { listed } from '../../../core/src/naming.ts';

interface Props {
  // "R1, 220"
  name: string;
  pins: PinWords[];
  done: number;
  total: number;
  // Whether there is a schematic to compare it with.
  compare: boolean;
  onSame: () => void;
  onFix: () => void;
}

const where = (to: string[]) => (to.length ? listed(to) : 'nothing');

// What a part is joined to: one sentence for a part whose legs are the same, otherwise leg by leg.
export function PinList({ pins }: { pins: PinWords[] }) {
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
      {!few && free.length > 0 && <li className="pin-free">No wire: {listed(free.map((p) => p.name))}</li>}
    </ul>
  );
}

export const PinTag = ({ p }: { p: PinWords }) => (
  <span className="pin-tag">
    {p.number !== undefined && <i>{p.number}</i>}
    {p.name || `leg ${p.pin.slice(p.pin.indexOf('.') + 1)}`}
  </span>
);

// One part at a time, ringed in both pictures: is it the same on the student's schematic?
export function AskCard({ name, pins, done, total, compare, onSame, onFix }: Props) {
  return (
    <div className="ask" role="group" aria-label="One part at a time">
      <div className="ask-head">
        <span>{compare ? 'Same on your schematic?' : 'One part at a time'}</span>
        <span>
          {done + 1} of {total}
        </span>
      </div>
      <progress className="ask-bar" value={done} max={total} aria-label="Parts checked" />
      <div className="ask-body" aria-live="polite">
        <strong>{name}</strong>
        <PinList pins={pins} />
      </div>
      <div className="doubt-actions">
        <button className={compare ? 'btn next' : 'btn'} onClick={onSame}>
          {compare ? 'Same as mine' : 'Looks right'}
        </button>
        <button className="btn" onClick={onFix}>
          Fix it
        </button>
      </div>
    </div>
  );
}
