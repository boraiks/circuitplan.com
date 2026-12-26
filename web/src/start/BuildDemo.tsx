import { Component, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { HALF_400 } from '../../../core/src/board.ts';
import { namesOf } from '../../../core/src/called.ts';
import { wireColours } from '../connect/wire-colours.ts';
import { catalog, examples, prepare } from '../data.ts';
import { SceneView } from '../SceneView.tsx';
import { has3D } from '../scene/has3d.ts';
import { moduleCircuit } from './module-circuit.ts';
import { BuildUI, WiresUI } from './StepArt.tsx';

// How long each step stays: the empty board briefly, a part long enough to see it land,
// the finished board with its LED on longest.
const EMPTY_MS = 900;
const STEP_MS = 1600;
const DONE_MS = 3800;

// A hole as it is, a rail by its colour alone: the card is small.
const short = (at: string) => at.replace(/(?:top|bottom) (red|blue) rail.*$/, '$1 rail');

// The first example: the empty board, every step that puts something on it, and the finished
// board; not the checks before power.
const schematic = () => {
  const { placement, steps } = prepare(examples[0].circuit, { board: HALF_400, centred: true });
  const shown = steps.flatMap((s, i) => (i === 0 || s.item || s.power || s.finish ? [i] : []));
  return { placement, steps, shown, still: Math.max(0, shown.findIndex((i) => steps[i].item?.type === 'part')), names: undefined, colours: undefined };
};
// The sensor and the Uno picked in the steps before: from the sensor lying down, wire by wire.
const modules = () => {
  const { placement, steps } = prepare(moduleCircuit, { board: HALF_400, centred: true });
  const from = steps.findIndex((s) => s.item?.id === 'U2');
  const shown = steps.flatMap((s, i) => (i >= from && (s.item || s.finish) ? [i] : []));
  return { placement, steps, shown, still: shown.findIndex((i) => steps[i].title.endsWith('Trig')), names: namesOf(moduleCircuit, catalog), colours: wireColours(moduleCircuit, catalog) };
};

type Way = 'schematic' | 'modules';

// The last picture of the other way, where it was, until the board of this one is drawn: taken just before the page
// changes, which only a class is told of.
class Before extends Component<{ way: Way; drawn?: Way; take: RefObject<(() => string) | null> }, { before?: { way: Way; src: string } }> {
  state: { before?: { way: Way; src: string } } = {};
  getSnapshotBeforeUpdate(was: { way: Way }): string | null {
    return was.way === this.props.way ? null : (this.props.take.current?.() ?? null);
  }
  componentDidUpdate(was: { way: Way }, _: unknown, src?: string | null) {
    if (src) this.setState({ before: { way: was.way, src } });
  }
  render() {
    const { way, drawn } = this.props;
    const { before } = this.state;
    if (!before || before.way === way || drawn === way) return null;
    return (
      <div className="b3-scene" data-way={before.way}>
        <img className="scene-host" src={before.src} alt="" />
      </div>
    );
  }
}

// How it works, step 3, in the real 3D guide: a circuit built part by part, the first example
// or, for modules, the sensor on its Uno. Each part lands on its green rings, with the step card
// beside it as the guide shows it. The scene starts only when the card comes near the screen, and the build pauses out of view.
// With reduced motion it stays on one part and its rings; without 3D it is the drawing.
// It is a board, not the visitor's: rows a to j from the top, as its steps name the holes.
export function BuildDemo({ way }: { way: Way }) {
  const { placement, steps, shown, still, names, colours } = useMemo(() => (way === 'modules' ? modules() : schematic()), [way]);
  const reduce = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  // Each way starts at its own beginning.
  const [now, setNow] = useState({ way, at: 0 });
  const at = reduce ? still : now.way === way ? now.at : 0;
  const [near, setNear] = useState(false);
  const [visible, setVisible] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const take = useRef<(() => string) | null>(null);
  const [drawn, setDrawn] = useState<Way>();
  const onShown = useCallback(() => setDrawn(way), [way]);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    if (!('IntersectionObserver' in window)) {
      setNear(true);
      setVisible(true);
      return;
    }
    const soon = new IntersectionObserver(([e]) => e.isIntersecting && setNear(true), { rootMargin: '300px 0px' });
    const seen = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { threshold: 0.3 });
    soon.observe(el);
    seen.observe(el);
    return () => {
      soon.disconnect();
      seen.disconnect();
    };
  }, []);

  const index = shown[at];
  useEffect(() => {
    if (reduce || !visible || !near) return;
    const delay = index === 0 ? EMPTY_MS : steps[index].finish ? DONE_MS : STEP_MS;
    const t = window.setTimeout(() => setNow({ way, at: (at + 1) % shown.length }), delay);
    return () => clearTimeout(t);
  }, [way, at, index, visible, near, reduce, steps, shown.length]);

  if (!has3D) return way === 'modules' ? <WiresUI /> : <BuildUI />;
  const step = steps[index];
  const finish = step.finish;

  return (
    <div className="b3" ref={box} role="img" aria-label="The 3D guide builds a circuit one part at a time; green rings show where each part goes">
      <div className="b3-scene" data-way={way}>
        {near && <SceneView placement={placement} steps={steps} names={names} colours={colours} index={index} view="tilted" lettering="a-top" demo="close" shot={take} onShown={onShown} />}
      </div>
      <Before way={way} drawn={drawn} take={take} />
      <div className="b3-card" aria-hidden="true">
        <div key={index} className="b3-step">
          {finish ? (
            <span className="b3-done">
              <svg viewBox="0 0 16 16">
                <path d="M3.5 8.4l3 3 6-6.2" />
              </svg>
            </span>
          ) : (
            <span className="b3-n">
              {index + 1}
              <small> / {steps.length}</small>
            </span>
          )}
          <span className="b3-title">{step.title}</span>
          {finish ? finish.see.length > 0 && <span className="b3-see">{finish.see[0]}</span> : step.at.length > 0 && <span className="b3-at">{step.at.map(short).join(step.power ? ' · ' : ' → ')}</span>}
        </div>
        <span className="b3-track">
          <i style={{ width: `${((index + 1) / steps.length) * 100}%` }} />
        </span>
        <span className="b3-next">Next</span>
      </div>
    </div>
  );
}
