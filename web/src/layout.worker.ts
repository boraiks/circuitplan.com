// Lays a circuit out off the main thread, for the wires asked for (aside.ts): on a crowded board
// that can take many seconds, and the page would stand still all that time.

import { answerTo } from './prepare.ts';
import type { Ask } from './prepare.ts';

const scope = self as unknown as { onmessage: ((e: MessageEvent<Ask>) => void) | null; postMessage: (message: unknown) => void };
scope.onmessage = (e) => scope.postMessage(answerTo(e.data));
