import { useState } from 'react';
import { STEP_GROUPS } from '../../core/src/steps.ts';
import type { BuildStep } from '../../core/src/steps.ts';
import { PartIcon } from './PartIcon.tsx';

interface Props {
  steps: BuildStep[];
  index: number;
  onBack: () => void;
  onNext: () => void;
}

// One step, read the way a flat-pack manual is read: the big number, the part you need
// in your hand, where it goes, and as few words as possible.
export function StepCard({ steps, index, onBack, onNext }: Props) {
  const step = steps[index];
  const currentGroup = STEP_GROUPS.indexOf(step.group);
  const last = index === steps.length - 1;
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
        <div className="step-num" aria-label={`Step ${index + 1} of ${steps.length}`}>
          {index + 1}
          <span>/{steps.length}</span>
        </div>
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
              {i > 0 && step.at.length === 2 && step.group !== 'Chips' && <span className="to">→</span>}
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

      {step.kit && (
        <ul className="kit">
          {step.kit.map((k) => (
            <li key={k.kind + k.label + (k.colour ?? '')}>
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
      {last && (
        <div className="done-mark" aria-hidden="true">
          <svg width="44" height="44" viewBox="0 0 44 44">
            <circle cx="22" cy="22" r="20" fill="var(--accent-soft)" />
            <path d="M13 22.5l6 6 12-13" fill="none" stroke="var(--accent)" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <span>That's the whole build.</span>
        </div>
      )}
      <div className="actions">
        <button className="btn back" onClick={onBack} disabled={index === 0}>
          Back
        </button>
        <button className="btn next" onClick={onNext} disabled={last}>
          {last ? 'Done' : index === 0 ? 'Start building' : 'Next'}
        </button>
      </div>
    </section>
  );
}
