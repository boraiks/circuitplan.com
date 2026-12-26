// The list of what the checks found, and of what they could not check, the same on the Check and the
// Draw screens: a danger, something to check, or not checked. Tapping one picks its part.

import type { CheckResult } from '../../../core/src/checks.ts';
import type { Unchecked } from '../../../core/src/findings.ts';
import { CALLED } from './says.ts';

interface Props {
  // Dangers first.
  checks?: CheckResult[];
  unchecked?: Unchecked[];
  // Left out where there is nothing to pick.
  onPick?: (ref: string) => void;
}

// What moved of what the student may have built before, as findings: on the Connect screen and in the build.
export const movedChecks = (messages: readonly string[]): CheckResult[] => messages.map((message) => ({ severity: 'warning', code: 'OWN_SUPPLY', message, refs: [] }));

export function FindingList({ checks = [], unchecked = [], onPick }: Props) {
  const rows = [...checks.map((x) => ({ tone: x.severity, message: x.message, ref: x.refs[0] })), ...unchecked.map((u) => ({ tone: 'unchecked' as const, message: u.message, ref: u.ref }))];
  return (
    <ul className="checks">
      {rows.map(({ tone, message, ref }) => (
        <li key={message} className={tone}>
          {onPick ? (
            <button onClick={() => ref && onPick(ref)}>
              <strong>{CALLED[tone]}</strong> {message}
            </button>
          ) : (
            <p>
              <strong>{CALLED[tone]}</strong> {message}
            </p>
          )}
        </li>
      ))}
    </ul>
  );
}
