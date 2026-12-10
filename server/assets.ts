// The app's own files (/assets/), whose names change whenever they do: a browser may keep one for a
// year without asking again. Only one that was there, though. A file that isn't, as a page from an
// earlier version still asks for, or one asked for while a new version goes up, says so afresh
// each time: a "not found" kept for a year would keep the app from starting in that browser.

export const KEEP = 'public, max-age=31536000, immutable';
export const ASK_AGAIN = 'no-store';

export function keptIfFound(response: Response): Response {
  const answer = new Response(response.body, response);
  // A 304 says the browser's copy is still the one, so it is kept as long again.
  answer.headers.set('cache-control', response.ok || response.status === 304 ? KEEP : ASK_AGAIN);
  return answer;
}
