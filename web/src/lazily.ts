// A piece of the app loaded the first time it is shown, so that the start page doesn't wait for
// it, or earlier when asked (preload). One that has already come shows at once, in the same render:
// no moment of an empty page, as a view transition moving into it would show.

import { lazy } from 'react';
import type { ComponentType } from 'react';

type Loaded<P> = { default: ComponentType<P> };

export function lazily<P extends object>(load: () => Promise<ComponentType<P>>) {
  let loaded: Loaded<P> | undefined;
  let loading: Promise<Loaded<P>> | undefined;
  const preload = () =>
    (loading ??= load().then(
      (c) => (loaded = { default: c }),
      (e: unknown) => {
        // Asked again, it tries again (the network may be back).
        loading = undefined;
        throw e;
      },
    ));
  // React takes any thenable: one that answers at once lets it show the piece without waiting.
  const now = (m: Loaded<P>) => ({ then: (done: (m: Loaded<P>) => void) => done(m) }) as unknown as Promise<Loaded<P>>;
  return Object.assign(
    lazy(() => (loaded ? now(loaded) : preload())),
    { preload, ready: () => !!loaded },
  );
}
