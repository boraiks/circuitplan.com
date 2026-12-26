// The Build screen: the board in 3D and the step card beside it. Loaded when a circuit is built.

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { namesOf } from '../../../core/src/called.ts';
import { electricalChecks } from '../../../core/src/checks.ts';
import type { Circuit } from '../../../core/src/circuit.ts';
import type { FaultCheck } from '../../../core/src/faults.ts';
import type { Placement, WireStyle } from '../../../core/src/place.ts';
import { buildSteps } from '../../../core/src/steps.ts';
import type { BuildStep } from '../../../core/src/steps.ts';
import { keptColours, wireColours } from '../connect/wire-colours.ts';
import { layOutAside } from './aside.ts';
import { BuildFeedback } from './BuildFeedback.tsx';
import { askFor, catalog } from '../data.ts';
import type { FlatFit, Laid } from '../data.ts';
import { SOURCE_URL, TO_GITHUB } from '../Footer.tsx';
import { LitLogo } from '../Logo.tsx';
import { isPhone, isUpright } from '../phone.ts';
import { SceneView } from '../SceneView.tsx';
import type { ViewMode } from '../scene/BoardScene.ts';
import { FINISH_MS } from '../scene/finish.ts';
import { has3D } from '../scene/has3d.ts';
import { SLIDE_MS } from '../scene/motion.ts';
import type { BoardLook } from './RailPicker.tsx';
import { savePng } from '../savePng.ts';
import { ShareButton } from '../ShareButton.tsx';
import { StepCard } from './StepCard.tsx';
import { counted } from '../usage.ts';
import { keepLettering, keepRails, keepWires, keptLettering, keptRails, keptWires } from '../work.ts';

const VIEWS: { id: ViewMode; label: string }[] = [
  { id: 'top', label: 'Top' },
  { id: 'tilted', label: 'Tilted' },
  { id: 'free', label: 'Free 3D' },
];

// Goes through the steps on its own, faster and faster, for a student who is further along already:
// as far as the checks before the power goes on, which are theirs to do.
const [SLOWEST_MS, FASTEST_MS] = [440, 170];
function useFastForward(index: number, steps: BuildStep[], next: () => void) {
  const [running, setRunning] = useState(false);
  const pace = useRef(SLOWEST_MS);
  const checks = steps.findIndex((s) => s.checklist);
  const end = checks < 0 ? steps.length - 1 : checks;
  useEffect(() => {
    if (!running) return;
    if (index >= end) return setRunning(false);
    const timer = setTimeout(next, pace.current);
    pace.current = Math.max(FASTEST_MS, pace.current * 0.9);
    return () => clearTimeout(timer);
  }, [running, index, end, next]);
  const start = () => {
    pace.current = SLOWEST_MS;
    setRunning(true);
    next();
  };
  // Not from the list of parts, nor for the last step or two.
  return { running, start, stop: useCallback(() => setRunning(false), []), offered: index > 0 && end - index > 1 };
}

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
// pixels are let be, so that the board stays where it is from step to step. The card grows and
// shrinks as the board moves.
function useUnder(index: number): number {
  const [under, setUnder] = useState(0);
  // The card's height at the step before, or on its way there.
  const height = useRef(0);
  useLayoutEffect(() => {
    const [scene, card] = ['.scene-panel', '.step-card'].map((c) => document.querySelector(`.main.build ${c}`));
    if (!scene || !card) return;
    let growing: Animation | undefined;
    const measure = () => {
      if (growing?.playState === 'running') return;
      const [s, c] = [scene.getBoundingClientRect(), card.getBoundingClientRect()];
      height.current = c.height;
      const over = s.bottom - c.top - 16;
      setUnder(index > 0 && isUpright() && over > 48 ? Math.round(Math.min(over, s.height * 0.45)) : 0);
    };
    const watch = new ResizeObserver(measure);
    watch.observe(card);
    watch.observe(scene);
    const from = height.current;
    measure();
    const to = height.current;
    if (from && from !== to && isUpright() && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const at = (h: number) => ({ height: `${h}px`, overflow: 'hidden' });
      growing = card.animate([at(from), at(to)], { duration: SLIDE_MS, easing: 'cubic-bezier(0.33, 0, 0.67, 1)' });
    }
    return () => {
      watch.disconnect();
      if (growing?.playState === 'running') height.current = card.getBoundingClientRect().height;
      growing?.cancel();
    };
  }, [index]);
  return under;
}

// A layout kept with the circuit it was made for: one for another circuit is never returned.
type Made = { circuit: Circuit; laid: Laid };
function useKept(circuit: Circuit): [Laid | undefined, (made: Made) => void] {
  const [made, keep] = useState<Made>();
  return [made?.circuit === circuit ? made.laid : undefined, keep];
}

// The circuit laid out for one kind of wire in a worker (aside.ts), while that is wanted. It is
// stopped when it no longer is, or when the circuit changes, and then its answer never comes.
function useAside(circuit: Circuit, wires: WireStyle, wanted: boolean, keep: (made: Made) => void) {
  useEffect(() => {
    if (!wanted) return;
    return layOutAside(askFor(circuit, wires), (laid) => keep({ circuit, laid }));
  }, [circuit, wires, wanted, keep]);
}

