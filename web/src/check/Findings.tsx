// What the checks found, for a student who came only to have a schematic checked: one line saying
// how much there is, then what to fix, what is worth a look and what could not be checked, each
// one marked on the drawing too. Never a tick and never "ready": the checks look for common
// mistakes, they don't say a circuit works.

import type { Circuit } from '../../../core/src/circuit.ts';
import { verdictOf } from '../../../core/src/findings.ts';
import type { Findings } from '../../../core/src/findings.ts';
import { ShareButton } from '../ShareButton.tsx';

// The parts with something to fix or to look at, for the marks on the drawing: what is to fix wins.
export function flaggedOf(f: Findings): Record<string, 'fix' | 'look'> {
  const out: Record<string, 'fix' | 'look'> = {};
  for (const x of f.look) for (const r of x.refs) out[r] = 'look';
  for (const x of f.fix) for (const r of x.refs) out[r] = 'fix';
  return out;
}

// The line at the top: how many there are, or that nothing was found and what that means. While the
// photo may still be misread, that is said under what was found.
export function Verdict({ findings, misread }: { findings: Findings; misread?: boolean }) {
  const none = findings.fix.length + findings.look.length === 0;
  return (
    <div className="verdict" role="status" data-found={none ? undefined : findings.fix.length ? 'fix' : 'look'}>
      <strong>{none ? `${verdictOf(findings)}.` : verdictOf(findings)}</strong>
      {none ? <span>That doesn't prove it works.</span> : misread && <span>We may have misread your photo. Compare it first.</span>}
    </div>
  );
}

// The findings, group by group. Tapping one picks its part, as everywhere on this screen.
export function FindingList({ findings, onPick }: { findings: Findings; onPick: (ref: string) => void }) {
  return (
    <>
      {findings.fix.length > 0 && (
        <section className="findings" aria-label="Fix these">
          <h2>Fix these</h2>
          <ul className="checks">
            {findings.fix.map((x) => (
              <li key={x.message} className="danger">
                <button onClick={() => x.refs[0] && onPick(x.refs[0])}>
                  {x.severity === 'danger' && <strong>Danger </strong>}
                  {x.message}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {findings.look.length > 0 && (
        <section className="findings" aria-label="Worth a look">
          <h2>Worth a look</h2>
          <ul className="checks">
            {findings.look.map((x) => (
              <li key={x.message} className="warning">
                <button onClick={() => x.refs[0] && onPick(x.refs[0])}>{x.message}</button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {findings.unchecked.length > 0 && (
        <section className="findings" aria-label="Not checked">
          <h2>Not checked</h2>
          <ul className="unchecked">
            {findings.unchecked.map((u) => (
              <li key={u.message}>{u.message}</li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

// Always under the findings: how they come about, and what can be done next.
export function CheckFoot({ circuit, onBreadboard, blocked }: { circuit: Circuit; onBreadboard: () => void; blocked?: string }) {
  return (
    <>
      <p className="how-we-check">How we check: rules about parts and wires, from each part's datasheet. No simulation.</p>
      <div className="actions check-actions">
        <div style={{ flex: 1 }}>
          {blocked && <div className="field-error">{blocked}</div>}
          <button className="btn next" style={{ width: '100%' }} onClick={onBreadboard}>
            Breadboard it
          </button>
        </div>
        <ShareButton circuit={circuit} check />
      </div>
    </>
  );
}
