import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { CheckResult } from '../../../core/src/checks.ts';
import type { FaultCheck } from '../../../core/src/faults.ts';
import { groupOrder, sheetName } from '../../../core/src/steps.ts';
import type { BuildStep, KitItem } from '../../../core/src/steps.ts';
import { FindingList, movedChecks } from '../check/Findings.tsx';
import { BUTTONS, SAYS } from '../connect/texts.ts';
import { FinishTick } from '../FinishTick.tsx';
import { FaultList } from './FaultList.tsx';
import { PartIcon } from './PartIcon.tsx';
import { useUpright } from '../phone.ts';
import { RailPicker } from './RailPicker.tsx';
import type { BoardLook } from './RailPicker.tsx';
import { WirePicker } from './WirePicker.tsx';
import type { WireStyle } from '../../../core/src/place.ts';
import type { FlatChoice } from './WirePicker.tsx';

interface Props {
  steps: BuildStep[];
  index: number;
  onBack: () => void;
  onNext: () => void;
  // Back from the first thing the build shows: to where it was opened from.
  onLeave?: () => void;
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
  // On the last step: the line of the list of what to check that the board shows the part of.
  pointed?: FaultCheck;
  // Neither is there when the board can't be shown.
  onPoint?: (check: FaultCheck | undefined) => void;
  onPicture?: () => void;
  // Asked on the last step: did it work?
  feedback?: ReactNode;
  // It was put together on the Connect screen, by the student or whoever sent it, and `onNew` goes there.
  connected: boolean;
  // There is no lab sheet to compare it with, also where someone else put it together there and sent a link.
  labelled: boolean;
  onNew: () => void;
  // The colour the board shows this step's wire in, where Connect picked it.
  wireColour?: string;
  // What the checks said of the circuit, said once more before the power goes on.
  findings?: CheckResult[];
  // What a student who built it before has to move first: at the first step, and before the power goes on.
  moved?: string[];
}

// A name that would not fit in a narrow box, or only cut in two.
// A wire by its colour; one with a female end, for a board's pin, says so, and so does a flat one.
const female = (k: KitItem) => k.label.startsWith('Female-to-male');
const flat = (k: KitItem) => k.label.startsWith('Flat');
const wireKind = (k: KitItem, jumper: string) => (female(k) ? `female-to-male ${jumper}` : flat(k) ? 'flat wire' : jumper);
const colourOf = (k: KitItem) => (k.colour === 'other' ? 'Other colour' : k.colour![0].toUpperCase() + k.colour!.slice(1));
const kitLabel = (k: KitItem) => (k.kind !== 'wire' ? k.label : `${colourOf(k)} ${wireKind(k, 'wire')}`);

// One step, read the way a flat-pack manual is read: the big number, the part you need
// in your hand, where it goes, and as few words as possible.
export function StepCard({ steps, index, onBack, onNext, onLeave, passing = false, board, onBoard, wires, onWires, flat, pointed, onPoint, onPicture, feedback, connected, labelled, onNew, wireColour, findings = [], moved = [] }: Props) {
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
  // A phone asks about the board on a screen of its own, before the parts. Back from the parts goes there again.
  const upright = useUpright();
  const [told, setTold] = useState(ready);
  const asking = index === 0 && upright && !told;
  // Past the parts, that has been answered, however it was passed.
  useEffect(() => {
    if (index > 0) setTold(true);
  }, [index]);
  const parts = index === 0 && upright && !asking;
  const askAgain = useRef(false);
  const back = () => {
    if (index > 0) return onBack();
    if (!parts) return onLeave?.();
    askAgain.current = true;
    setTold(false);
  };
  // The card stays, with its bar and its buttons; what it says is new, from the top.
  const card = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (card.current) card.current.scrollTop = 0;
    // The keys go to the first answer, which can be changed there.
    if (asking && askAgain.current) card.current?.querySelector<HTMLButtonElement>('.rails-pick button[aria-pressed="true"]')?.focus({ preventScroll: true });
    askAgain.current = false;
  }, [index, asking]);

  return (
    <section ref={card} className="panel step-panel step-card" aria-live={passing ? 'off' : 'polite'} data-first={index === 0 ? '' : undefined}>
      <div className="groups">
        {groups.map((g, i) => (
          <span key={g} className={`group${i === currentGroup ? ' current' : i < currentGroup ? ' done' : ''}`}>
            {g}
          </span>
        ))}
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
          <div className="detail">{asking ? 'Make the pictures look like yours' : step.detail}</div>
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
            <PartIcon item={step.need} size={64} tint={wireColour} />
            <div>
              <div className="need-count">1×</div>
              <div className="need-label">{step.need.kind === 'wire' && step.need.colour !== 'other' ? `${step.need.colour} ${wireKind(step.need, 'jumper wire')}` : step.need.label}</div>
            </div>
          </div>
        )}
      </div>

      {index === 0 && moved.length > 0 && <FindingList checks={movedChecks(moved)} />}
      {index === 0 && (asking || !upright) && (
        <>
          <RailPicker chosen={board} onChoose={onBoard} nudge={nudge} />
          <WirePicker chosen={wires} onChoose={onWires} flat={flat} />
        </>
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
      {step.checklist && findings.length + moved.length > 0 && <FindingList checks={[...movedChecks(moved), ...findings]} />}
      {step.checklist && (
        <div className="checklist">
          {step.checklist.map((c) => (
            <Fragment key={c}>
              <label>
                <input type="checkbox" checked={!!checked[c]} onChange={(e) => setChecked({ ...checked, [c]: e.target.checked })} />
                <span>{c}</span>
              </label>
              {/* In a tab of their own: the board stays open. */}
              {c === step.compare?.line && (
                <div className="datasheets">
                  {step.compare.sheets.map((s) => (
                    <a key={s.refs[0]} href={s.url} target="_blank" rel="noreferrer">
                      {sheetName(s)}
                    </a>
                  ))}
                </div>
              )}
            </Fragment>
          ))}
        </div>
      )}
      {step.finish && (
        <div className="finish">
          {step.finish.see.length > 0 ? step.finish.see.map((x) => <p key={x} className="finish-see">{x}</p>) : <p className="finish-see">{labelled ? SAYS.finish : 'Compare it with your lab sheet.'}</p>}
          <FaultList
            title={step.finish.see.length > 0 ? "It doesn't do that?" : "It doesn't work?"}
            checks={step.finish.checks}
            checked={checked}
            onCheck={(text, on) => setChecked({ ...checked, [text]: on })}
            pointed={pointed}
            onPoint={onPoint}
          />
          {onPicture && (
            <button className="finish-picture" onClick={onPicture}>
              Save picture
            </button>
          )}
          {feedback}
        </div>
      )}
      </Fragment>
      <div className="actions">
        <button className="btn back" onClick={back} disabled={index === 0 && !parts && !onLeave}>
          Back
        </button>
        <button className="btn next" onClick={!ready ? showPicker : asking ? () => setTold(true) : last ? onNew : onNext}>
          {last ? (connected ? BUTTONS.again : 'New schematic') : asking ? 'Next' : !ready ? 'Your board' : index === 0 ? 'Start building' : 'Next'}
        </button>
      </div>
    </section>
  );
}
