import { useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import type { Names } from '../../core/src/called.ts';
import type { Lettering, RailOrder } from '../../core/src/board.ts';
import type { Placement } from '../../core/src/place.ts';
import type { FaultCheck } from '../../core/src/faults.ts';
import type { BuildStep } from '../../core/src/steps.ts';
import { No3D } from './No3D.tsx';
import { has3D } from './scene/has3d.ts';
import type { BoardScene, Tip, ViewMode } from './scene/BoardScene.ts';

interface Props {
  placement: Placement;
  steps: BuildStep[];
  // What the parts are called on the tags: by their refs where this is left out.
  names?: Names;
  index: number;
  view: ViewMode;
  // On the last step: the line of the list of what to check whose part to show, and what to do when
  // a tap on the board picks something else.
  pointed?: FaultCheck;
  onPicked?: () => void;
  // Which rail is which colour on the student's board, and which letters it prints by its rows:
  // no row letters are printed on the board until that is known.
  rails?: RailOrder;
  lettering?: Lettering;
  // How much of the bottom of the picture something covers, in pixels.
  under?: number;
  // The steps go by on their own.
  passing?: boolean;
  // For the start screen; 'close' frames only what the circuit uses.
  demo?: boolean | 'close';
  // Filled with a way to take a picture of the board.
  shot?: RefObject<(() => string) | null>;
}

// After the browser's next paint.
const afterPaint = () => new Promise<void>((done) => requestAnimationFrame(() => setTimeout(done)));

export function SceneView(props: Props) {
  const [failed, setFailed] = useState(false);
  if (has3D && !failed) return <Scene {...props} onFail={() => setFailed(true)} />;
  return <No3D>{!props.demo && 'You can still build: every step names its holes.'}</No3D>;
}

function Scene({ placement, steps, names, index, view, pointed, onPicked, rails, lettering, under = 0, passing = false, demo = false, shot, onFail }: Props & { onFail: () => void }) {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<BoardScene | null>(null);
  const [hover, setHover] = useState<{ tip: Tip; x: number; y: number } | null>(null);
  // The 3D code comes in a file of its own, loaded the first time a board is shown, and the scene is
  // made once the page has been painted, so that the page never waits for it. Until then there is
  // no scene, and once it is there the effects below give it the board.
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let s: BoardScene | undefined;
    let gone = false;
    Promise.all([import('./scene/BoardScene.ts'), afterPaint()]).then(
      ([{ BoardScene }]) => {
        if (gone) return;
        try {
          s = new BoardScene(host.current!);
        } catch {
          return onFail();
        }
        const made = s;
        made.onHover = setHover;
        scene.current = made;
        if (shot) shot.current = () => made.picture();
        setReady(true);
      },
      () => {
        if (!gone) onFail();
      },
    );
    return () => {
      gone = true;
      s?.dispose();
      scene.current = null;
      if (shot) shot.current = null;
    };
  }, []);

  useEffect(() => {
    scene.current?.setPlacement(placement, rails, lettering, names);
    scene.current?.showStep(steps, index);
    // index is applied by the next effect; a new placement starts from a full rebuild.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placement, rails, lettering, names, ready]);

  useEffect(() => {
    scene.current?.showStep(steps, index);
  }, [steps, index, ready]);

  // After those two, which show the whole board again.
  useEffect(() => {
    scene.current?.point(pointed?.step, pointed?.also);
  }, [pointed, placement, rails, lettering, steps, index, ready]);

  useEffect(() => {
    if (scene.current) scene.current.onPicked = onPicked ?? (() => {});
  }, [onPicked, ready]);

  useEffect(() => {
    scene.current?.setUnder(under);
  }, [under, ready]);

  useEffect(() => {
    scene.current?.setPassing(passing);
  }, [passing, ready]);

  useEffect(() => {
    scene.current?.setView(view);
  }, [view, ready]);

  useEffect(() => {
    scene.current?.setDemoMode(!!demo, demo === 'close');
  }, [demo, ready]);

  return (
    <>
      <div className="scene-host" ref={host} />
      {hover && (
        <div key={hover.tip.title + hover.tip.sub} className={`tip${hover.x > (host.current?.clientWidth ?? Infinity) / 2 ? ' tip-left' : ''}`} style={{ left: hover.x, top: hover.y }} role="status">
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
