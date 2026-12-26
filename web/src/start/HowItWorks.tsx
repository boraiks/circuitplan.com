import { Suspense, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { ConnectIcon } from '../connect/ConnectIcon.tsx';
import { lazily } from '../lazily.ts';
import { CheckUI, PickUI, SnapUI, WiresUI } from './StepArt.tsx';

// The last card's 3D guide needs the catalog, so it comes after the page; its card keeps its size.
const BuildDemo = lazily(() => import('./BuildDemo.tsx').then((m) => m.BuildDemo));

interface Step {
  t: string;
  d: string;
  art: ReactNode;
}

// The last card, and the 3D in it, stays when the way is changed, and builds what the two before it show.
const build = (way: 'schematic' | 'modules'): Step => ({ t: 'Build', d: 'Place one part at a time. Green rings show where.', art: (
    <Suspense fallback={null}>
      <BuildDemo way={way} />
    </Suspense>
  ),
});

const WAYS: { name: string; line: string; steps: Step[] }[] = [
  {
    name: 'Schematic',
    line: 'From your lab sheet to a working circuit.',
    steps: [
      { t: 'Snap', d: 'Take a photo, or open an LTspice, KiCad or SPICE file.', art: <SnapUI /> },
      { t: 'Check', d: 'Tap anything that was read wrong and fix it.', art: <CheckUI /> },
      build('schematic'),
    ],
  },
  {
    name: 'Modules',
    line: 'From the parts in your kit to a working circuit.',
    steps: [
      { t: 'Pick', d: 'Choose the board and the modules you have.', art: <PickUI /> },
      { t: 'Connect', d: 'See which wire goes where, by the printed labels.', art: <WiresUI /> },
      build('modules'),
    ],
  },
];

// The words of both ways, one on top of the other with only one seen: the place is as high as
// the longer of them, so nothing moves when the way is changed.
const Words = ({ of, at }: { of: string[]; at: number }) => (
  <div className="how-words">
    {of.map((words, i) => (
      <p key={words} data-off={i === at ? undefined : ''}>
        {words}
      </p>
    ))}
  </div>
);

// Three cards: each step as the app shows it (the last one in the real 3D guide), on a
// panel of dotted paper, then the step in words. An arrow leads from card to card. The
// switch above them tells it for a schematic, or for modules without one.
export function HowItWorks({ onConnect }: { onConnect: () => void }) {
  const [at, setAt] = useState(0);
  // The first two cards move only while one of them is on the screen, and together: for modules the second goes
  // on from what is clicked in the first. The 3D of the last one looks after itself (BuildDemo.tsx).
  const list = useRef<HTMLOListElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (!('IntersectionObserver' in window)) return setSeen(true);
    const on = new Set<Element>();
    const watch = new IntersectionObserver(
      (es) => {
        for (const e of es) on[e.isIntersecting ? 'add' : 'delete'](e.target);
        setSeen(on.size > 0);
      },
      { threshold: 0.3 },
    );
    list.current?.querySelectorAll('li:not(:last-child) > .how-art').forEach((el) => watch.observe(el));
    return () => watch.disconnect();
  }, [at]);
  return (
    <section className="how" id="how" aria-labelledby="how-title">
      <div className="how-head">
        <div>
          <h2 id="how-title">How it works</h2>
          <Words of={WAYS.map((w) => w.line)} at={at} />
        </div>
        <div className="how-switch" role="radiogroup" aria-label="Start from">
          {WAYS.map((w, i) => (
            <label key={w.name}>
              <input type="radio" name="how-way" className="sr-only" checked={i === at} onChange={() => setAt(i)} />
              {w.name}
            </label>
          ))}
        </div>
      </div>
      <ol className="how-steps" ref={list} data-seen={seen || undefined}>
        {WAYS[at].steps.map((s, i) => (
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
              {s.t === 'Build' ? <p>{s.d}</p> : <Words of={WAYS.map((w) => w.steps[i].d)} at={at} />}
            </div>
          </li>
        ))}
      </ol>
      {at === 1 && (
        <button className="sheet-go sheet-connect how-go" data-warm onClick={onConnect}>
          <ConnectIcon />
          Connect
        </button>
      )}
    </section>
  );
}
