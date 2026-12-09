// A short link for a share code, made by the site's server (server/links.ts). When anything goes
// wrong, no server behind the page, no network, the day's links used up, it is the long link, which
// opens the same circuit.

import type { LinkAnswer } from '../../server/protocol.ts';

const made = new Map<string, Promise<string>>();
// In milliseconds.
const WAIT = 4000;

export function shortLink(code: string, long: string): Promise<string> {
  let link = made.get(code);
  if (!link) {
    link = fetch('/api/links', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code }),
      signal: AbortSignal.timeout(WAIT),
    }).then(async (r) => {
      const answer = (await r.json()) as LinkAnswer;
      if (!('name' in answer)) throw new Error(answer.error);
      return `${window.location.origin}/s/${answer.name}`;
    });
    made.set(code, link);
    // Tried again on the next share.
    link.catch(() => made.delete(code));
  }
  return link.catch(() => long);
}
