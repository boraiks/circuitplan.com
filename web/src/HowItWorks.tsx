import { BuildArt, CheckArt, SnapArt } from './StartArt.tsx';

const STEPS = [
  { t: 'Snap', d: 'Take a photo of the schematic, or use a screenshot.', art: <SnapArt /> },
  { t: 'Check', d: 'Tap anything that was read wrong and fix it.', art: <CheckArt /> },
  { t: 'Build', d: 'Place one part at a time. Green rings show where.', art: <BuildArt /> },
];

export function HowItWorks() {
  return (
    <section className="how" id="how" aria-labelledby="how-title">
      <h2 id="how-title">How it works</h2>
      <ol className="how-steps">
        {STEPS.map((s, i) => (
          <li key={s.t}>
            <span className="how-n" aria-hidden="true">
              {i + 1}
            </span>
            {s.art}
            <h3>{s.t}</h3>
            <p>{s.d}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}
