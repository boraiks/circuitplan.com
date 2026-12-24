// On the last step, for a circuit that doesn't work: what to check, one short line each, to tick off.
// "Show" shows that part on the board as its own step does, while the list stays where it is.

import { useEffect } from 'react';
import type { FaultCheck } from '../../../core/src/faults.ts';

interface Props {
  title: string;
  checks: FaultCheck[];
  checked: Record<string, boolean>;
  onCheck: (text: string, on: boolean) => void;
  // The line whose part the board shows. Without a board there is nothing to show it on.
  pointed?: FaultCheck;
  onPoint?: (check: FaultCheck | undefined) => void;
}

export function FaultList({ title, checks, checked, onCheck, pointed, onPoint }: Props) {
  // The board is whole again when the student leaves the last step.
  useEffect(() => () => onPoint?.(undefined), [onPoint]);
  return (
    <details className="faults" onToggle={(e) => !e.currentTarget.open && onPoint?.(undefined)}>
      <summary>{title}</summary>
      <div className="checklist">
        {checks.map((check) => {
          const { text, step } = check;
          const shown = pointed?.text === text;
          return (
            <div key={text} className="fault">
              <label>
                <input type="checkbox" checked={!!checked[text]} onChange={(e) => onCheck(text, e.target.checked)} />
                <span>{text}</span>
              </label>
              {step !== undefined && onPoint && (
                <button className="btn small" aria-label={`Show: ${text}`} aria-pressed={shown} onClick={() => onPoint(shown ? undefined : check)}>
                  Show
                </button>
              )}
            </div>
          );
        })}
      </div>
      {checks.every((c) => checked[c.text]) && (
        <p className="faults-done" role="status">
          Still wrong? Use "Something was wrong" below.
        </p>
      )}
    </details>
  );
}
