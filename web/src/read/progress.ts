// How far along a reading looks, for the bar on the Snap screen. The reader says nothing about
// its own progress, so this goes by how long each step usually takes (measured on hand-drawn
// photos): it slows down when a step runs long instead of stopping, jumps ahead when a step ends
// early, and never goes back.

import { useEffect, useRef, useState } from 'react';
import type { ReadStep } from '../../../core/src/read-flow.ts';

// Where the bar heads in each step, from where it is, and about how long the step takes.
const STEPS: Record<ReadStep, { to: (from: number) => number; seconds: number }> = {
  reading: { to: () => 50, seconds: 45 },
  // The cheap looks again, at the picture turned upright.
  turning: { to: (from) => Math.max(50, from + 30), seconds: 45 },
  checking: { to: (from) => Math.min(from + 4, 60), seconds: 1 },
  rereading: { to: () => 92, seconds: 40 },
  comparing: { to: () => 97, seconds: 1 },
};

export function useReadProgress(phase: ReadStep | 'idle' | 'done'): number {
  const [percent, setPercent] = useState(0);
  const shown = useRef(0);
  useEffect(() => {
    if (phase === 'idle' || phase === 'done') {
      shown.current = phase === 'done' ? 100 : 0;
      setPercent(shown.current);
      return;
    }
    const from = shown.current;
    const { to, seconds } = STEPS[phase];
    const end = Math.max(from, to(from));
    const at = Date.now();
    const tick = () => {
      const t = (Date.now() - at) / 1000;
      shown.current = Math.max(shown.current, from + (end - from) * (1 - Math.exp((-2 * t) / seconds)));
      setPercent(Math.floor(shown.current));
    };
    tick();
    const timer = setInterval(tick, 250);
    return () => clearInterval(timer);
  }, [phase]);
  return percent;
}