// Laying the circuit out can take many seconds on a crowded board, and it can still fail for a
// circuit the Check screen let through (a board too small, say). Meanwhile Build says it is on
// it, and the student can go back; if it fails, Build says so instead of breaking.
export function BuildScreen({ circuit, from, shared, connected, moved, onBack, onNew }: { circuit: Circuit; from: string; shared: boolean; connected: boolean; moved?: string[]; onBack: () => void; onNew: (toConnect: boolean) => void }) {
  // The wires the student has, jumper wires unless they have said so: the board is laid out
  // again when they change them.
  const [wires, setWires] = useState<WireStyle>(keptWires);
  const chooseWires = (w: WireStyle) => {
    setWires(w);
    keepWires(w);
  };
  const [flat, keepFlat] = useKept(circuit);
  const [jumper, keepJumper] = useKept(circuit);
  const fit: FlatFit = flat ?? { kind: 'checking' };
  // Flat wires for a student who has them, once they are known to fit; jumper wires otherwise.
  const shown: WireStyle | undefined = wires === 'jumper' || fit.kind === 'no' ? 'jumper' : fit.kind === 'fits' ? 'flat' : undefined;
  // Laid out for jumper wires when that board is shown, and also once flat wires fit, so that a
  // student who goes back to jumper wires gets their board at once. It asks first, for the worker
  // that may be ready already.
  useAside(circuit, 'jumper', !jumper && (shown === 'jumper' || fit.kind === 'fits'), keepJumper);
  // Whether flat wires fit: for a student who has them at once, otherwise once their board is up,
  // so that the choice is ready, or shut, before they make it.
  useAside(circuit, 'flat', !flat && (wires === 'flat' || jumper?.kind === 'fits'), keepFlat);
  const laid = shown === 'flat' ? fit : shown === 'jumper' ? jumper : undefined;
  if (!laid || laid.kind === 'checking') return <Waiting from={from} onBack={onBack} />;
  if (laid.kind === 'no') return <NoBoard laid={laid} from={from} onBack={onBack} />;
  return <BuildBoard circuit={circuit} shared={shared} connected={connected} moved={moved} placement={laid.prepared.placement} steps={laid.prepared.steps} wires={shown ?? 'jumper'} onWires={chooseWires} flat={fit} onLeave={onBack} onNew={onNew} />;
}

// Why there is no board, told by whose it is (prepare.ts). A circuit that does not go on the
// board gets the layout's own message, which says what to change. A fault of ours says so, and
// that the circuit is not to blame; its technical detail stays folded away, and in the console.
function NoBoard({ laid, from, onBack }: { laid: Extract<Laid, { kind: 'no' }>; from: string; onBack: () => void }) {
  const ours = laid.whose === 'ours';
  useEffect(() => {
    if (ours) console.error(`CircuitPlan could not show a board: ${laid.reason}`);
  }, [ours, laid.reason]);
  const title = ours ? 'Our mistake' : laid.code === 'NO_ROOM' || laid.code === 'NO_FLAT' ? "It doesn't fit the breadboard" : "It can't be laid out";
  // On a phone the board's row is at most 55vh high: the panel grows with its text instead, so
  // that a long message or the opened details never spill out of it.
  return (
    <main className="main" style={{ gridTemplateRows: 'minmax(300px, auto)' }}>
      <section className="panel step-panel build-error" role="alert">
        <h1 className="title">{title}</h1>
        {ours ? (
          <>
            <div className="detail">This is a mistake in CircuitPlan, not in your circuit.</div>
            {/* snap-note: its link in the text's own colour, as on the Snap screen. */}
            <div className="detail snap-note">
              Go back and make a small change, or{' '}
              <a href={`${SOURCE_URL}/issues`} {...TO_GITHUB}>
                report the problem
              </a>
              .
            </div>
            <details className="read-notes">
              <summary>Details</summary>
              <p>{laid.reason}</p>
            </details>
          </>
        ) : (
          <div className="detail">{laid.reason}</div>
        )}
        <div>
          <button className="btn next" onClick={onBack}>
            Back to {from}
          </button>
        </div>
      </section>
    </main>
  );
}

// While the board is laid out. Nothing for the first moment, so that a board that comes quickly
// comes without it.
const WAIT_MS = 400;
function Waiting({ from, onBack }: { from: string; onBack: () => void }) {
  const [long, setLong] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setLong(true), WAIT_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <main className="main" aria-busy="true">
      {long && (
        <section className="panel step-panel build-wait" role="status">
          <LitLogo size={64} />
          <h1 className="title">Laying out your board</h1>
          <div className="detail">A big circuit can take a minute.</div>
          <div>
            <button className="btn" onClick={onBack}>
              Back to {from}
            </button>
          </div>
        </section>
      )}
    </main>
  );
}

