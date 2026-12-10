import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { d1On } from '../sqlite.ts';
import { count, countryOf, DETAILS, eventsOf, handleUsage, PAGE_EVENTS } from '../usage.ts';
import type { UsageOptions } from '../usage.ts';

const DAY = '2026-12-10';

function databaseOf() {
  const sqlite = new DatabaseSync(':memory:');
  const rows = () =>
    sqlite.prepare("SELECT 1 FROM sqlite_master WHERE name = 'usage'").get()
      ? (sqlite.prepare('SELECT day, event, detail, country, n FROM usage ORDER BY event, detail, country').all() as { day: string; event: string; detail: string; country: string; n: number }[]).map((r) => ({ ...r }))
      : [];
  return { db: d1On(sqlite), rows };
}

const say = (body: string, init: RequestInit = {}) => new Request('https://circuitplan.com/api/usage', { method: 'POST', body, ...init });

test('what the page did is counted by day, event and country, and a network once a day', async () => {
  const { db, rows } = databaseOf();
  const seen: ('first' | 'again')[] = ['first', 'again', 'again'];
  const options = (country: string): UsageOptions => ({ db, day: DAY, country, take: async () => seen.shift() ?? 'again' });
  for (const [event, country] of [['visit', 'KR'], ['build', 'KR'], ['visit', 'US']]) {
    const answer = await handleUsage(say(JSON.stringify({ event })), options(country));
    assert.equal(answer.status, 204);
    assert.equal(await answer.text(), '');
  }
  assert.deepEqual(rows(), [
    { day: DAY, event: 'build', detail: '', country: 'KR', n: 1 },
    { day: DAY, event: 'networks', detail: '', country: 'KR', n: 1 },
    { day: DAY, event: 'visit', detail: '', country: 'KR', n: 1 },
    { day: DAY, event: 'visit', detail: '', country: 'US', n: 1 },
  ]);
});

test('nothing but a known event from the page is counted, and none past the limit', async () => {
  const { db, rows } = databaseOf();
  let asked = 0;
  const options: UsageOptions = { db, day: DAY, country: 'TR', take: async () => (asked++, 'first') };
  const statuses = [];
  for (const body of ['', 'not json', '{"event":"read"}', '{"event":"networks"}', '{"event":"VISIT"}', JSON.stringify({ event: 'visit', pad: 'x'.repeat(200) })]) statuses.push((await handleUsage(say(body), options)).status);
  assert.deepEqual(statuses, [400, 400, 400, 400, 400, 413]);
  assert.equal((await handleUsage(new Request('https://circuitplan.com/api/usage'), options)).status, 405);
  assert.equal(asked, 0, 'a network is only asked about for something counted');
  assert.equal((await handleUsage(say('{"event":"built"}'), { ...options, take: async () => 'no' })).status, 204);
  assert.deepEqual(rows(), []);
  // Without the database the page is answered all the same.
  assert.equal((await handleUsage(say('{"event":"visit"}'), { ...options, db: undefined })).status, 204);
});

test('a build says where it started and a file what kind it was, and nothing else has a detail', async () => {
  const { db, rows } = databaseOf();
  const options: UsageOptions = { db, day: DAY, country: 'JP', take: async () => 'again' };
  const statuses = [];
  for (const body of [{ event: 'build', detail: 'photo' }, { event: 'build', detail: 'photo' }, { event: 'file', detail: 'kicad' }, { event: 'build', detail: 'kicad' }, { event: 'visit', detail: 'photo' }, { event: 'file', detail: 3 }]) {
    statuses.push((await handleUsage(say(JSON.stringify(body)), options)).status);
  }
  assert.deepEqual(statuses, [204, 204, 204, 400, 400, 400]);
  assert.deepEqual(rows(), [
    { day: DAY, event: 'build', detail: 'photo', country: 'JP', n: 2 },
    { day: DAY, event: 'file', detail: 'kicad', country: 'JP', n: 1 },
  ]);
  for (const [event, details] of Object.entries(DETAILS)) for (const detail of details ?? []) assert.equal((await handleUsage(say(JSON.stringify({ event, detail })), options)).status, 204);
});

test('every event the page can send is one the server takes', async () => {
  const { db, rows } = databaseOf();
  for (const event of PAGE_EVENTS) await handleUsage(say(JSON.stringify({ event })), { db, day: DAY, country: 'DE', take: async () => 'again' });
  assert.deepEqual(rows().map((r) => r.event).sort(), [...PAGE_EVENTS].sort());
});

test('counts add up, and the server counts what its answers say was done', async () => {
  const { db, rows } = databaseOf();
  await count(db, DAY, 'read', 'KR');
  await count(db, DAY, 'read', 'KR');
  await count(db, '2026-12-11', 'read', 'KR');
  await count(undefined, DAY, 'read', 'KR');
  assert.deepEqual(rows(), [
    { day: DAY, event: 'read', detail: '', country: 'KR', n: 2 },
    { day: '2026-12-11', event: 'read', detail: '', country: 'KR', n: 1 },
  ]);
  assert.deepEqual(eventsOf({ name: 'k7Qm2xP' }), ['share']);
  assert.deepEqual(eventsOf({ name: 'k7Qm2xP', posted: true }), ['share', 'post']);
  assert.deepEqual(eventsOf({ name: 'k7Qm2xP', posted: false }), ['share']);
  assert.deepEqual(eventsOf({ built: 3 }), ['works']);
  assert.deepEqual(eventsOf({ reported: true }), ['report']);
  assert.deepEqual(eventsOf({ undone: true }), []);
  assert.deepEqual(eventsOf({ error: 'limit' }), []);
  assert.deepEqual(eventsOf(null), []);
});

test('the country is the two letters Cloudflare gives, or XX', () => {
  const from = (cf?: unknown) => Object.assign(new Request('https://circuitplan.com/'), cf === undefined ? {} : { cf });
  assert.equal(countryOf(from({ country: 'KR' })), 'KR');
  assert.equal(countryOf(from({ country: 'T1' })), 'XX');
  assert.equal(countryOf(from({ country: 'kr' })), 'XX');
  assert.equal(countryOf(from()), 'XX');
});
