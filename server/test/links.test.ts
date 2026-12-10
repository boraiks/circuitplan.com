import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createCatalog } from '../../core/src/catalog.ts';
import { fromShareCode, toShareCode } from '../../core/src/share.ts';
import { loadCatalogEntries, loadFixture } from '../../core/test/helpers.ts';
import { handleCommunity, handleLink, handleMark, MAX_REQUEST, openLink, PAGE, REPORTS_TO_HIDE } from '../links.ts';
import { titleOf } from '../protocol.ts';
import type { MarkOptions } from '../links.ts';
import type { Database } from '../links.ts';
import type { CommunityAnswer, Counts, MarkAnswer, Posted } from '../protocol.ts';
import { d1On } from '../sqlite.ts';

const catalog = createCatalog(loadCatalogEntries(), { minReviews: 2 });

// A D1 database on SQLite, which is what D1 runs on, so the statements are tried for real.
function databaseOf(): Database & { sqlite: DatabaseSync; rows: () => Map<string, Record<string, unknown>> } {
  const sqlite = new DatabaseSync(':memory:');
  const rows = () => {
    if (!sqlite.prepare("SELECT 1 FROM sqlite_master WHERE name = 'links'").get()) return new Map();
    return new Map(sqlite.prepare('SELECT * FROM links').all().map(({ name, ...row }) => [String(name), { ...row }]));
  };
  return { ...d1On(sqlite), sqlite, rows };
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
  assert.deepEqual(db.rows().get(name!), { code, title: blinker.title, made: '2026-12-10', listed: 0, posted: '', topics: '', parts: '', built: 0, reports: 0 });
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

const posting = async (db: Database, code: string, title: string, topics: string[] = [], at = now) =>
  (await (await handleLink(post(JSON.stringify({ code, post: { title, topics } })), { db, catalog: async () => catalog, take: async () => true, now: at })).json()) as { name?: string; posted?: boolean; error?: string };
const community = async (db: Database, query = '') => (await (await handleCommunity(new URL(`https://circuitplan.com/api/community${query}`), db)).json()) as { circuits: Posted[]; more: boolean; counts?: Counts };

test('a posted circuit is on the community page at once, the newest first', async () => {
  const db = databaseOf();
  const blinker = await toShareCode(loadFixture('ne555-blinker'));
  const light = await toShareCode(loadFixture('first-light'));
  // Shared first and posted later: the same link.
  const { name } = await share(db, blinker);
  assert.deepEqual(await posting(db, blinker, '  My  555 blinker ', ['Timer', 'LED']), { name, posted: true });
  assert.equal((await posting(db, light, 'First light', [], new Date('2026-12-11T09:00:00Z'))).posted, true);
  const page = await community(db);
  assert.deepEqual(page.circuits.map((c) => c.title), ['First light', 'My 555 blinker']);
  assert.deepEqual(page.circuits[1], { name, title: 'My 555 blinker', topics: ['Timer', 'LED'], posted: now.toISOString(), code: blinker, built: 0 });
  assert.equal(page.more, false);
  // The first page counts them all, and those about each topic.
  assert.equal(page.counts?.all, 2);
  assert.deepEqual([page.counts?.topics.Timer, page.counts?.topics.LED, page.counts?.topics.Motor], [1, 1, 0]);
  assert.deepEqual((await community(db, '?topic=Motor&q=x')).counts?.all, 2);
  // By topic, and by what is in its title or its parts.
  assert.deepEqual((await community(db, '?topic=Timer')).circuits.map((c) => c.name), [name]);
  // Several topics: those about any of them.
  assert.deepEqual((await community(db, '?topic=Motor,Timer')).circuits.map((c) => c.name), [name]);
  assert.deepEqual((await community(db, '?topic=Motor,Logic')).circuits, []);
  assert.deepEqual((await community(db, '?q=ne555')).circuits.map((c) => c.name), [name]);
  assert.deepEqual((await community(db, '?q=first')).circuits.map((c) => c.title), ['First light']);
  assert.deepEqual((await community(db, '?q=%25')).circuits, []);
  // Shared again without a post, it stays.
  await share(db, blinker);
  assert.equal((await community(db)).circuits.length, 2);
});

test('whoever posts a circuit first names it, and one taken off stays off', async () => {
  const db = databaseOf();
  const blinker = await toShareCode(loadFixture('ne555-blinker'));
  const { name } = await posting(db, blinker, 'Blinker', ['Timer']);
  assert.deepEqual(await posting(db, blinker, 'Something else', []), { name, posted: true });
  assert.equal((await community(db)).circuits[0].title, 'Blinker');
  db.sqlite.prepare('UPDATE links SET listed = -1 WHERE name = ?').run(name!);
  assert.deepEqual(await posting(db, blinker, 'Blinker again', []), { name, posted: false });
  assert.deepEqual((await community(db)).circuits, []);
  // The link itself still opens.
  assert.match((await openLink(name!, db)).headers.get('location')!, /^\/#\/c\/2/);
});

test('a post needs a title of one plain line and topics from the list', async () => {
  const db = databaseOf();
  const blinker = await toShareCode(loadFixture('ne555-blinker'));
  for (const title of ['ab', 'x'.repeat(81), 'see www.example.com', 'free at https://x.y', 'mail me@example.org', 'buy pills.ru now', 5]) {
    const r = await handleLink(post(JSON.stringify({ code: blinker, post: { title, topics: [] } })), { db, catalog: async () => catalog, take: async () => true, now });
    assert.equal(r.status, 400, String(title));
  }
  assert.deepEqual(await posting(db, blinker, 'Blinker', ['Cooking']), { error: 'bad-request' });
  assert.deepEqual(await posting(db, blinker, 'Blinker', ['LED', 'Timer', 'Logic', 'Sound']), { error: 'bad-request' });
  assert.equal(db.rows().size, 0);
  assert.equal(titleOf('Two\u202e LEDs\n blinking'), 'Two LEDs blinking');
  assert.equal(titleOf('Işık sensörü devresi'), 'Işık sensörü devresi');
});

test('the community comes a page at a time', async () => {
  const db = databaseOf();
  const code = await toShareCode(loadFixture('ne555-blinker'));
  // Many posts of one circuit at once can't be made, so rows are written straight in.
  const none = await community(db);
  assert.deepEqual([none.circuits, none.more, none.counts?.all, none.counts?.topics.LED], [[], false, 0, 0]);
  for (let i = 0; i < PAGE + 3; i++) {
    db.sqlite.prepare("INSERT INTO links (name, code, title, made, listed, posted) VALUES (?, ?, ?, '2026-12-10', 1, ?)").run(`n${String(i).padStart(6, '0')}`, code, `Circuit ${i}`, `2026-12-10T10:${String(i).padStart(2, '0')}:00Z`);
  }
  const first = await community(db);
  assert.equal(first.circuits.length, PAGE);
  assert.equal(first.circuits[0].title, `Circuit ${PAGE + 2}`);
  assert.equal(first.more, true);
  const next = await community(db, `?from=${PAGE}`);
  assert.deepEqual(next.circuits.map((c) => c.title), ['Circuit 2', 'Circuit 1', 'Circuit 0']);
  assert.equal(next.more, false);
  // Counted once, on the first page.
  assert.deepEqual([first.counts?.all, next.counts], [PAGE + 3, undefined]);
  const off = (await (await handleCommunity(new URL('https://circuitplan.com/api/community'), undefined)).json()) as CommunityAnswer;
  assert.deepEqual(off, { error: 'off' });
});

const mark = async (db: Database, code: string, kind: string, more: { take?: MarkOptions['take']; giveBack?: MarkOptions['giveBack']; undo?: unknown } = {}) => {
  const { take = async () => true, giveBack = async () => true, undo } = more;
  const body = JSON.stringify({ code, mark: kind, ...(undo !== undefined ? { undo } : {}) });
  const r = await handleMark(new Request('https://circuitplan.com/api/community/mark', { method: 'POST', body }), { db, catalog: async () => catalog, take, giveBack });
  return { status: r.status, body: (await r.json()) as MarkAnswer };
};

test('a posted circuit that works when built is counted, and can be put first', async () => {
  const db = databaseOf();
  const blinker = loadFixture('ne555-blinker');
  const code = await toShareCode(blinker);
  const light = await toShareCode(loadFixture('first-light'));
  await posting(db, code, 'Blinker', ['Timer']);
  await posting(db, light, 'First light', [], new Date('2026-12-11T09:00:00Z'));
  const taken: string[] = [];
  assert.deepEqual((await mark(db, code, 'built', { take: async (name, kind) => (taken.push(`${kind} ${name}`), true) })).body, { built: 1 });
  // Found by what the circuit is, so an older link to it counts too.
  assert.deepEqual((await mark(db, `0${Buffer.from(JSON.stringify(blinker)).toString('base64url')}`, 'built')).body, { built: 2 });
  assert.match(taken[0], /^built [0-9A-Za-z]{7}$/);
  assert.deepEqual((await community(db)).circuits.map((c) => [c.title, c.built]), [['First light', 0], ['Blinker', 2]]);
  assert.deepEqual((await community(db, '?sort=built')).circuits.map((c) => c.title), ['Blinker', 'First light']);
  // A network that marked it today, or a circuit that isn't posted or was changed: nothing counted.
  assert.deepEqual(await mark(db, code, 'built', { take: async () => false }), { status: 429, body: { error: 'limit' } });
  assert.deepEqual((await mark(db, await toShareCode({ ...blinker, title: 'Changed' }), 'built')).body, { error: 'unknown' });
  assert.equal((await mark(db, '2nonsense', 'built')).status, 400);
  assert.equal((await mark(db, code, 'like')).status, 400);
  assert.equal(db.rows().get(taken[0].split(' ')[1])!.built, 2);
});

// The page sends a circuit posted by a new title with that title in it (ShareButton.tsx).
test('a circuit posted by a new title opens by that title, and its builds are counted', async () => {
  const db = databaseOf();
  const read = loadFixture('ne555-blinker');
  const { name: shared } = await share(db, await toShareCode(read));
  const { name, posted } = await posting(db, await toShareCode({ ...read, title: titleOf('  My  blinker ')! }), 'My blinker', ['Timer']);
  assert.equal(posted, true);
  assert.notEqual(name, shared);
  const [shown] = (await community(db)).circuits;
  assert.deepEqual([shown.title, (await fromShareCode(shown.code, catalog)).title], ['My blinker', 'My blinker']);
  assert.deepEqual((await mark(db, shown.code, 'built')).body, { built: 1 });
});

test('enough reports hide a post until it is looked at', async () => {
  const db = databaseOf();
  const code = await toShareCode(loadFixture('ne555-blinker'));
  const { name } = await posting(db, code, 'Blinker', []);
  for (let i = 0; i < REPORTS_TO_HIDE - 1; i++) assert.deepEqual((await mark(db, code, 'report')).body, { reported: true });
  assert.equal((await community(db)).circuits.length, 1);
  await mark(db, code, 'report');
  assert.deepEqual((await community(db)).circuits, []);
  // Hidden, it can't be marked; and posting it again doesn't show it.
  assert.deepEqual((await mark(db, code, 'built')).body, { error: 'unknown' });
  assert.equal((await posting(db, code, 'Blinker', [])).posted, false);
  // Looked at and kept: reports no longer hide it.
  db.sqlite.prepare('UPDATE links SET listed = 2 WHERE name = ?').run(name!);
  await mark(db, code, 'report');
  assert.equal((await community(db)).circuits.length, 1);
});

test('a report made by mistake can be taken back the same day', async () => {
  const db = databaseOf();
  const code = await toShareCode(loadFixture('ne555-blinker'));
  const { name } = await posting(db, code, 'Blinker', []);
  for (let i = 0; i < REPORTS_TO_HIDE; i++) await mark(db, code, 'report');
  assert.deepEqual((await community(db)).circuits, []);
  // Even while its reports hide it: taken back, it is shown again.
  const given: string[] = [];
  assert.deepEqual((await mark(db, code, 'report', { undo: true, giveBack: async (n, kind) => (given.push(`${kind} ${n}`), true) })).body, { undone: true });
  assert.deepEqual(given, [`report ${name}`]);
  assert.equal((await community(db)).circuits.length, 1);
  // Only what this network marked today, and never below none.
  assert.deepEqual(await mark(db, code, 'report', { undo: true, giveBack: async () => false }), { status: 409, body: { error: 'not-marked' } });
  db.sqlite.prepare('UPDATE links SET reports = 0 WHERE name = ?').run(name!);
  await mark(db, code, 'report', { undo: true });
  assert.equal(db.rows().get(name!)!.reports, 0);
  assert.equal((await mark(db, code, 'report', { undo: 'yes' })).status, 400);
  // A post taken off for good has nothing to take back.
  db.sqlite.prepare('UPDATE links SET listed = -1 WHERE name = ?').run(name!);
  assert.deepEqual((await mark(db, code, 'report', { undo: true })).body, { error: 'unknown' });
});