function BuildBoard({ circuit, shared, connected, moved, placement, steps: laid, wires, onWires, flat, onLeave, onNew }: { circuit: Circuit; shared: boolean; connected: boolean; moved?: string[]; placement: Placement; steps: BuildStep[]; wires: WireStyle; onWires: (w: WireStyle) => void; flat: FlatFit; onLeave: () => void; onNew: (toConnect: boolean) => void }) {
  const [index, setIndex] = useRememberedStep(`circuitplan:step:${circuit.title}`, laid.length);
  // Seen from above, a phone shows every hole and its row and column; the tilt hides some of them.
  const [view, setView] = useState<ViewMode>(() => (isPhone() ? 'top' : 'tilted'));
  // Counts the presses: the view that is on already goes back to the step too, from wherever it was moved to.
  const [chosen, setChosen] = useState(0);
  const choose = (v: ViewMode) => {
    setView(v);
    setChosen((n) => n + 1);
  };
  // What the student's board looks like: the colours of its rails, and the letters by its rows.
  const [rails, setRails] = useState(keptRails);
  const [lettering, setLettering] = useState(keptLettering);
  // How long a flat wire is depends on the order of the rails on the student's board, and every
  // hole is named as their board prints it.
  const steps = useMemo(() => (rails && lettering ? buildSteps(circuit, catalog, placement, rails, lettering) : laid), [circuit, placement, laid, rails, lettering]);
  const names = useMemo(() => namesOf(circuit, catalog), [circuit]);
  const colours = useMemo(() => wireColours(circuit, catalog, connected ? keptColours() : undefined), [circuit, connected]);
  const findings = useMemo(() => electricalChecks(circuit, catalog, names).sort((a, b) => Number(b.severity === 'danger') - Number(a.severity === 'danger')), [circuit, names]);
  // Also where someone else put it together there and sent a link.
  const toConnect = connected || names.on;
  const shot = useRef<(() => string) | null>(null);
  // The line of the list on the last step that the board shows the part of.
  const [pointed, setPointed] = useState<FaultCheck>();
  const unpoint = useCallback(() => setPointed(undefined), []);
  useScreenAwake();

  // No further than the first step until the student has said what their board looks like.
  const last = rails && lettering ? steps.length - 1 : 0;
  const shown = Math.min(index, last);
  const under = useUnder(shown);
  const back = useCallback(() => setIndex((i) => Math.max(0, i - 1)), [setIndex]);
  const next = useCallback(() => setIndex((i) => Math.min(last, i + 1)), [setIndex, last]);
  const fast = useFastForward(shown, steps, next);
  // While that runs, any of the buttons only stops it.
  const { running, stop } = fast;
  const [onBack, onNext] = useMemo(() => (running ? [stop, stop] : [back, next]), [running, stop, back, next]);
  const chooseBoard = (look: BoardLook) => {
    setRails(look.rails);
    setLettering(look.lettering);
    keepRails(look.rails);
    keepLettering(look.lettering);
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
    setTimeout(() => onNew(toConnect));
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;
      if (e.key === 'ArrowRight') onNext();
      if (e.key === 'ArrowLeft') onBack();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onBack, onNext]);

  return (
    <main className="main build">
      <section className="panel scene-panel" aria-label="Breadboard">
        <SceneView placement={placement} steps={steps} names={names} colours={colours} index={shown} view={view} chosen={chosen} pointed={steps[shown].finish && pointed} onPicked={unpoint} rails={rails} lettering={lettering} under={under} passing={running} shot={shot} />
        <ShareButton circuit={circuit} />
        {has3D && (
          <div className="views" role="group" aria-label="View">
            {VIEWS.map((v) => (
              <button key={v.id} aria-pressed={view === v.id} onClick={() => choose(v.id)}>
                {v.label}
              </button>
            ))}
          </div>
        )}
        {has3D && (running || fast.offered) && (
          <button className="fast" aria-label={running ? 'Stop' : 'Fast forward'} title={running ? 'Stop' : 'Fast forward'} onClick={running ? stop : fast.start}>
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
              <path d={running ? 'M7 5h3.5v14H7zM13.5 5H17v14h-3.5z' : 'M3.5 5.5 11.5 12l-8 6.5zM12.5 5.5l8 6.5-8 6.5z'} fill="currentColor" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
            </svg>
          </button>
        )}
      </section>
      <StepCard
        steps={steps}
        index={shown}
        onBack={onBack}
        onNext={onNext}
        onLeave={onLeave}
        passing={running}
        board={{ rails, lettering }}
        onBoard={chooseBoard}
        wires={wires}
        onWires={onWires}
        flat={flat}
        pointed={pointed}
        onPoint={has3D ? setPointed : undefined}
        onPicture={has3D ? () => savePicture(shot.current, circuit.title) : undefined}
        feedback={<BuildFeedback circuit={circuit} shared={shared} lettering={lettering} />}
        connected={toConnect}
        labelled={names.on}
        onNew={startOver}
        wireColour={colours?.get(placement.jumpers.find((j) => steps[shown].item?.type === 'jumper' && j.id === steps[shown].item?.id)?.net ?? '')}
        findings={findings}
        moved={moved}
      />
    </main>
  );
}

const savePicture = (take: (() => string) | null, title: string): void => {
  if (take) savePng(take(), title, 'breadboard');
};
