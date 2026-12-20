// Lays a circuit out off the main thread, for the wires asked for (aside.ts): on a crowded board
// that can take many seconds, and the page would stand still all that time.

import type { Ask } from './aside.ts';
import { layOut } from './data.ts';

const scope = self as unknown as { onmessage: ((e: MessageEvent<Ask>) => void) | null; postMessage: (message: unknown) => void };
scope.onmessage = (e) => scope.postMessage(layOut(e.data.circuit, e.data.wires));
