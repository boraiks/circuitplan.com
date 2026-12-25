import { useEffect, useMemo, useRef, useState } from 'react';
import { HALF_400 } from '../../../core/src/board.ts';
import { MiniSchematic, SCAN_MS } from '../check/MiniSchematic.tsx';
import type { Lit } from '../check/MiniSchematic.tsx';
import { prepare } from '../data.ts';
import { Stage } from './PaperToBoard.tsx';
import type { Props } from './PaperToBoard.tsx';
import { sampleCircuit } from '../samples.ts';
import { SceneView } from '../SceneView.tsx';

// Before the build, the sheet is scanned.
const SCAN = -1;
// How long the finished board, its LED blinking, stays before the next build; and the rest
// between the scan and the first step.
const DONE_MS = 4200;
const AFTER_SCAN_MS = 400;
const STEP_MS = 1050;

// The whole idea in one picture. Left: a sheet of paper, which is also where your own
// schematic goes. Right: the real 3D guide building what is on it. They run together:
// the part going into the board lights up on the paper. It opens on the finished board with
// its LED blinking, so the first look is never an empty board; the sheet is scanned while
// that board stays, and the build starts over when every part lifts off at once. It pauses
// when scrolled out of view, and stays on the finished board for viewers who prefer less motion.
// It is a board, not the visitor's: rows a to j from the top, as its steps name the holes.
export function PaperToBoardLive({ onFiles, onDraw, onConnect, error }: Props) {
  const { placement, steps } = useMemo(() => prepare(sampleCircuit, { board: HALF_400, centred: true }), []);
  const last = steps.length - 1;
  const reduce = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const [index, setIndex] = useState(last);
  const [visible, setVisible] = useState(true);
  const box = useRef<HTMLDivElement>(null);
  const scanning = index === SCAN;

  useEffect(() => {
    const el = box.current;
    if (!el || !('IntersectionObserver' in window)) return;
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { threshold: 0.2 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (reduce || !visible) return;
    const delay = scanning ? SCAN_MS + AFTER_SCAN_MS : index === last ? DONE_MS : STEP_MS;
    const t = window.setTimeout(() => setIndex((i) => (i >= last ? SCAN : i + 1)), delay);
    return () => clearTimeout(t);
  }, [index, visible, last, reduce, scanning]);

  // What this step puts on the board, as it is drawn on the paper: a part, or a wire's net.
  const lit = useMemo((): Lit | undefined => {
    const item = scanning ? undefined : steps[index].item;
    if (!item) return undefined;
    if (item.type !== 'jumper') return { ref: item.id };
    return { net: placement.jumpers.find((j) => j.id === item.id)?.net };
  }, [index, scanning, steps, placement]);

  // What the board is doing, in the step card's own words.
  const done = scanning || index === last;
  const step = steps[done ? last : index];
  const result = steps[last].finish?.see[0];

  return (
    <Stage
      onFiles={onFiles}
      onDraw={onDraw}
      onConnect={onConnect}
      error={error}
      box={box}
      drawing={
        <>
          <MiniSchematic circuit={sampleCircuit} scan={scanning} lit={lit} />
          {scanning && <span className="sheet-scan" />}
        </>
      }
      board={
        <>
          <SceneView placement={placement} steps={steps} index={scanning ? last : index} view="tilted" lettering="a-top" demo />
          <div key={done ? 'done' : index} className="stage-step">
            {done ? (
              <span className="stage-step-n done">
                <svg viewBox="0 0 16 16" aria-hidden="true">
                  <path d="M3.5 8.4l3 3 6-6.2" />
                </svg>
              </span>
            ) : (
              <span className="stage-step-n">
                {index + 1}
                <small>/{last + 1}</small>
              </span>
            )}
            <span className="stage-step-title">{step.title}</span>
            {done ? result && <span className="stage-step-at">{result}</span> : step.at.length > 0 && <span className="stage-step-at">{step.at.join(' · ')}</span>}
          </div>
        </>
      }
    />
  );
}
