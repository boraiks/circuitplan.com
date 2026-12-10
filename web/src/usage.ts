// Tells the site what was done here, for the day's counts (server/usage.ts): which thing only,
// never which circuit, file or photo. Nothing waits for it, and nothing is said if it fails.

import type { PageEvent } from '../../server/usage.ts';

export function counted(event: PageEvent): void {
  try {
    navigator.sendBeacon?.('/api/usage', JSON.stringify({ event }));
  } catch {
    // Not counted, and that is all.
  }
}
