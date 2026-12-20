// Pictures of finished boards, for the cards on the community page. One hidden 3D scene draws
// them one after another, and each picture is kept for the rest of the visit: a live 3D view per
// card would be far too heavy, and a browser allows only a few at once. Nothing is sent anywhere.

import type { Lettering } from '../../core/src/board.ts';
import type { Circuit } from '../../core/src/circuit.ts';
import type { Ask } from './aside.ts';
import { prepare } from './data.ts';
import type { Laid, Prepared } from './data.ts';
import type { BoardScene } from './scene/BoardScene.ts';
import { has3D } from './scene/has3d.ts';
import { keptLettering } from './work.ts';

// The picture's size on the page, about a card's, drawn sharp on a fine screen.
const WIDTH = 360;
const HEIGHT = 252;

const pictures = new Map<string, Promise<string | null>>();
let queue: Promise<unknown> = Promise.resolve();
let painter: { scene: BoardScene; host: HTMLDivElement } | undefined;
// Flat wires are tidier to look at, but laying them out can take a second on a crowded board, so
// a worker does it, as for the build screen. Null once it can't start: then the wires stand up.
let flat: Worker | null | undefined;

function flatLaid(circuit: Circuit): Promise<Prepared | null> {
  if (flat === undefined) {
    try {
      flat = new Worker(new URL('./layout.worker.ts', import.meta.url), { type: 'module' });
    } catch {
      flat = null;
    }
  }
  const worker = flat;
  if (!worker) return Promise.resolve(null);
  // One at a time, as the pictures are drawn.
  return new Promise((done) => {
    worker.onmessage = (e: MessageEvent<Laid>) => done(e.data.kind === 'fits' ? e.data.prepared : null);
    worker.onerror = (e) => {
      e.preventDefault();
      worker.terminate();
      flat = null;
      done(null);
    };
    worker.postMessage({ circuit, wires: 'flat' } satisfies Ask);
  });
}

async function paint(circuit: Circuit, lettering: Lettering | undefined): Promise<string | null> {
  if (!has3D) return null;
  let prepared = await flatLaid(circuit);
  try {
    prepared ??= prepare(circuit);
  } catch {
    return null;
  }
  if (!painter) {
    const { BoardScene } = await import('./scene/BoardScene.ts');
    const host = document.createElement('div');
    host.setAttribute('aria-hidden', 'true');
    host.style.cssText = `position: fixed; left: -10000px; top: 0; width: ${WIDTH}px; height: ${HEIGHT}px; pointer-events: none;`;
    document.body.append(host);
    const scene = new BoardScene(host);
    // Full colour, nothing to read beside the holes, and the board's whole depth with a few free
    // columns either side of the circuit, as on the start page.
    scene.setDemoMode(true);
    painter = { scene, host };
  }
  const { scene } = painter;
  scene.setPlacement(prepared.placement, undefined, lettering);
  // The last step: everything in, the power connected, the LEDs as the finished circuit has them.
  scene.showStep(prepared.steps, prepared.steps.length - 1);
  // Which also sizes the picture to its box, so nothing waits for the page to be drawn.
  scene.setView('tilted');
  return scene.still();
}

// The finished board of a circuit, or null where there is no 3D or no layout for it. Its rows
// have the letters of the viewer's own board once they have said in a build which it has, and
// none before.
export function boardPicture(key: string, circuit: Circuit): Promise<string | null> {
  const lettering = keptLettering();
  const kept = `${key}:${lettering ?? ''}`;
  let made = pictures.get(kept);
  if (!made) {
    made = queue.then(() => paint(circuit, lettering)).catch(() => null);
    queue = made;
    pictures.set(kept, made);
  }
  return made;
}

// The page that wanted pictures is gone: so is the scene, once it has drawn what was asked. The
// pictures stay.
export function letGo(): void {
  queue = queue.then(() => {
    painter?.scene.dispose();
    painter?.host.remove();
    painter = undefined;
    flat?.terminate();
    flat = undefined;
  });
}
