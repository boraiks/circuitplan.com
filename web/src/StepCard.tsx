import { Fragment, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { groupOrder } from '../../core/src/steps.ts';
import type { BuildStep, KitItem } from '../../core/src/steps.ts';
import { FinishTick } from './FinishTick.tsx';
import { PartIcon } from './PartIcon.tsx';
import { useUpright } from './phone.ts';
import { edgesOf, RailPicker, rowsDown } from './RailPicker.tsx';
import type { BoardLook } from './RailPicker.tsx';
import { WirePicker } from './WirePicker.tsx';
import { BoardPicker } from './BoardPicker.tsx';
import type { BoardSize } from './work.ts';
import type { WireStyle } from '../../core/src/place.ts';
import type { FlatChoice } from './WirePicker.tsx';

interface Props {
  steps: BuildStep[];
  index: number;
  onBack: () => void;
  onNext: () => void;
  // Straight to a step: the first, the last, or the first of a group.
  onJump: (index: number) => void;
  // How far the student can go: only the first step until they have said what their board is like.
  reach: number;
  // The steps go by on their own.
  passing?: boolean;
  // The student's board, as much as they have said of it. Building starts once they have said
  // all of what it looks like.
  board: Partial<BoardLook>;
  onBoard: (look: BoardLook) => void;
  // And which wires they build with, and whether flat ones fit.
  wires: WireStyle;
  onWires: (wires: WireStyle) => void;
  flat: FlatChoice;
  // And how big it is; a circuit too big for a half-size board says so.
  size: BoardSize;
  onSize: (size: BoardSize) => void;
  sizeNote?: string;
  // Every step on paper.
  onPrint: () => void;
  // Not there when the board can't be shown.
  onPicture?: () => void;
  // Asked on the last step: did it work?
  feedback?: ReactNode;
  // The last step's button asks what to do with the build before leaving it.
  onFinish: () => void;
}

const Arrow = ({ to }: { to: 'first' | 'last' }) => (
  <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
    <path d={to === 'first' ? 'M4 4v10M14 4 8 9l6 5' : 'M14 4v10M4 4l6 5-6 5'} />
  </svg>
);

// A name that would not fit in a narrow box, or only cut in two.
// A wire by its colour; one with a female end, for a board's pin, says so, and so does a flat one.
const female = (k: KitItem) => k.label.startsWith('Female-to-male');
const flat = (k: KitItem) => k.label.startsWith('Flat');
const wireKind = (k: KitItem, jumper: string) => (female(k) ? `female-to-male ${jumper}` : flat(k) ? 'flat wire' : jumper);
const colourOf = (k: KitItem) => (k.colour === 'other' ? 'Other colour' : k.colour![0].toUpperCase() + k.colour!.slice(1));
const kitLabel = (k: KitItem) => (k.kind !== 'wire' ? k.label : `${colourOf(k)} ${wireKind(k, 'wire')}`);

// One step, read the way a flat-pack manual is read: the big number, the part you need
// in your hand, where it goes, and as few words as possible.
export function StepCard({ steps, index, onBack, onNext, onJump, reach, passing = false, board, onBoard, wires, onWires, flat, size, onSize, sizeNote, onPrint, onPicture, feedback, onFinish }: Props) {
  const step = steps[index];
  const { rails, lettering } = board;
  const ready = !!rails && !!lettering;
  const groups = groupOrder(steps);
  const currentGroup = groups.indexOf(step.group);
  const last = index === steps.length - 1;
  // Going on before the board is told: the picker comes into view and says what it still needs,
  // and the keys go to the first question left.
  const [nudge, setNudge] = useState(0);
  const showPicker = () => {
    setNudge((n) => n + 1);
    const picker = document.querySelector('.rails-pick');
    picker?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    picker?.querySelector<HTMLButtonElement>('.edge[data-open] button')?.focus({ preventScroll: true });
  };
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  // A phone asks about the board on a screen of its own, before the parts.
  const upright = useUpright();
  const [told, setTold] = useState(ready);
  const asking = index === 0 && upright && !told;
  // The card stays, with its bar and its buttons; what it says is new, from the top.
  const card = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (card.current) card.current.scrollTop = 0;
  }, [index]);

  return (
    <section ref={card} className="panel step-panel step-card" aria-live={passing ? 'off' : 'polite'} data-first={index === 0 ? '' : undefined}>
      <div className="groups">
        {/* Each group is a way into the steps: tap one to go to its first step. */}
        {groups.map((g, i) => {
          const at = steps.findIndex((s) => s.group === g);
          return (
            <button
              key={g}
              type="button"
              className={`group${i === currentGroup ? ' current' : i < currentGroup ? ' done' : ''}`}
              aria-current={i === currentGroup ? 'step' : undefined}
              disabled={at > reach}
              title={at > reach ? 'Set up your board first' : `Go to ${g}`}
              onClick={() => onJump(at)}
            >
              {g}
            </button>
          );
        })}
      </div>
      <div className="progress" aria-hidden="true">
        <div style={{ width: `${((index + 1) / steps.length) * 100}%` }} />
      </div>

      <Fragment key={index}>
      <div className="step-head">
        {step.finish ? (
          <FinishTick />
        ) : (
          <div className="step-num" aria-label={`Step ${index + 1} of ${steps.length}`}>
            {index + 1}
            <span>/{steps.length}</span>
          </div>
        )}
        <div>
          <h1 className="title">{asking ? 'Your breadboard' : step.title}</h1>
          <div className="detail">{asking ? 'So the pictures look like yours' : step.detail}</div>
        </div>
      </div>

      {/* Where it goes and what to pick up: on a phone the picture stands beside the name. */}
      <div className="place">
        {step.at.length > 0 && (
          <div className="at">
            {step.at.map((a, i) => (
              <span key={a + i} style={{ display: 'contents' }}>
                {i > 0 && step.at.length === 2 && step.item && step.group !== 'Chips' && <span className="to">→</span>}
                <span className="chip">
                {a.split(' (')[0]}
                {a.includes(' (') && <span className="chip-more"> ({a.split(' (')[1]}</span>}
              </span>
              </span>
            ))}
          </div>
        )}
        {step.need && step.need.kind !== 'supply' && (
          <div className="need">
            <PartIcon item={step.need} size={64} />
            <div>
              <div className="need-count">1×</div>
              <div className="need-label">{step.need.kind === 'wire' && step.need.colour !== 'other' ? `${step.need.colour} ${wireKind(step.need, 'jumper wire')}` : step.need.label}</div>
            </div>
          </div>
        )}
      </div>

      {index === 0 && (asking || !upright) && (
        <>
          <BoardPicker chosen={size} onChoose={onSize} note={sizeNote} />
          <RailPicker chosen={board} onChoose={onBoard} nudge={nudge} />
          <WirePicker chosen={wires} onChoose={onWires} flat={flat} />
        </>
      )}
      {index === 0 && upright && !asking && rails && lettering && (
        <button className="board-told" onClick={() => setTold(false)}>
          <span>
            {size === 'half-400' && !sizeNote ? 'Half-size board' : 'Full-size board'}, {edgesOf(rails).top === 'red' ? 'red' : 'blue'} at the top edge, {edgesOf(rails).bottom} at the bottom, rows {rowsDown(lettering)} from the top. {wires === 'flat' ? 'Flat' : 'Jumper'} wires.
          </span>
          <span className="board-change">Change</span>
        </button>
      )}
      {index === 0 && !asking && (
        <button className="print-steps" onClick={onPrint}>
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round">
            <path d="M4 6V2h8v4M4 12H2.5V6.5h11V12H12M4 9.5h8V14H4z" />
          </svg>
          Print every step for the lab
        </button>
      )}
      {step.kit && !asking && (
        <ul className="kit">
          {step.kit.map((k) => (
            <li key={k.kind + k.label + (k.colour ?? '')}>
              <PartIcon item={k} size={52} />
              <span className="kit-count">{k.count}×</span>
              <span className="kit-label">{kitLabel(k)}</span>
            </li>
          ))}
        </ul>
      )}

      {step.notes.length > 0 && (
        <ul className="notes">
          {step.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}
      {step.checklist && (
        <div className="checklist">
          {step.checklist.map((c) => (
            <label key={c}>
              <input type="checkbox" checked={!!checked[c]} onChange={(e) => setChecked({ ...checked, [c]: e.target.checked })} />
              <span>{c}</span>
            </label>
          ))}
        </div>
      )}
      {step.finish && (
        <div className="finish">
          {step.finish.see.length > 0 ? step.finish.see.map((x) => <p key={x} className="finish-see">{x}</p>) : <p className="finish-see">Compare it with what your lab sheet says.</p>}
          <details>
            <summary>{step.finish.see.length > 0 ? "It doesn't do that?" : "It doesn't work?"}</summary>
            <ul className="notes">
              {step.finish.look.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
          </details>
          {onPicture && (
            <button className="finish-picture" onClick={onPicture}>
              Save a picture of the board
            </button>
          )}
          {feedback}
        </div>
      )}
      </Fragment>
      <div className="actions">
        <button className="btn jump" onClick={() => onJump(0)} disabled={index === 0} aria-label="First step" title="First step (Home)">
          <Arrow to="first" />
        </button>
        <button className="btn back" onClick={onBack} disabled={index === 0}>
          Back
        </button>
        <button className="btn next" onClick={!ready ? showPicker : asking ? () => setTold(true) : last ? onFinish : onNext}>
          {last ? 'Finish' : asking ? 'Next' : !ready ? 'Set up your board' : index === 0 ? 'Start building' : 'Next'}
        </button>
        <button className="btn jump" onClick={() => onJump(reach)} disabled={index >= reach} aria-label="Last step" title="Last step (End)">
          <Arrow to="last" />
        </button>
      </div>
    </section>
  );
}
