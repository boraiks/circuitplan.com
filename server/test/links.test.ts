import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createCatalog } from '../../core/src/catalog.ts';
import { fromShareCode, toShareCode } from '../../core/src/share.ts';
import { loadCatalogEntries, loadFixture } from '../../core/test/helpers.ts';
import { handleLink, MAX_REQUEST, openLink } from '../links.ts';
import type { Database, Statement } from '../links.ts';

const catalog = createCatalog(loadCatalogEntries(), { minReviews: 2 });

// A D1 database on SQLite, which is what D1 runs on, so the statements are tried for real.
function databaseOf(): Database & { sqlite: DatabaseSync; rows: () => Map<string, Record<string, unknown>> } {
  const sqlite = new DatabaseSync(':memory:');
  const statement = (sql: string, values: (string | number)[] = []): Statement => ({
    bind: (...more) => statement(sql, [...values, ...more]),
    first: async <T>() => (sqlite.prepare(sql).get(...values) ?? null) as T | null,
    run: async () => sqlite.prepare(sql).run(...values),
  });
  const rows = () => {
    if (!sqlite.prepare("SELECT 1 FROM sqlite_master WHERE name = 'links'").get()) return new Map();
    return new Map(sqlite.prepare('SELECT * FROM links').all().map(({ name, ...row }) => [String(name), { ...row }]));
  };
  return { sqlite, rows, prepare: (sql) => statement(sql) };
}

const now = new Date('2026-12-10T10:00:00Z');
const post = (body: string) => new Request('https://circuitplan.com/api/links', { method: 'POST', headers: { 'content-type': 'application/json' }, body });
const link = (db: Database | undefined, body: string, take = async () => true) => handleLink(post(body), { db, catalog: async () => catalog, take, now });
const share = async (db: Database, code: string) => (await (await link(db, JSON.stringify({ code }))).json()) as { name?: string; error?: string };

test('a circuit gets a short name, the same each time it is shared, and is kept once', async () => {
  const db = databaseOf();
  const blinker = loadFixture('ne555-blinker');
  const code = await toShareCode(blinker);
  const { name } = await share(db, code);
  assert.match(name!, /^[0-9A-Za-z]{7}$/);
  // Shared again, and from a link written by an older page: the same name.
  assert.equal((await share(db, code)).name, name);
  assert.equal((await share(db, `0${Buffer.from(JSON.stringify(blinker)).toString('base64url')}`)).name, name);
  assert.equal(db.rows().size, 1);
  assert.deepEqual(db.rows().get(name!), { code, title: blinker.title, made: '2026-12-10', listed: 0, tags: '' });
  // Another circuit, another name.
  const other = await share(db, await toShareCode(loadFixture('first-light')));
  assert.notEqual(other.name, name);
  assert.equal(db.rows().size, 2);
});

test('the short link goes on to the long one, which opens the same circuit', async () => {
  const db = databaseOf();
  const blinker = loadFixture('ne555-blinker');
  const { name } = await share(db, await toShareCode(blinker));
  const opened = await openLink(name!, db);
  assert.equal(opened.status, 302);
  const location = opened.headers.get('location')!;
  assert.match(location, /^\/#\/c\/2[0-9A-Za-z]+$/);
  assert.equal((await fromShareCode(location.slice('/#/c/'.length), catalog)).title, blinker.title);
  // A name nobody was given, or one that can't be a name, goes to an empty link: the page says it is broken.
  for (const unknown of ['zzzzzzz', 'a/b', '', 'x'.repeat(40)]) assert.equal((await openLink(unknown, db)).headers.get('location'), '/#/c/');
  assert.equal((await openLink(name!, undefined)).headers.get('location'), '/#/c/');
});

test('a name another circuit has is passed over for a longer one', async () => {
  const db = databaseOf();
  const code = await toShareCode(loadFixture('ne555-blinker'));
  const { name } = await share(db, code);
  db.sqlite.prepare("UPDATE links SET code = '2other' WHERE name = ?").run(name!);
  const longer = (await share(db, code)).name!;
  assert.equal(longer.length, 8);
  assert.ok(longer.startsWith(name!));
  assert.equal(db.rows().get(name!)!.code, '2other');
  assert.equal(db.rows().get(longer)!.code, code);
});

test('anything that is not a circuit that opens is turned away, and nothing of it is kept', async () => {
  const db = databaseOf();
  const code = await toShareCode(loadFixture('ne555-blinker'));
  assert.equal((await link(db, JSON.stringify({ code: '2nonsense' }))).status, 400);
  assert.equal((await link(db, 'not json')).status, 400);
  assert.equal((await link(db, JSON.stringify({ code: 5 }))).status, 400);
  assert.equal((await link(db, JSON.stringify({ code: code + 'x'.repeat(MAX_REQUEST) }))).status, 413);
  assert.equal((await handleLink(new Request('https://circuitplan.com/api/links'), { db, catalog: async () => catalog, take: async () => true })).status, 405);
  // Today's links are used up.
  const limited = await link(db, JSON.stringify({ code }), async () => false);
  assert.equal(limited.status, 429);
  assert.deepEqual(await limited.json(), { error: 'limit' });
  assert.equal(db.rows().size, 0);
  // No database: the page keeps the long link.
  assert.equal((await link(undefined, JSON.stringify({ code }))).status, 503);
});

test('a broken link is not counted against the day', async () => {
  let taken = 0;
  await link(databaseOf(), JSON.stringify({ code: '2nonsense' }), async () => (taken++, true));
  assert.equal(taken, 0);
});
