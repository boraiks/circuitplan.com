// Short links: a shared circuit kept here under a short name, so that its link is
// circuitplan.com/s/k7Qm2xP instead of the whole circuit. The name comes from the circuit itself,
// so the same circuit always gets the same link and is kept once. Nothing about who shared it is
// kept, and a link is never deleted: one sent around keeps working.
//
// A circuit can also be posted, and is then on the community page at once. One that should not be
// there is taken off by hand, in the database: listed = -1, and it can't be posted again.
//
// The long link still works without any of this, and the site falls back on it.

import type { Circuit } from '../core/src/circuit.ts';
import type { PinCatalog } from '../core/src/validate.ts';
import { fromShareCode, toShareCode } from '../core/src/share.ts';
import { MAX_TOPICS, TITLE_LENGTH, TOPICS } from './protocol.ts';
import type { CommunityAnswer, LinkAnswer, LinkRequest, Posted, Topic } from './protocol.ts';

// The little of a Cloudflare D1 database that is used here.
export interface Statement {
  bind(...values: (string | number)[]): Statement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<unknown>;
}
export interface Database {
  prepare(sql: string): Statement;
}

export interface LinkOptions {
  db: Database | undefined;
  catalog: () => Promise<PinCatalog>;
  // Takes one link from what may be made today. False when that is used up.
  take: () => Promise<boolean>;
  now?: Date;
}

// Links a day. A whole class can share from one network; the limit for everyone keeps the writes
// far below what the database allows.
export const LINK_CAPS = { network: 50, everyone: 20_000 };
// In characters, a little over the longest share code that opens.
export const MAX_REQUEST = 21_000;
// The shortest name, and the longest one tried when a shorter one is another circuit's.
const SHORTEST = 7;
const LONGEST = 12;
const NAME = new RegExp(`^[0-9A-Za-z]{${SHORTEST},${LONGEST}}$`);
const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

