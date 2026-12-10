import assert from 'node:assert/strict';
import { test } from 'node:test';
import { byWeek, fetchSnapshot, fetchVisitors, mergeVisitors, report, sampleBefore, sampleSnapshot } from '../numbers.ts';
import type { Snapshot } from '../numbers.ts';

test('the sample page says it is made up and draws every part', () => {
  const page = report(sampleSnapshot(), sampleBefore());
  assert.match(page, /Sample data: made-up numbers/);
  for (const title of ['Daily users', 'From opening the app to a finished build', 'Where users are', 'Where builds start', 'Files opened', 'Circuits shared each week', 'Visitors to circuitplan.com', 'Since the start', 'On GitHub', 'Where GitHub visitors came from', 'Different visitors in 14 days']) {
    assert.ok(page.includes(title), title);
  }
  assert.doesNotMatch(page, /NaN|undefined|Infinity/);
});

test('today is drawn as so far, and left out of the average', () => {
  const row = (day: string, n: number) => ({ day, event: 'networks', detail: '', country: 'KR', n });
  const first = report({ taken: '2026-12-10T10:00:00.000Z', usage: [row('2026-12-10', 3)], shares: [], posts: [] });
  assert.match(first, /10 December 2026 to today, so far/);
  assert.match(first, /Users today, so far/);
  assert.doesNotMatch(first, /Daily users<\/h2>/);
  const second = report({
    taken: '2026-12-11T10:00:00.000Z',
    usage: [row('2026-12-10', 8), row('2026-12-11', 2)],
    shares: [],
    posts: [],
    visitors: [
      { day: '2026-12-10', uniques: 20, pageViews: 9, requests: 9 },
      { day: '2026-12-11', uniques: 9, pageViews: 9, requests: 9 },
    ],
  });
  assert.match(second, /Daily users, last day<\/div><div class="tile-value">8</);
  assert.match(second, /11 December 2026, so far/);
  assert.match(second, /Visitors to circuitplan.com/);
  assert.match(second, />Today</);
});

test('a page with no counts yet still draws, and says so', () => {
  const page = report({ taken: '2026-12-10T10:00:00.000Z', usage: [], shares: [], posts: [] });
  assert.match(page, /No counts yet/);
  assert.doesNotMatch(page, /Sample data/);
});

test('weeks start on Monday and say how many of their days were counted', () => {
  const weeks = byWeek(
    [
      { day: '2026-12-10', n: 2 },
      { day: '2026-12-14', n: 3 },
      { day: '2026-12-16', n: 1 },
    ],
    '2026-12-17',
  );
  assert.deepEqual(
    weeks.map((w) => [w.label, w.value, w.days]),
    [
      ['7 Dec', 2, 4],
      ['14 Dec', 4, 4],
    ],
  );
});

test('the numbers are asked of D1 with the token, and a table not made yet is none', async (t) => {
  const asked: { url: string; auth: string; sql: string }[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    const { sql } = JSON.parse(String(init.body)) as { sql: string };
    asked.push({ url, auth: new Headers(init.headers).get('authorization') ?? '', sql });
    if (sql.includes('FROM usage')) return Response.json({ success: false, errors: [{ message: 'no such table: usage: SQLITE_ERROR' }] });
    const results = sql.includes('posted') ? [{ day: '2026-12-09', n: 2, built: 1 }] : [{ day: '2026-12-08', n: 5 }];
    return Response.json({ success: true, result: [{ results }] });
  });
  const s = await fetchSnapshot({ CLOUDFLARE_ACCOUNT_ID: 'acc', CLOUDFLARE_D1_TOKEN: 'tok' }, '{ "database_id": "db1" }', () => {});
  assert.deepEqual(s.usage, []);
  assert.deepEqual(s.shares, [{ day: '2026-12-08', n: 5 }]);
  assert.deepEqual(s.posts, [{ day: '2026-12-09', n: 2, built: 1 }]);
  assert.equal(asked.length, 3);
  for (const a of asked) {
    assert.equal(a.url, 'https://api.cloudflare.com/client/v4/accounts/acc/d1/database/db1/query');
    assert.equal(a.auth, 'Bearer tok');
  }
  await assert.rejects(fetchSnapshot({}, ''), /CLOUDFLARE_ACCOUNT_ID/);
  t.mock.method(globalThis, 'fetch', async () => Response.json({ success: false, errors: [{ message: 'Authentication error' }] }, { status: 403 }));
  await assert.rejects(fetchSnapshot({ CLOUDFLARE_ACCOUNT_ID: 'acc', CLOUDFLARE_D1_TOKEN: 'tok' }, '{ "database_id": "db1" }', () => {}), /Cloudflare said: Authentication error/);
});

test('visitors are asked for as far back as Cloudflare keeps them, a few days at a time', async (t) => {
  const asked: Record<string, string>[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, 'https://api.cloudflare.com/client/v4/graphql');
    assert.equal(new Headers(init.headers).get('authorization'), 'Bearer tok');
    const { query, variables } = JSON.parse(String(init.body)) as { query: string; variables: Record<string, string> };
    asked.push(variables);
    if (query.includes('settings')) return Response.json({ data: { viewer: { zones: [{ settings: { httpRequests1dGroups: { enabled: true, maxDuration: 3 * 86400, notOlderThan: 8 * 86400 } } }] } } });
    const group = (date: string, uniques: number) => ({ dimensions: { date }, sum: { requests: uniques * 10, pageViews: uniques * 2 }, uniq: { uniques } });
    return Response.json({ data: { viewer: { zones: [{ httpRequests1dGroups: variables.from === '2026-12-03' ? [group('2026-12-04', 40)] : [] }] } } });
  });
  const visitors = await fetchVisitors('tok', 'zone1', '2026-12-10');
  assert.deepEqual(visitors, [{ day: '2026-12-04', uniques: 40, pageViews: 80, requests: 400 }]);
  assert.deepEqual(asked.slice(1).map((v) => [v.zone, v.from, v.to]), [
    ['zone1', '2026-12-03', '2026-12-05'],
    ['zone1', '2026-12-06', '2026-12-08'],
    ['zone1', '2026-12-09', '2026-12-10'],
  ]);
  t.mock.method(globalThis, 'fetch', async () => Response.json({ data: null, errors: [{ message: 'not authorized for that zone' }] }));
  await assert.rejects(fetchVisitors('tok', 'zone1', '2026-12-10'), /Cloudflare said: not authorized/);
});

test('visitors from every copy are put together, a later copy winning a day', () => {
  const copy = (taken: string, visitors: [string, number][]): Snapshot => ({ taken, usage: [], shares: [], posts: [], visitors: visitors.map(([day, uniques]) => ({ day, uniques, pageViews: 0, requests: 0 })) });
  const merged = mergeVisitors([copy('2026-12-20T10:00:00Z', [['2026-12-18', 7], ['2026-12-19', 5]]), copy('2026-12-10T10:00:00Z', [['2026-12-01', 1], ['2026-12-18', 3]])]);
  assert.deepEqual(merged.map((v) => [v.day, v.uniques]), [['2026-12-01', 1], ['2026-12-18', 7], ['2026-12-19', 5]]);
});
