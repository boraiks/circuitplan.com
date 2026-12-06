// Lays a circuit out for flat wires off the main thread, for the wire choice on the build screen
// (checkFlatFit in flatCheck.ts).

import type { Circuit } from '../../core/src/circuit.ts';
import { flatFit } from './data.ts';

const scope = self as unknown as { onmessage: ((e: MessageEvent<Circuit>) => void) | null; postMessage: (message: unknown) => void };
scope.onmessage = (e) => scope.postMessage(flatFit(e.data));
