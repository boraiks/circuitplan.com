// Lays a circuit out for flat wires off the main thread, for the wire choice on the build screen
// (checkFlatFit in flatCheck.ts).

import type { Circuit } from '../../core/src/circuit.ts';
import { boardFor, flatFit } from './data.ts';

const scope = self as unknown as { onmessage: ((e: MessageEvent<{ circuit: Circuit; board: string }>) => void) | null; postMessage: (message: unknown) => void };
scope.onmessage = (e) => scope.postMessage(flatFit(e.data.circuit, boardFor(e.data.board)));