// The rest is for the community page. Listed: 1 on it, -1 taken off it. Posted: when it was put
// there. Topics: ",Timer,LED,". Parts: the part numbers and kinds, for search.
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS links (
  name TEXT PRIMARY KEY,
  code TEXT NOT NULL,
  title TEXT NOT NULL,
  made TEXT NOT NULL,
  listed INTEGER NOT NULL DEFAULT 0,
  posted TEXT NOT NULL DEFAULT '',
  topics TEXT NOT NULL DEFAULT '',
  parts TEXT NOT NULL DEFAULT ''
) WITHOUT ROWID`,
  'CREATE INDEX IF NOT EXISTS newest ON links (listed, posted)',
];
// Circuits on one page of the community.
export const PAGE = 24;

// The table is made the first time each copy of the worker needs it.
const made = new WeakMap<Database, Promise<unknown>>();
function ready(db: Database): Promise<unknown> {
  let once = made.get(db);
  if (!once) {
    once = SCHEMA.reduce<Promise<unknown>>((done, sql) => done.then(() => db.prepare(sql).run()), Promise.resolve());
    made.set(db, once);
    // The next request tries again.
    once.catch(() => made.delete(db));
  }
  return once;
}

// A long name in letters and digits, from the share code: its first characters are the short name.
async function nameOf(code: string): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(code)));
  let n = 0n;
  for (const byte of hash.slice(0, 16)) n = (n << 8n) | BigInt(byte);
  let name = '';
  for (let i = 0; i < LONGEST; i++, n /= 62n) name += DIGITS[Number(n % 62n)];
  return name;
}

const answer = (body: LinkAnswer, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });

// A title as it is shown: one line, no links in it. Undefined when it can't be shown.
export function titleOf(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const title = raw.normalize('NFC').replace(/[\p{Cc}\p{Cf}]/gu, ' ').replace(/\s+/g, ' ').trim();
  if ([...title].length < TITLE_LENGTH.min || [...title].length > TITLE_LENGTH.max) return undefined;
  if (/https?:|www\.|\.(com|net|org|io|ly|me|xyz|ru|tk)\b|@/i.test(title)) return undefined;
  return title;
}

function topicsOf(raw: unknown): Topic[] | undefined {
  if (!Array.isArray(raw) || raw.length > MAX_TOPICS || !raw.every((t) => (TOPICS as readonly unknown[]).includes(t))) return undefined;
  return [...new Set(raw as Topic[])];
}

// What a search finds a circuit by besides its title: "NE555P resistor capacitor led".
const partsOf = (circuit: Circuit): string => [...new Set(circuit.parts.map((p) => p.part ?? p.kind))].join(' ');

// POST /api/links with { code }: the short name of that circuit, kept if it is new. With a post, it
// is shown on the community page too, unless someone posted it first or it was taken off.
export async function handleLink(request: Request, { db, catalog, take, now = new Date() }: LinkOptions): Promise<Response> {
  if (!db) return answer({ error: 'off' }, 503);
  if (request.method !== 'POST') return answer({ error: 'bad-request' }, 405);
  if (Number(request.headers.get('content-length') ?? 0) > MAX_REQUEST) return answer({ error: 'too-big' }, 413);
  const text = await request.text();
  if (text.length > MAX_REQUEST) return answer({ error: 'too-big' }, 413);
  let body: Partial<Record<keyof LinkRequest, unknown>>;
  try {
    body = JSON.parse(text) ?? {};
  } catch {
    return answer({ error: 'bad-request' }, 400);
  }
  const { code, post } = body;
  if (typeof code !== 'string') return answer({ error: 'bad-request' }, 400);
  let posting: { title: string; topics: Topic[] } | undefined;
  if (post !== undefined) {
    const { title, topics } = (post ?? {}) as Record<string, unknown>;
    const shown = { title: titleOf(title), topics: topicsOf(topics) };
    if (!shown.topics) return answer({ error: 'bad-request' }, 400);
    if (!shown.title) return answer({ error: 'title' }, 400);
    posting = { title: shown.title, topics: shown.topics };
  }
  // Only a circuit that opens is kept, written again the way this version writes it, so that a
  // circuit shared from an older page gets the same link.
  let circuit;
  try {
    circuit = await fromShareCode(code, await catalog());
  } catch {
    return answer({ error: 'broken' }, 400);
  }
  if (!(await take())) return answer({ error: 'limit' }, 429);
  const plain = await toShareCode(circuit);
  await ready(db);
  const long = await nameOf(plain);
  for (let size = SHORTEST; size <= LONGEST; size++) {
    const name = long.slice(0, size);
    const kept = await db.prepare('SELECT code FROM links WHERE name = ?').bind(name).first<{ code: string }>();
    if (kept && kept.code !== plain) continue;
    if (!kept) {
      await db.prepare('INSERT INTO links (name, code, title, made) VALUES (?, ?, ?, ?) ON CONFLICT (name) DO NOTHING').bind(name, plain, circuit.title, now.toISOString().slice(0, 10)).run();
      // Two at once with different circuits: whoever was first has the name.
      const holder = await db.prepare('SELECT code FROM links WHERE name = ?').bind(name).first<{ code: string }>();
      if (holder?.code !== plain) continue;
    }
    if (!posting) return answer({ name });
    await db
      .prepare('UPDATE links SET listed = 1, title = ?, topics = ?, parts = ?, posted = ? WHERE name = ? AND listed = 0')
      .bind(posting.title, posting.topics.length ? `,${posting.topics.join(',')},` : '', partsOf(circuit), now.toISOString(), name)
      .run();
    const listed = (await db.prepare('SELECT listed FROM links WHERE name = ?').bind(name).first<{ listed: number }>())?.listed;
    return answer({ name, posted: listed === 1 });
  }
  return answer({ error: 'off' }, 503);
}

// GET /api/community: a page of the circuits posted, the newest first. ?topic= only those about it,
// ?q= those whose title or parts have it, ?from= the page that starts there.
export async function handleCommunity(url: URL, db: Database | undefined): Promise<Response> {
  if (!db) return Response.json({ error: 'off' } satisfies CommunityAnswer, { status: 503 });
  const topic = url.searchParams.get('topic') ?? '';
  const q = (url.searchParams.get('q') ?? '').trim().slice(0, 40);
  const from = Math.min(Math.max(0, Math.floor(Number(url.searchParams.get('from')) || 0)), 10_000);
  const where = ['listed = 1'];
  const values: (string | number)[] = [];
  if ((TOPICS as readonly string[]).includes(topic)) {
    where.push('topics LIKE ?');
    values.push(`%,${topic},%`);
  }
  if (q) {
    const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    where.push("(title LIKE ? ESCAPE '\\' OR parts LIKE ? ESCAPE '\\')");
    values.push(like, like);
  }
  await ready(db);
  const { results } = await db
    .prepare(`SELECT name, title, topics, posted, code FROM links WHERE ${where.join(' AND ')} ORDER BY posted DESC, name LIMIT ? OFFSET ?`)
    .bind(...values, PAGE + 1, from)
    .all<{ name: string; title: string; topics: string; posted: string; code: string }>();
  const circuits: Posted[] = results.slice(0, PAGE).map((r) => ({ ...r, topics: r.topics.split(',').filter((t): t is Topic => (TOPICS as readonly string[]).includes(t)) }));
  const body: CommunityAnswer = { circuits, more: results.length > PAGE };
  // A new post shows within the minute.
  return Response.json(body, { headers: { 'cache-control': 'public, max-age=30' } });
}

// GET /s/<name>: on to the circuit's long link, which the page opens as any other. A name that
// isn't known goes to an empty one, which the page says is broken.
export async function openLink(name: string, db: Database | undefined): Promise<Response> {
  let code = '';
  if (db && NAME.test(name)) {
    await ready(db);
    code = (await db.prepare('SELECT code FROM links WHERE name = ?').bind(name).first<{ code: string }>())?.code ?? '';
  }
  return new Response(null, { status: 302, headers: { location: `/#/c/${code}`, 'cache-control': code ? 'public, max-age=86400' : 'no-store' } });
}
