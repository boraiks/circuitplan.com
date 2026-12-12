// The Build screen: the board in 3D and the step card beside it. Loaded when a circuit is built.

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { RailOrder } from '../../core/src/board.ts';
import type { Circuit } from '../../core/src/circuit.ts';
import type { Placement, WireStyle } from '../../core/src/place.ts';
import type { BuildStep } from '../../core/src/steps.ts';
import { BuildFeedback } from './BuildFeedback.tsx';
import { flatFit, prepare } from './data.ts';
import type { FlatFit, Prepared } from './data.ts';
import { checkFlatFit } from './flatCheck.ts';
import { isPhone, isUpright } from './phone.ts';
import { SceneView } from './SceneView.tsx';
import type { ViewMode } from './scene/BoardScene.ts';
import { FINISH_MS } from './scene/finish.ts';
import { has3D } from './scene/has3d.ts';
import { ShareButton } from './ShareButton.tsx';
import { StepCard } from './StepCard.tsx';
import { counted } from './usage.ts';
import { keepRails, keepWires, keptRails, keptWires } from './work.ts';

const VIEWS: { id: ViewMode; label: string }[] = [
  { id: 'top', label: 'Top' },
  { id: 'tilted', label: 'Tilted' },
  { id: 'free', label: 'Free 3D' },
];

// The phone lies next to the breadboard: it should neither lose the step nor go dark.
function useRememberedStep(key: string, count: number) {
  const [index, setIndex] = useState(() => {
    try {
      const saved = Number(sessionStorage.getItem(key));
      return Number.isInteger(saved) && saved >= 0 && saved < count ? saved : 0;
    } catch {
      return 0;
    }
  });
  useEffect(() => {
    try {
      sessionStorage.setItem(key, String(index));
    } catch {
      // Private mode or blocked storage: the step just isn't remembered.
    }
  }, [key, index]);
  return [index, setIndex] as const;
}

function useScreenAwake() {
  useEffect(() => {
    let lock: WakeLockSentinel | null = null;
    const request = async () => {
      try {
        if (document.visibilityState === 'visible' && 'wakeLock' in navigator) lock = await navigator.wakeLock.request('screen');
      } catch {
        // Not supported or not allowed: the screen may dim as usual.
      }
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') void request();
    };
    void request();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      void lock?.release().catch(() => {});
    };
  }, []);
}

// On a phone the step's card lies over the bottom of the board's picture. Its usual height is kept
// free; this is how much more the steps with more to say cover, for the board to make room. A few
// pixels are let be, so that the board stays where it is from step to step.
function useUnder(index: number): number {
  const [under, setUnder] = useState(0);
  useLayoutEffect(() => {
    const [scene, card] = ['.scene-panel', '.step-card'].map((c) => document.querySelector(`.main.build ${c}`));
    if (!scene || !card) return;
    const measure = () => {
      const [s, c] = [scene.getBoundingClientRect(), card.getBoundingClientRect()];
      const over = s.bottom - c.top - 16;
      setUnder(index > 0 && isUpright() && over > 48 ? Math.round(Math.min(over, s.height * 0.45)) : 0);
    };
    const watch = new ResizeObserver(measure);
    watch.observe(card);
    watch.observe(scene);
    measure();
    return () => watch.disconnect();
  }, [index]);
  return under;
}

