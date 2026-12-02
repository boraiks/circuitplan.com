import { useEffect, useMemo, useRef, useState } from 'react';
import { prepare, sampleCircuit } from './data.ts';
import { SceneView } from './SceneView.tsx';

// The start screen's centrepiece: the real 3D guide building the example circuit on its
// own, one part at a time, then blinking the LED and starting over. It pauses when
// scrolled out of view, and stays on the finished board for viewers who prefer less motion.
export function HeroPlayer({ onOpen }: { onOpen: () => void }) {
  const { placement, steps } = useMemo(() => prepare(sampleCircuit), []);
  const last = steps.length - 1;
  const reduce = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const [index, setIndex] = useState(reduce ? last : 0);
  const [visible, setVisible] = useState(true);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = box.current;
    if (!el || !('IntersectionObserver' in window)) return;
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { threshold: 0.2 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (reduce || !visible) return;
    const delay = index === last ? 3400 : index === 0 ? 1500 : 950;
    const t = window.setTimeout(() => setIndex((i) => (i >= last ? 0 : i + 1)), delay);
    return () => clearTimeout(t);
  }, [index, visible, last, reduce]);

  return (
    <div className="hero-card" ref={box}>
      <div className="hero-scene">
        <SceneView placement={placement} steps={steps} index={index} view="tilted" onPick={() => {}} inset={false} blink={index === last} demo />
      </div>
      <div className="hero-caption">
        <span className="hero-step mono">
          {index + 1}/{steps.length}
        </span>
        <span className="hero-title">{steps[index].title}</span>
        <button className="hero-open" onClick={onOpen}>
          Open this guide →
        </button>
      </div>
    </div>
  );
}
