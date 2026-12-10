// Short links: a shared circuit kept here under a short name, so that its link is
// circuitplan.com/s/k7Qm2xP instead of the whole circuit. The name comes from the circuit itself,
// so the same circuit always gets the same link and is kept once. Nothing about who shared it is
// kept, and a link is never deleted: one sent around keeps working.
//
// A circuit can also be posted, and is then on the community page at once. Whoever builds it can
// say it works, and anyone can report it: one that REPORTS_TO_HIDE networks report is hidden until
// it is looked at. A mark made by mistake can be taken back the same day. By hand, in the database: listed = -1 takes it off for good (it can't be posted
// again), listed = 2 keeps it on whatever the reports, and reports = 0 shows it again.
//
// The long link still works without any of this, and the site falls back on it.

import type { Circuit } from '../core/src/circuit.ts';
import type { PinCatalog } from '../core/src/validate.ts';
import { fromShareCode, toShareCode } from '../core/src/share.ts';
import { MAX_TOPICS, TITLE_LENGTH, TOPICS } from './protocol.ts';
import type { CommunityAnswer, Counts, LinkAnswer, LinkRequest, MarkAnswer, MarkRequest, Posted, Topic } from './protocol.ts';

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

// The rest is for the community page. Listed: 1 on it, 2 kept on it by hand, -1 taken off it.
// Posted: when it was put there. Topics: ",Timer,LED,". Parts: the part numbers and kinds, for
// search. Built: how many found it works. Reports: how many networks asked to take it off.
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS links (
  name TEXT PRIMARY KEY,
  code TEXT NOT NULL,
  title TEXT NOT NULL,
  made TEXT NOT NULL,
  listed INTEGER NOT NULL DEFAULT 0,
  posted TEXT NOT NULL DEFAULT '',
  topics TEXT NOT NULL DEFAULT '',
  parts TEXT NOT NULL DEFAULT '',
  built INTEGER NOT NULL DEFAULT 0,
  reports INTEGER NOT NULL DEFAULT 0
) WITHOUT ROWID`,
  'CREATE INDEX IF NOT EXISTS newest ON links (listed, posted)',
  'CREATE INDEX IF NOT EXISTS most_built ON links (listed, built)',
];
// Reports from this many networks hide a post until it is looked at.
export const REPORTS_TO_HIDE = 3;
const SHOWN = `(listed = 2 OR (listed = 1 AND reports < ${REPORTS_TO_HIDE}))`;
// Marks a day: one network can say a circuit works or report one this many times.
export const MARK_CAPS = { network: 30, everyone: 50_000 };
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
    const shown = await db.prepare(`SELECT 1 AS yes FROM links WHERE name = ? AND ${SHOWN}`).bind(name).first();
    return answer({ name, posted: !!shown });
  }
  return answer({ error: 'off' }, 503);
}

// GET /api/community: a page of the circuits posted, the newest first. ?topic= only those about it
// (?topic=Timer,LED: about either), ?q= those whose title or parts have it, ?from= the page that starts there. The first page also
// counts every circuit on the community page and those about each topic, whatever is asked.
export async function handleCommunity(url: URL, db: Database | undefined): Promise<Response> {
  if (!db) return Response.json({ error: 'off' } satisfies CommunityAnswer, { status: 503 });
  const topics = (url.searchParams.get('topic') ?? '').split(',').filter((t) => (TOPICS as readonly string[]).includes(t));
  const q = (url.searchParams.get('q') ?? '').trim().slice(0, 40);
  const from = Math.min(Math.max(0, Math.floor(Number(url.searchParams.get('from')) || 0)), 10_000);
  const where = [SHOWN];
  const values: (string | number)[] = [];
  if (topics.length) {
    where.push(`(${topics.map(() => 'topics LIKE ?').join(' OR ')})`);
    values.push(...topics.map((t) => `%,${t},%`));
  }
  if (q) {
    const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    where.push("(title LIKE ? ESCAPE '\\' OR parts LIKE ? ESCAPE '\\')");
    values.push(like, like);
  }
  await ready(db);
  const { results } = await db
    .prepare(`SELECT name, title, topics, posted, code, built FROM links WHERE ${where.join(' AND ')} ORDER BY ${url.searchParams.get('sort') === 'built' ? 'built DESC, ' : ''}posted DESC, name LIMIT ? OFFSET ?`)
    .bind(...values, PAGE + 1, from)
    .all<{ name: string; title: string; topics: string; posted: string; code: string; built: number }>();
  const circuits: Posted[] = results.slice(0, PAGE).map((r) => ({ ...r, topics: r.topics.split(',').filter((t): t is Topic => (TOPICS as readonly string[]).includes(t)) }));
  const body: CommunityAnswer = { circuits, more: results.length > PAGE, ...(from ? {} : { counts: await countsOf(db) }) };
  // A new post shows within the minute.
  return Response.json(body, { headers: { 'cache-control': 'public, max-age=30' } });
}

async function countsOf(db: Database): Promise<Counts> {
  const row = await db
    .prepare(`SELECT COUNT(*) AS n, ${TOPICS.map((_, i) => `SUM(topics LIKE ?) AS t${i}`).join(', ')} FROM links WHERE ${SHOWN}`)
    .bind(...TOPICS.map((t) => `%,${t},%`))
    .first<Record<string, number | null>>();
  return { all: row?.n ?? 0, topics: Object.fromEntries(TOPICS.map((t, i) => [t, row?.[`t${i}`] ?? 0])) as Record<Topic, number> };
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

export interface MarkOptions {
  db: Database | undefined;
  catalog: () => Promise<PinCatalog>;
  // Takes one mark of this kind on this post for the network asking, and one of what it may mark
  // today. False when it marked this one already, or has used up the day.
  take: (name: string, mark: MarkRequest['mark']) => Promise<boolean>;
  // Gives back the mark this network made on this post today. False when it made none.
  giveBack: (name: string, mark: MarkRequest['mark']) => Promise<boolean>;
}

const marked = (body: MarkAnswer, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });

// POST /api/community/mark with { code, mark }: the circuit is found by what it is, so a circuit
// changed after it was opened is not the one posted, and is not counted.
export async function handleMark(request: Request, { db, catalog, take, giveBack }: MarkOptions): Promise<Response> {
  if (!db) return marked({ error: 'off' }, 503);
  if (request.method !== 'POST') return marked({ error: 'bad-request' }, 405);
  if (Number(request.headers.get('content-length') ?? 0) > MAX_REQUEST) return marked({ error: 'bad-request' }, 413);
  const text = await request.text();
  if (text.length > MAX_REQUEST) return marked({ error: 'bad-request' }, 413);
  let body: Partial<Record<keyof MarkRequest, unknown>>;
  try {
    body = JSON.parse(text) ?? {};
  } catch {
    return marked({ error: 'bad-request' }, 400);
  }
  const { code, mark, undo = false } = body;
  if (typeof code !== 'string' || (mark !== 'built' && mark !== 'report') || typeof undo !== 'boolean') return marked({ error: 'bad-request' }, 400);
  let plain;
  try {
    plain = await toShareCode(await fromShareCode(code, await catalog()));
  } catch {
    return marked({ error: 'broken' }, 400);
  }
  await ready(db);
  const long = await nameOf(plain);
  let name: string | undefined;
  for (let size = SHORTEST; size <= LONGEST && !name; size++) {
    // A post its reports hid can still have one taken back.
    const row = await db.prepare(`SELECT code FROM links WHERE name = ? AND ${undo ? 'listed >= 1' : SHOWN}`).bind(long.slice(0, size)).first<{ code: string }>();
    if (row?.code === plain) name = long.slice(0, size);
  }
  if (!name) return marked({ error: 'unknown' }, 404);
  const column = mark === 'built' ? 'built' : 'reports';
  if (undo) {
    if (!(await giveBack(name, mark))) return marked({ error: 'not-marked' }, 409);
    await db.prepare(`UPDATE links SET ${column} = MAX(${column} - 1, 0) WHERE name = ?`).bind(name).run();
    return marked({ undone: true });
  }
  if (!(await take(name, mark))) return marked({ error: 'limit' }, 429);
  if (mark === 'report') {
    await db.prepare('UPDATE links SET reports = reports + 1 WHERE name = ?').bind(name).run();
    return marked({ reported: true });
  }
  await db.prepare('UPDATE links SET built = built + 1 WHERE name = ?').bind(name).run();
  const row = await db.prepare('SELECT built FROM links WHERE name = ?').bind(name).first<{ built: number }>();
  return marked({ built: row?.built ?? 0 });
}