// Laying the circuit out can still fail for a circuit the Check screen let through (a board
// too small, say). Then Build says so instead of breaking.
export function BuildScreen({ circuit, from, shared, onBack, onNew }: { circuit: Circuit; from: string; shared: boolean; onBack: () => void; onNew: () => void }) {
  // The wires the student has, jumper wires unless they have said so: the board is laid out
  // again when they change them.
  const [wires, setWires] = useState<WireStyle>(keptWires);
  const chooseWires = (w: WireStyle) => {
    setWires(w);
    keepWires(w);
  };
  // Whether flat wires fit this circuit: worked out at once for a student who builds with them,
  // otherwise in the background, so that the choice is ready, or shut, before they make it.
  const [checked, setChecked] = useState<{ circuit: Circuit; fit: FlatFit } | undefined>(() => (keptWires() === 'flat' ? { circuit, fit: flatFit(circuit) } : undefined));
  const fit: FlatFit = checked?.circuit === circuit ? checked.fit : { kind: 'checking' };
  useEffect(() => {
    if (checked?.circuit === circuit) return;
    return checkFlatFit(circuit, (found) => setChecked({ circuit, fit: found }));
  }, [circuit, checked]);
  // Laid out for jumper wires only when that board is shown.
  const jumper = useMemo(() => {
    let laid: Prepared | { error: string } | undefined;
    return () =>
      (laid ??= (() => {
        try {
          return prepare(circuit);
        } catch (e) {
          return { error: e instanceof Error ? e.message : String(e) };
        }
      })());
  }, [circuit]);
  const shown: WireStyle = wires === 'flat' && fit.kind === 'fits' ? 'flat' : 'jumper';
  const prepared = fit.kind === 'fits' && shown === 'flat' ? fit.prepared : jumper();
  if ('error' in prepared) {
    return (
      <main className="main">
        <section className="panel step-panel build-error" role="alert">
          <h1 className="title">This circuit can't be laid out yet</h1>
          <div className="detail">{prepared.error}</div>
          <div>
            <button className="btn next" onClick={onBack}>
              Back to {from}
            </button>
          </div>
        </section>
      </main>
    );
  }
  return <BuildBoard circuit={circuit} shared={shared} placement={prepared.placement} steps={prepared.steps} wires={shown} onWires={chooseWires} flat={fit} onNew={onNew} />;
}

function BuildBoard({ circuit, shared, placement, steps, wires, onWires, flat, onNew }: { circuit: Circuit; shared: boolean; placement: Placement; steps: BuildStep[]; wires: WireStyle; onWires: (w: WireStyle) => void; flat: FlatFit; onNew: () => void }) {
  const [index, setIndex] = useRememberedStep(`circuitplan:step:${circuit.title}`, steps.length);
  // Seen from above, a phone shows every hole and its row and column; the tilt hides some of them.
  const [view, setView] = useState<ViewMode>(() => (isPhone() ? 'top' : 'tilted'));
  const [rails, setRails] = useState(keptRails);
  const shot = useRef<(() => string) | null>(null);
  useScreenAwake();

  // No further than the first step until the student has said what their board looks like.
  const last = rails ? steps.length - 1 : 0;
  const shown = Math.min(index, last);
  const under = useUnder(shown);
  const back = useCallback(() => setIndex((i) => Math.max(0, i - 1)), [setIndex]);
  const next = useCallback(() => setIndex((i) => Math.min(last, i + 1)), [setIndex, last]);
  const chooseRails = (order: RailOrder) => {
    setRails(order);
    keepRails(order);
  };
  // A phone gives one short tap as the tick lands: once, not again after a look back.
  const arrival = useRef({ from: shown, felt: false, counted: false });
  useEffect(() => {
    const a = arrival.current;
    const arrived = !!steps[shown].finish && a.from < shown;
    a.from = shown;
    // A build that got to its last step, once each time it is opened.
    if (arrived && !a.counted) {
      a.counted = true;
      counted('built');
    }
    if (!arrived || a.felt) return;
    const timer = setTimeout(() => {
      a.felt = true;
      navigator.vibrate?.(20);
    }, FINISH_MS);
    return () => clearTimeout(timer);
  }, [shown, steps]);
  // A finished build starts at its first step the next time it is opened.
  const startOver = () => {
    setIndex(0);
    setTimeout(onNew);
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;
      if (e.key === 'ArrowRight') next();
      if (e.key === 'ArrowLeft') back();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [back, next]);

  return (
    <main className="main build">
      <section className="panel scene-panel" aria-label="Breadboard">
        <SceneView placement={placement} steps={steps} index={shown} view={view} rails={rails} under={under} shot={shot} />
        <ShareButton circuit={circuit} />
        {has3D && (
          <div className="views" role="group" aria-label="View">
            {VIEWS.map((v) => (
              <button key={v.id} aria-pressed={view === v.id} onClick={() => setView(v.id)}>
                {v.label}
              </button>
            ))}
          </div>
        )}
      </section>
      <StepCard
        key={shown}
        steps={steps}
        index={shown}
        onBack={back}
        onNext={next}
        rails={rails}
        onRails={chooseRails}
        wires={wires}
        onWires={onWires}
        flat={flat}
        onPicture={has3D ? () => savePicture(shot.current, circuit.title) : undefined}
        feedback={<BuildFeedback circuit={circuit} shared={shared} />}
        onNew={startOver}
      />
    </main>
  );
}

function savePicture(take: (() => string) | null, title: string): void {
  if (!take) return;
  const link = document.createElement('a');
  link.href = take();
  link.download = `${title.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'breadboard'}.png`;
  link.click();
}
