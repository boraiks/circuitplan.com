// Short links: a shared circuit kept here under a short name, so that its link is
// circuitplan.com/s/k7Qm2xP instead of the whole circuit. The name comes from the circuit itself,
// so the same circuit always gets the same link and is kept once. Nothing about who shared it is
// kept, and a link is never deleted: one sent around keeps working.
//
// The long link still works without any of this, and the site falls back on it.

import type { PinCatalog } from '../core/src/validate.ts';
import { fromShareCode, toShareCode } from '../core/src/share.ts';
import type { LinkAnswer } from './protocol.ts';

// The little of a Cloudflare D1 database that is used here.
export interface Statement {
  bind(...values: (string | number)[]): Statement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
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

// Listed and tags are for the community page: a link is shown there only once its owner offers it
// and it is looked over (1 offered, 2 shown).
const SCHEMA = `CREATE TABLE IF NOT EXISTS links (
  name TEXT PRIMARY KEY,
  code TEXT NOT NULL,
  title TEXT NOT NULL,
  made TEXT NOT NULL,
  listed INTEGER NOT NULL DEFAULT 0,
  tags TEXT NOT NULL DEFAULT ''
) WITHOUT ROWID`;

// The table is made the first time each copy of the worker needs it.
const made = new WeakMap<Database, Promise<unknown>>();
function ready(db: Database): Promise<unknown> {
  let once = made.get(db);
  if (!once) {
    once = db.prepare(SCHEMA).run();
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

// POST /api/links with { code }: the short name of that circuit, kept if it is new.
export async function handleLink(request: Request, { db, catalog, take, now = new Date() }: LinkOptions): Promise<Response> {
  if (!db) return answer({ error: 'off' }, 503);
  if (request.method !== 'POST') return answer({ error: 'bad-request' }, 405);
  if (Number(request.headers.get('content-length') ?? 0) > MAX_REQUEST) return answer({ error: 'too-big' }, 413);
  const text = await request.text();
  if (text.length > MAX_REQUEST) return answer({ error: 'too-big' }, 413);
  let code: unknown;
  try {
    code = (JSON.parse(text) as { code?: unknown })?.code;
  } catch {
    return answer({ error: 'bad-request' }, 400);
  }
  if (typeof code !== 'string') return answer({ error: 'bad-request' }, 400);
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
    if (kept?.code === plain) return answer({ name });
    if (kept) continue;
    await db.prepare('INSERT INTO links (name, code, title, made) VALUES (?, ?, ?, ?) ON CONFLICT (name) DO NOTHING').bind(name, plain, circuit.title, now.toISOString().slice(0, 10)).run();
    // Two at once with different circuits: whoever was first has the name.
    const holder = await db.prepare('SELECT code FROM links WHERE name = ?').bind(name).first<{ code: string }>();
    if (holder?.code === plain) return answer({ name });
  }
  return answer({ error: 'off' }, 503);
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
