import assert from 'node:assert/strict';
import { test } from 'node:test';
import { byWeek, fetchSnapshot, report, sampleBefore, sampleSnapshot } from '../numbers.ts';

test('the sample page says it is made up and draws every part', () => {
  const page = report(sampleSnapshot(), sampleBefore());
  assert.match(page, /Sample data: made-up numbers/);
  for (const title of ['Daily users', 'From opening the app to a finished build', 'Where users are', 'Where builds start', 'Files opened', 'Circuits shared each week', 'Before the counts began']) {
    assert.ok(page.includes(title), title);
  }
  assert.doesNotMatch(page, /NaN|undefined|Infinity/);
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
  const s = await fetchSnapshot({ CLOUDFLARE_ACCOUNT_ID: 'acc', CLOUDFLARE_D1_TOKEN: 'tok' }, '{ "database_id": "db1" }');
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
  await assert.rejects(fetchSnapshot({ CLOUDFLARE_ACCOUNT_ID: 'acc', CLOUDFLARE_D1_TOKEN: 'tok' }, '{ "database_id": "db1" }'), /Cloudflare said: Authentication error/);
});
