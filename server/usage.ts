// How much CircuitPlan is used, a day at a time and by country: the numbers to show anyone who might
// sponsor it, and to see what is used at all. Nothing here says who: no address, no name, no
// circuit, no photo. Only how many times each thing was done that day, and from how many networks.
//
// It is kept in the links database. To look at it, in the Cloudflare dashboard (D1,
// circuitplan-links, Console):
//   SELECT day, event, SUM(n) AS n FROM usage GROUP BY day, event ORDER BY day DESC, event;
//   SELECT country, SUM(n) AS n FROM usage WHERE event = 'networks' GROUP BY country ORDER BY n DESC;

import type { Database } from './links.ts';

// What the page says it did. The rest is counted on the server, where it happens.
export const PAGE_EVENTS = [
  // The app opened.
  'visit',
  // An LTspice or KiCad file or a netlist opened, an example opened, the Draw screen opened.
  'file',
  'example',
  'draw',
  // A build started, and one that got to its last step.
  'build',
  'built',
] as const;
export const SERVER_EVENTS = [
  // A photo sent to be read, and one that needed the closer look.
  'read',
  'closer',
  // A circuit shared, posted, opened from its short link, said to work, reported.
  'share',
  'post',
  'open',
  'works',
  'report',
  // A photo given to improve CircuitPlan, and a call to a tool of the MCP server.
  'keep',
  'mcp',
  // A network that used the app that day, counted once.
  'networks',
] as const;
export type PageEvent = (typeof PAGE_EVENTS)[number];
export type UsageEvent = PageEvent | (typeof SERVER_EVENTS)[number];

// What the page may say in a day: a network that says more is not counted for the rest of the
// day, and all of them together can't fill the database.
export const USAGE_CAPS = { network: 300, everyone: 200_000 };
const MAX_BODY = 100;

const SCHEMA = `CREATE TABLE IF NOT EXISTS usage (
  day TEXT NOT NULL,
  event TEXT NOT NULL,
  country TEXT NOT NULL,
  n INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, event, country)
) WITHOUT ROWID`;

const made = new WeakMap<Database, Promise<unknown>>();
function ready(db: Database): Promise<unknown> {
  let once = made.get(db);
  if (!once) {
    once = db.prepare(SCHEMA).run();
    made.set(db, once);
    once.catch(() => made.delete(db));
  }
  return once;
}

// One more of `event` today from `country`.
export async function count(db: Database | undefined, day: string, event: UsageEvent, country: string): Promise<void> {
  if (!db) return;
  await ready(db);
  await db.prepare('INSERT INTO usage (day, event, country, n) VALUES (?, ?, ?, 1) ON CONFLICT (day, event, country) DO UPDATE SET n = n + 1').bind(day, event, country).run();
}

// The two letters Cloudflare gives for where a request came from, or XX.
export function countryOf(request: Request): string {
  const country = (request as Request & { cf?: { country?: unknown } }).cf?.country;
  return typeof country === 'string' && /^[A-Z]{2}$/.test(country) ? country : 'XX';
}

// What an answer of the site counts as, if anything: a link made, a post, a mark.
export function eventsOf(answer: unknown): UsageEvent[] {
  const a = (answer ?? {}) as Record<string, unknown>;
  if (typeof a.name === 'string') return a.posted === true ? ['share', 'post'] : ['share'];
  if (typeof a.built === 'number') return ['works'];
  if (a.reported === true) return ['report'];
  return [];
}

export interface UsageOptions {
  db: Database | undefined;
  day: string;
  country: string;
  // One more for the network asking: 'first' when it is its first today, 'no' past the limit.
  take: () => Promise<'first' | 'again' | 'no'>;
}

// POST /api/usage with { event }: what the page did. Always answered with nothing, so a page never
// waits for it or shows anything about it.
export async function handleUsage(request: Request, { db, day, country, take }: UsageOptions): Promise<Response> {
  const none = (status = 204) => new Response(null, { status, headers: { 'cache-control': 'no-store' } });
  if (request.method !== 'POST') return none(405);
  if (!db) return none();
  if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY) return none(413);
  const text = await request.text();
  if (text.length > MAX_BODY) return none(413);
  let event: unknown;
  try {
    event = (JSON.parse(text) ?? {}).event;
  } catch {
    return none(400);
  }
  if (!(PAGE_EVENTS as readonly unknown[]).includes(event)) return none(400);
  const seen = await take();
  if (seen === 'no') return none();
  await count(db, day, event as PageEvent, country);
  if (seen === 'first') await count(db, day, 'networks', country);
  return none();
}
