import { useState } from 'react';
import { STEP_GROUPS } from '../../core/src/steps.ts';
import type { BuildStep } from '../../core/src/steps.ts';
import { PartIcon } from './PartIcon.tsx';
import { RailPicker } from './RailPicker.tsx';
import type { RailOrder } from '../../core/src/board.ts';

interface Props {
  steps: BuildStep[];
  index: number;
  onBack: () => void;
  onNext: () => void;
  // The student's board. Building starts once they have said what it looks like.
  rails: RailOrder | undefined;
  onRails: (order: RailOrder) => void;
  // Not there when the board can't be shown.
  onPicture?: () => void;
  onNew: () => void;
}

// One step, read the way a flat-pack manual is read: the big number, the part you need
// in your hand, where it goes, and as few words as possible.
export function StepCard({ steps, index, onBack, onNext, rails, onRails, onPicture, onNew }: Props) {
  const step = steps[index];
  const currentGroup = STEP_GROUPS.indexOf(step.group);
  const last = index === steps.length - 1;
  const showPicker = () => document.querySelector('.rails-pick')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  const [checked, setChecked] = useState<Record<string, boolean>>({});

  return (
    <section className="panel step-panel" aria-live="polite">
      <div className="groups">
        {STEP_GROUPS.map((g, i) => (
          <span key={g} className={`group${i === currentGroup ? ' current' : i < currentGroup ? ' done' : ''}`}>
            {g}
          </span>
        ))}
      </div>
      <div className="progress" aria-hidden="true">
        <div style={{ width: `${((index + 1) / steps.length) * 100}%` }} />
      </div>

      <div className="step-head">
        {step.finish ? (
          <svg className="finish-tick" width="64" height="64" viewBox="0 0 64 64" aria-hidden="true">
            <circle className="finish-wave" cx="32" cy="32" r="30" fill="none" stroke="var(--accent)" strokeWidth="3" />
            <circle cx="32" cy="32" r="28" fill="none" stroke="var(--accent-soft)" strokeWidth="4" />
            <circle className="finish-ring" cx="32" cy="32" r="28" pathLength={1} transform="rotate(-90 32 32)" fill="none" stroke="var(--accent)" strokeWidth="4" />
            <circle className="finish-disc" cx="32" cy="32" r="30" fill="var(--accent)" />
            <path className="finish-mark" d="M19 33l9 9 18-20" pathLength={1} fill="none" stroke="#fff" strokeWidth="5.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        ) : (
          <div className="step-num" aria-label={`Step ${index + 1} of ${steps.length}`}>
            {index + 1}
            <span>/{steps.length}</span>
          </div>
        )}
        <div>
          <h1 className="title">{step.title}</h1>
          <div className="detail">{step.detail}</div>
        </div>
      </div>

      {/* Where it goes comes first: on a phone it must be visible without scrolling. */}
      {step.at.length > 0 && (
        <div className="at">
          {step.at.map((a, i) => (
            <span key={a + i} style={{ display: 'contents' }}>
              {i > 0 && step.at.length === 2 && step.item && step.group !== 'Chips' && <span className="to">→</span>}
              <span className="chip">{a}</span>
            </span>
          ))}
        </div>
      )}
      {step.need && step.need.kind !== 'supply' && (
        <div className="need">
          <PartIcon item={step.need} size={64} />
          <div>
            <div className="need-count">1×</div>
            <div className="need-label">{step.need.kind === 'wire' && step.need.colour !== 'other' ? `${step.need.colour} jumper wire` : step.need.label}</div>
          </div>
        </div>
      )}

      {index === 0 && <RailPicker chosen={rails} onChoose={onRails} />}
      {step.kit && (
        <ul className="kit">
          {step.kit.map((k) => (
            <li key={k.kind + k.label + (k.colour ?? '')} data-wide={k.label.length > 20 ? '' : undefined}>
              <PartIcon item={k} size={52} />
              <span className="kit-count">{k.count}×</span>
              <span className="kit-label">{k.kind === 'wire' ? `${k.colour === 'other' ? 'Other colour' : k.colour![0].toUpperCase() + k.colour!.slice(1)} wire` : k.label}</span>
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
        </div>
      )}
      <div className="actions">
        <button className="btn back" onClick={onBack} disabled={index === 0}>
          Back
        </button>
        <button className="btn next" onClick={!rails ? showPicker : last ? onNew : onNext}>
          {last ? 'New schematic' : !rails ? 'Set up your board' : index === 0 ? 'Start building' : 'Next'}
        </button>
      </div>
    </section>
  );
}
