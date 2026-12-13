// The debug page (open the app with ?debug): circuits that crowd the board on purpose,
// each shown as the finished board in 3D, so you can see how parts and wires on the same
// pins actually look. The same circuits run in core/test/stress.test.ts. With &wires=flat, laid
// out for flat wires.

import { useEffect, useMemo, useState } from 'react';
import type { Circuit } from '../../core/src/circuit.ts';
import type { Placement } from '../../core/src/place.ts';
import type { BuildStep } from '../../core/src/steps.ts';
import { validateCircuit } from '../../core/src/validate.ts';
import { verifyPlacement } from '../../core/src/verify.ts';
import { catalog, prepare, sampleCircuit } from './data.ts';
import { SceneView } from './SceneView.tsx';
import type { ViewMode } from './scene/BoardScene.ts';

const files = import.meta.glob('../../fixtures/stress/*.json', { eager: true, import: 'default' });

interface Case {
  id: string;
  circuit: Circuit;
}

const CASES: Case[] = [
  { id: 'example', circuit: sampleCircuit },
  ...Object.entries(files).map(([path, c]) => ({ id: path.split('/').pop()!.replace('.json', ''), circuit: c as Circuit })),
];

type Result =
  | { ok: true; placement: Placement; steps: BuildStep[]; problems: string[]; ms: number }
  | { ok: false; problems: string[] };

const WIRES = new URLSearchParams(window.location.search).get('wires') === 'flat' ? 'flat' : 'jumper';

function run(circuit: Circuit): Result {
  const invalid = validateCircuit(circuit, catalog).map((i) => i.message);
  if (invalid.length) return { ok: false, problems: invalid };
  const t = performance.now();
  try {
    const { placement, steps } = prepare(circuit, undefined, WIRES);
    const ms = Math.round(performance.now() - t);
    return { ok: true, placement, steps, ms, problems: verifyPlacement(circuit, catalog, placement).map((i) => `${i.code}: ${i.message}`) };
  } catch (e) {
    return { ok: false, problems: [e instanceof Error ? e.message : String(e)] };
  }
}

const VIEWS: { id: ViewMode; label: string }[] = [
  { id: 'top', label: 'Top' },
  { id: 'tilted', label: 'Tilted' },
  { id: 'free', label: 'Free 3D' },
];

export function DebugScreen({ onCheck }: { onCheck: (circuit: Circuit) => void }) {
  const [results, setResults] = useState<Record<string, Result>>({});
  const [selected, setSelected] = useState(CASES[1]?.id ?? CASES[0].id);
  const [view, setView] = useState<ViewMode>('tilted');
  const [step, setStep] = useState<number | null>(null);

  // Lay every case out one at a time, so the page stays responsive while they run.
  useEffect(() => {
    let cancelled = false;
    let i = 0;
    const next = () => {
      if (cancelled || i >= CASES.length) return;
      const c = CASES[i++];
      const r = run(c.circuit);
      setResults((all) => ({ ...all, [c.id]: r }));
      setTimeout(next, 0);
    };
    setTimeout(next, 0);
    return () => {
      cancelled = true;
    };
  }, []);

  const current = CASES.find((c) => c.id === selected)!;
  const result = results[selected];
  const last = result?.ok ? result.steps.length - 1 : 0;
  const index = Math.min(step ?? last, last);
  const stepTitle = useMemo(() => (result?.ok ? result.steps[index]?.title : ''), [result, index]);

  return (
    <main className="main debug">
      <section className="panel scene-panel" aria-label="Board">
        {result?.ok ? (
          <>
            <SceneView placement={result.placement} steps={result.steps} index={index} view={view} lettering="a-top" />
            <div className="views" role="group" aria-label="View">
              {VIEWS.map((v) => (
                <button key={v.id} aria-pressed={view === v.id} onClick={() => setView(v.id)}>
                  {v.label}
                </button>
              ))}
            </div>
          </>
        ) : (
          <div className="debug-empty">{result ? 'No board: see the problems on the right.' : 'Laying out…'}</div>
        )}
      </section>

      <section className="panel step-panel">
        <div>
          <h1 className="title">Test circuits</h1>
          <div className="detail">Circuits that crowd the board on purpose. Pick one to see its finished board.</div>
        </div>

        <ul className="debug-list">
          {CASES.map((c) => {
            const r = results[c.id];
            const state = !r ? 'wait' : !r.ok ? 'fail' : r.problems.length ? 'warn' : 'ok';
            return (
              <li key={c.id}>
                <button
                  aria-pressed={c.id === selected}
                  onClick={() => {
                    setSelected(c.id);
                    setStep(null);
                  }}
                >
                  <span className="debug-dot" data-state={state} />
                  <span className="debug-name">{c.circuit.title}</span>
                  <span className="debug-meta">
                    {!r ? '…' : r.ok ? `${c.circuit.parts.length} parts · ${r.placement.jumpers.length} wires · ${r.ms} ms` : 'refused'}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>

        {result?.ok && (
          <label className="debug-step">
            <span>
              Step {index + 1} of {result.steps.length}: {stepTitle}
            </span>
            <input type="range" min={0} max={last} value={index} onChange={(e) => setStep(Number(e.target.value))} />
          </label>
        )}

        {result && result.problems.length > 0 && (
          <ul className="issues">
            {result.problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        )}

        <div>
          <button className="btn" onClick={() => onCheck(current.circuit)}>
            Open in Check
          </button>
        </div>
      </section>
    </main>
  );
}
