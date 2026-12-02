import { useEffect, useRef, useState } from 'react';
import type { Placement } from '../../core/src/place.ts';
import type { BuildStep } from '../../core/src/steps.ts';
import { BoardScene } from './scene/BoardScene.ts';
import type { Tip, ViewMode } from './scene/BoardScene.ts';

interface Props {
  placement: Placement;
  steps: BuildStep[];
  index: number;
  view: ViewMode;
  onPick: (key: string) => void;
  // For the start screen's demo: no magnifier, and blink the LED when this flips to true.
  inset?: boolean;
  blink?: boolean;
  demo?: boolean;
}

export function SceneView({ placement, steps, index, view, onPick, inset = true, blink = false, demo = false }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<BoardScene | null>(null);
  const [hover, setHover] = useState<{ tip: Tip; x: number; y: number } | null>(null);
  const pickRef = useRef(onPick);
  pickRef.current = onPick;

  useEffect(() => {
    const s = new BoardScene(host.current!);
    s.onHover = setHover;
    s.onPick = (key) => pickRef.current(key);
    scene.current = s;
    return () => {
      s.dispose();
      scene.current = null;
    };
  }, []);

  useEffect(() => {
    scene.current?.setPlacement(placement);
    scene.current?.showStep(steps, index);
    // index is applied by the next effect; a new placement starts from a full rebuild.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placement]);

  useEffect(() => {
    scene.current?.showStep(steps, index);
  }, [steps, index]);

  useEffect(() => {
    scene.current?.setView(view);
  }, [view]);

  useEffect(() => {
    scene.current?.setInsetEnabled(inset);
  }, [inset]);

  useEffect(() => {
    scene.current?.setDemoMode(demo);
  }, [demo]);

  useEffect(() => {
    if (blink) scene.current?.blinkLeds(3);
  }, [blink]);

  return (
    <>
      <div className="scene-host" ref={host} />
      {hover && (
        <div key={hover.tip.title + hover.tip.sub} className="tip" style={{ left: hover.x, top: hover.y }} role="status">
          {hover.tip.swatch && <span className="tip-dot" style={{ background: hover.tip.swatch }} />}
          <span className="tip-text">
            <span className="tip-title">{hover.tip.title}</span>
            {hover.tip.sub && <span className="tip-sub">{hover.tip.sub}</span>}
          </span>
        </div>
      )}
    </>
  );
}
