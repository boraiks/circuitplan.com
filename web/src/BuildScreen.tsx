// The Build screen: the board in 3D and the step card beside it. Loaded when a circuit is built.

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { FULL_830, HALF_400 } from '../../core/src/board.ts';
import type { BoardProfile } from '../../core/src/board.ts';
import type { Circuit } from '../../core/src/circuit.ts';
import type { Placement, WireStyle } from '../../core/src/place.ts';
import { buildSteps } from '../../core/src/steps.ts';
import type { BuildStep } from '../../core/src/steps.ts';
import { BuildFeedback } from './BuildFeedback.tsx';
import { FinishDialog } from './FinishDialog.tsx';
import { PrintSheet } from './PrintSheet.tsx';
import { catalog, flatFit, prepare } from './data.ts';
import type { FlatFit, Prepared } from './data.ts';
import { checkFlatFit } from './flatCheck.ts';
import { isPhone, isUpright } from './phone.ts';
import { SceneView } from './SceneView.tsx';
import type { ViewMode } from './scene/BoardScene.ts';
import { FINISH_MS } from './scene/finish.ts';
import { has3D } from './scene/has3d.ts';
import { SLIDE_MS } from './scene/motion.ts';
import type { BoardLook } from './RailPicker.tsx';
import { ShareButton } from './ShareButton.tsx';
import { StepCard } from './StepCard.tsx';
import { counted } from './usage.ts';
import { keepBoard, keepLettering, keepRails, keepWires, keptBoard, keptLettering, keptRails, keptWires } from './work.ts';
import type { BoardSize } from './work.ts';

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
  // The size of their board. A circuit too big for a half-size one is laid out on a full-size one.
  const [size, setSize] = useState<BoardSize>(keptBoard);
  const chooseSize = (s: BoardSize) => {
    setSize(s);
    keepBoard(s);
  };
  // Laid out for jumper wires, once for each size of board, when that board is shown.
  const lay = useMemo(() => {
    const laid = new Map<string, Prepared | { error: string }>();
    return (board: BoardProfile) => {
      if (!laid.has(board.id)) {
        try {
          laid.set(board.id, prepare(circuit, { board, centred: false }));
        } catch (e) {
          laid.set(board.id, { error: e instanceof Error ? e.message : String(e) });
        }
      }
      return laid.get(board.id)!;
    };
  }, [circuit]);
  const halfNo = size === 'half-400' && 'error' in lay(HALF_400) && !('error' in lay(FULL_830)) ? "This circuit doesn't fit on a half-size board, so it is laid out on a full-size one." : undefined;
  const board = size === 'half-400' && !halfNo ? HALF_400 : FULL_830;
  // Whether flat wires fit this circuit: worked out at once for a student who builds with them,
  // otherwise in the background, so that the choice is ready, or shut, before they make it.
  const [checked, setChecked] = useState<{ circuit: Circuit; board: string; fit: FlatFit } | undefined>(() => (keptWires() === 'flat' ? { circuit, board: board.id, fit: flatFit(circuit, board) } : undefined));
  const fit: FlatFit = checked?.circuit === circuit && checked.board === board.id ? checked.fit : { kind: 'checking' };
  useEffect(() => {
    if (checked?.circuit === circuit && checked.board === board.id) return;
    return checkFlatFit(circuit, board.id, (found) => setChecked({ circuit, board: board.id, fit: found }));
  }, [circuit, checked, board]);
  const jumper = () => lay(board);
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
  return <BuildBoard circuit={circuit} shared={shared} placement={prepared.placement} steps={prepared.steps} wires={shown} onWires={chooseWires} flat={fit} size={size} onSize={chooseSize} sizeNote={halfNo} board={board} onNew={onNew} />;
}

interface BoardProps {
  circuit: Circuit;
  shared: boolean;
  placement: Placement;
  steps: BuildStep[];
  wires: WireStyle;
  onWires: (w: WireStyle) => void;
  flat: FlatFit;
  size: BoardSize;
  onSize: (s: BoardSize) => void;
  sizeNote?: string;
  board: BoardProfile;
  onNew: () => void;
}

function BuildBoard({ circuit, shared, placement, steps: laid, wires, onWires, flat, size, onSize, sizeNote, board, onNew }: BoardProps) {
  const [index, setIndex] = useRememberedStep(`circuitplan:step:${circuit.title}`, laid.length);
  // Seen from above, a phone shows every hole and its row and column; the tilt hides some of them.
  const [view, setView] = useState<ViewMode>(() => (isPhone() ? 'top' : 'tilted'));
  // What the student's board looks like: the colours of its rails, and the letters by its rows.
  const [rails, setRails] = useState(keptRails);
  const [lettering, setLettering] = useState(keptLettering);
  // How long a flat wire is depends on the order of the rails on the student's board, and every
  // hole is named as their board prints it.
  const steps = useMemo(() => (rails && lettering ? buildSteps(circuit, catalog, placement, rails, lettering) : laid), [circuit, placement, laid, rails, lettering]);
  const shot = useRef<(() => string) | null>(null);
  useScreenAwake();

  // No further than the first step until the student has said what their board looks like.
  const last = rails && lettering ? steps.length - 1 : 0;
  const shown = Math.min(index, last);
  const under = useUnder(shown);
  const back = useCallback(() => setIndex((i) => Math.max(0, i - 1)), [setIndex]);
  const next = useCallback(() => setIndex((i) => Math.min(last, i + 1)), [setIndex, last]);
  const jump = useCallback((to: number) => setIndex(Math.max(0, Math.min(last, to))), [setIndex, last]);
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
  const [finishing, setFinishing] = useState(false);
  const startOver = () => {
    setFinishing(false);
    setIndex(0);
    setTimeout(onNew);
  };
  // On paper: with a picture of the finished board when that is what is on screen.
  const [picture, setPicture] = useState<string>();
  const print = () => {
    setFinishing(false);
    setPicture(has3D && shown === steps.length - 1 && shot.current ? shot.current() : undefined);
    setTimeout(() => window.print(), 50);
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || finishing) return;
      if (e.key === 'ArrowRight') onNext();
      if (e.key === 'ArrowLeft') onBack();
      if (e.key === 'Home') jump(0);
      if (e.key === 'End') jump(last);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onBack, onNext, jump, last, finishing]);

  return (
    <main className="main build">
      <section className="panel scene-panel" aria-label="Breadboard">
        <SceneView placement={placement} steps={steps} index={shown} view={view} rails={rails} lettering={lettering} under={under} passing={running} shot={shot} />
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
        onJump={(to) => {
          stop();
          jump(to);
        }}
        reach={last}
        passing={running}
        board={{ rails, lettering }}
        onBoard={chooseBoard}
        wires={wires}
        onWires={onWires}
        flat={flat}
        size={size}
        onSize={onSize}
        sizeNote={sizeNote}
        onPrint={print}
        onPicture={has3D ? () => savePicture(shot.current, circuit.title) : undefined}
        feedback={<BuildFeedback circuit={circuit} shared={shared} lettering={lettering} />}
        onFinish={() => setFinishing(true)}
      />
      <FinishDialog circuit={circuit} open={finishing} onClose={() => setFinishing(false)} onPrint={print} onPicture={has3D ? () => savePicture(shot.current, circuit.title) : undefined} onNew={startOver} />
      <PrintSheet title={circuit.title} steps={steps} board={board.name} rails={rails} lettering={lettering} wires={wires} picture={picture} />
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
