import { Suspense } from 'react';
import { lazily } from '../lazily.ts';
import { ConnectIcon } from '../connect/ConnectIcon.tsx';
import { CheckUI, PickUI, SnapUI, WiresUI } from './StepArt.tsx';

// The last card's 3D guide needs the catalog, so it comes after the page; its card keeps its size.
const BuildDemo = lazily(() => import('./BuildDemo.tsx').then((m) => m.BuildDemo));

const STEPS = [
  { t: 'Snap', d: 'Take a photo of the schematic, use a screenshot, or open an LTspice, KiCad or SPICE netlist file.', art: <SnapUI /> },
  { t: 'Check', d: 'Tap anything that was read wrong and fix it.', art: <CheckUI /> },
  { t: 'Build', d: 'Place one part at a time. Green rings show where.', art: (
      <Suspense fallback={null}>
        <BuildDemo />
      </Suspense>
    ),
  },
];

const CONNECT = [
  { d: 'Pick your board and modules.' },
  { d: 'See which wire goes where.' },
  { d: 'Build it step by step.' },
];

const Next = () => (
  <span className="how-next" aria-hidden="true">
    <svg viewBox="0 0 20 20">
      <path d="M4 10h11m-4.5-4.5L15 10l-4.5 4.5" />
    </svg>
  </span>
);

// Three cards: each step as the app shows it (the last one in the real 3D guide), on a
// panel of dotted paper, then the step in words. An arrow leads from card to card.
// Under them the second way in, for modules without a schematic: one wide card of the same kind.
export function HowItWorks({ onConnect }: { onConnect: () => void }) {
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
            {i > 0 && <Next />}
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
      <div className="how-connect">
        <div className="how-art">
          <PickUI />
          <Next />
          <WiresUI />
        </div>
        <div className="how-text">
          <h3>No schematic?</h3>
          <ol>
            {CONNECT.map((s, i) => (
              <li key={s.d}>
                <span className="how-n" aria-hidden="true">
                  {i + 1}
                </span>
                {s.d}
              </li>
            ))}
          </ol>
          <button className="sheet-go sheet-connect" onClick={onConnect}>
            <ConnectIcon />
            Connect
          </button>
        </div>
      </div>
    </section>
  );
}
