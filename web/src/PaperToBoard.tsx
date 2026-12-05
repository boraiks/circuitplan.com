import { useEffect, useMemo, useRef, useState } from 'react';
import { HALF_400 } from '../../core/src/board.ts';
import { MiniSchematic, SCAN_MS } from './check/MiniSchematic.tsx';
import type { Lit } from './check/MiniSchematic.tsx';
import { prepare, sampleCircuit } from './data.ts';
import { OPEN_ACCEPT, useFileDrop } from './read/drop.ts';
import { SceneView } from './SceneView.tsx';

// Phones get a camera button; on a computer it would only open the same file picker.
const touch = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;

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
export function PaperToBoard({ onFiles, onDraw }: { onFiles: (files: File[]) => void; onDraw: () => void }) {
  const { placement, steps } = useMemo(() => prepare(sampleCircuit, { board: HALF_400, centred: true }), []);
  const last = steps.length - 1;
  const reduce = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const [index, setIndex] = useState(last);
  const [visible, setVisible] = useState(true);
  const box = useRef<HTMLDivElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const drop = useFileDrop(onFiles);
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

  const pick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = [...(e.target.files ?? [])];
    e.target.value = '';
    if (files.length) onFiles(files);
  };

  return (
    <div className="stage" ref={box}>
      <div className="sheet-wrap">
      <div className={`sheet${drop.over ? ' over' : ''}`} {...drop.handlers}>
        <div className="sheet-drawing" aria-hidden="true">
          <MiniSchematic circuit={sampleCircuit} scan={scanning} lit={lit} />
          {scanning && <span className="sheet-scan" />}
        </div>
        <div className="sheet-actions">
          <button className="sheet-go" onClick={() => (touch ? camera : picker).current?.click()}>
            <svg width="22" height="19" viewBox="0 0 48 40" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="4" strokeLinejoin="round">
              <path d="M8 9h7l3-6h12l3 6h7a5 5 0 0 1 5 5v18a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5V14a5 5 0 0 1 5-5Z" />
              <circle cx="24" cy="22.5" r="7.5" />
            </svg>
            {touch ? 'Take a photo of yours' : 'Use your schematic'}
          </button>
          <span className="sheet-hint">
            {touch ? (
              <>
                or <button onClick={() => picker.current?.click()}>choose a picture</button>
              </>
            ) : (
              'or drop it here'
            )}
            , or <button onClick={onDraw}>draw it</button>
          </span>
          {!touch && <span className="sheet-files">LTspice (.asc) and KiCad (.kicad_sch) files open too, read without AI.</span>}
        </div>
        {drop.over && <div className="sheet-drop">Let go to open it</div>}
        <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={pick} />
        <input ref={picker} type="file" accept={OPEN_ACCEPT} multiple hidden onChange={pick} />
      </div>
      </div>

      <div className="stage-link" aria-hidden="true">
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 10h11m-4.5-4.5L15 10l-4.5 4.5" />
        </svg>
      </div>

      <div className="stage-board" role="img" aria-label="A breadboard being built step by step">
        <SceneView placement={placement} steps={steps} index={scanning ? last : index} view="tilted" demo />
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
      </div>
    </div>
  );
}
