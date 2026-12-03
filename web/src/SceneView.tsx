import { useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import type { Placement } from '../../core/src/place.ts';
import type { BuildStep } from '../../core/src/steps.ts';
import { No3D } from './No3D.tsx';
import { BoardScene } from './scene/BoardScene.ts';
import { has3D } from './scene/has3d.ts';
import type { Tip, ViewMode } from './scene/BoardScene.ts';

interface Props {
  placement: Placement;
  steps: BuildStep[];
  index: number;
  view: ViewMode;
  onPick: (key: string) => void;
  // For the start screen's demo: no magnifier.
  inset?: boolean;
  demo?: boolean;
  // Filled with a way to take a picture of the board.
  shot?: RefObject<(() => string) | null>;
}

export function SceneView(props: Props) {
  const [failed, setFailed] = useState(false);
  if (has3D && !failed) return <Scene {...props} onFail={() => setFailed(true)} />;
  return <No3D>{!props.demo && 'You can still build: every step names its holes.'}</No3D>;
}

function Scene({ placement, steps, index, view, onPick, inset = true, demo = false, shot, onFail }: Props & { onFail: () => void }) {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<BoardScene | null>(null);
  const [hover, setHover] = useState<{ tip: Tip; x: number; y: number } | null>(null);
  const pickRef = useRef(onPick);
  pickRef.current = onPick;

  useEffect(() => {
    let s: BoardScene;
    try {
      s = new BoardScene(host.current!);
    } catch {
      return onFail();
    }
    s.onHover = setHover;
    s.onPick = (key) => pickRef.current(key);
    scene.current = s;
    if (shot) shot.current = () => s.picture();
    return () => {
      s.dispose();
      scene.current = null;
      if (shot) shot.current = null;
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
