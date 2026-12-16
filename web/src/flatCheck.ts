// Whether flat wires fit, worked out in a worker so the board shows at once and the choice is
// ready before the student makes it. Where a module worker can't start, it is worked out here,
// once the board is up. Returns a function that stops it.

import type { Circuit } from '../../core/src/circuit.ts';
import { boardFor, flatFit } from './data.ts';
import type { FlatFit } from './data.ts';

export function checkFlatFit(circuit: Circuit, board: string, done: (fit: FlatFit) => void): () => void {
  let worker: Worker | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const here = () => {
    worker?.terminate();
    worker = undefined;
    timer = setTimeout(() => done(flatFit(circuit, boardFor(board))), 0);
  };
  try {
    worker = new Worker(new URL('./flatFit.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<FlatFit>) => done(e.data);
    worker.onerror = (e) => {
      e.preventDefault();
      here();
    };
    worker.postMessage({ circuit, board });
  } catch {
    here();
  }
  return () => {
    worker?.terminate();
    if (timer) clearTimeout(timer);
  };
}
