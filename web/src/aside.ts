// Laying a circuit out in a worker (layout.worker.ts), so that the page goes on while it takes its
// time. Each layout has a worker to itself: the flat wire check and the board being shown are
// worked out side by side, and one that is no longer wanted is stopped at once. Where a module
// worker can't start, it is laid out here, after a moment. Returns a function that stops it; once
// stopped, its answer never comes.

import type { Ask, Laid } from './prepare.ts';

// What is used of a worker, so that a test can stand in for one.
export interface Thread {
  onmessage: ((e: MessageEvent<Laid>) => void) | null;
  onerror: ((e: ErrorEvent) => void) | null;
  postMessage(ask: Ask): void;
  terminate(): void;
}

export function layOutAside(ask: Ask, done: (laid: Laid) => void): () => void {
  return runAside(ask, done, take, here, keep);
}

// A worker that has answered stays for the next layout, one at most: a new one has to load the
// layout code again first, which can take longer than a small circuit's layout.
let spare: Thread | undefined;
const open = (): Thread => new Worker(new URL('./layout.worker.ts', import.meta.url), { type: 'module' });
const take = (): Thread => {
  const thread = spare ?? open();
  spare = undefined;
  return thread;
};

// Starts that worker before the first layout is asked for, for a student who is about to build.
export function warmUp(): void {
  try {
    spare ??= open();
  } catch {
    // No module workers here: the board is laid out in the page when asked.
  }
}
const keep = (thread: Thread) => {
  if (spare) thread.terminate();
  else spare = thread;
};

// Here, without a worker: with the code the worker loads (prepare.ts), only fetched for it then.
const here = (ask: Ask) => import('./prepare.ts').then((p) => p.answerTo(ask));

// free: what becomes of a worker once it has answered. One stopped before that is ended.
export function runAside(ask: Ask, done: (laid: Laid) => void, start: () => Thread, inPage: (ask: Ask) => Laid | Promise<Laid>, free = (thread: Thread) => thread.terminate()): () => void {
  let stopped = false;
  let thread: Thread | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stop = () => {
    stopped = true;
    thread?.terminate();
    thread = undefined;
    clearTimeout(timer);
  };
  const answer = (laid: Laid) => {
    if (stopped) return;
    const answered = thread;
    thread = undefined;
    stop();
    if (answered) {
      answered.onmessage = null;
      answered.onerror = null;
      free(answered);
    }
    done(laid);
  };
  const instead = () => {
    thread?.terminate();
    thread = undefined;
    timer = setTimeout(() => {
      if (!stopped) void Promise.resolve(inPage(ask)).then(answer);
    }, 0);
  };
  try {
    thread = start();
    thread.onmessage = (e) => answer(e.data);
    thread.onerror = (e) => {
      e.preventDefault();
      instead();
    };
    thread.postMessage(ask);
  } catch {
    instead();
  }
  return stop;
}
