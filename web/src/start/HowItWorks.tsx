import { Suspense } from 'react';
import { lazily } from '../lazily.ts';
import { CheckUI, SnapUI } from './StepArt.tsx';

// The last card's 3D guide needs the catalog, so it comes after the page; its card keeps its size.
const BuildDemo = lazily(() => import('./BuildDemo.tsx').then((m) => m.BuildDemo));

const STEPS = [
  { t: 'Snap', d: 'Take a photo of the schematic, use a screenshot, or open an LTspice, KiCad or SPICE netlist file. No schematic? Pick your modules in Connect.', art: <SnapUI /> },
  { t: 'Check', d: 'Tap anything that was read wrong and fix it.', art: <CheckUI /> },
  { t: 'Build', d: 'Place one part at a time. Green rings show where.', art: (
      <Suspense fallback={null}>
        <BuildDemo />
      </Suspense>
    ),
  },
];

// Three cards: each step as the app shows it (the last one in the real 3D guide), on a
// panel of dotted paper, then the step in words. An arrow leads from card to card.
export function HowItWorks() {
  return (
    <section className="how" id="how" aria-labelledby="how-title">
      <div className="how-head">
        <h2 id="how-title">How it works</h2>
        <p>Three steps from the sheet on your desk to a working circuit.</p>
      </div>
      <ol className="how-steps">
        {STEPS.map((s, i) => (
          <li key={s.t}>
            <div className="how-art">{s.art}</div>
            {i > 0 && (
              <span className="how-next" aria-hidden="true">
                <svg viewBox="0 0 20 20">
                  <path d="M4 10h11m-4.5-4.5L15 10l-4.5 4.5" />
                </svg>
              </span>
            )}
            <div className="how-text">
              <h3>
                <span className="how-n" aria-hidden="true">
                  {i + 1}
                </span>
                {s.t}
              </h3>
              <p>{s.d}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
