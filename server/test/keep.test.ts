import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deleteOld, handleKeep, KEEP_CAPS, KEEP_DAYS, MAX_CIRCUIT, MAX_PHOTO } from '../keep.ts';
import type { Bucket } from '../keep.ts';

function bucketOf(files = new Map<string, unknown>()): Bucket & { files: Map<string, unknown> } {
  return {
    files,
    head: async (key) => (files.has(key) ? {} : null),
    put: async (key, value) => files.set(key, value),
    list: async () => ({ objects: [...files.keys()].sort().map((key) => ({ key })) }),
    delete: async (keys) => keys.forEach((k) => files.delete(k)),
  };
}

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const now = new Date('2026-12-05T10:00:00Z');
const post = (body: BodyInit, type: string) => new Request('https://circuitplan.com/api/keep', { method: 'POST', headers: { 'content-type': type }, body });
const photo = (bucket: Bucket | undefined, body: BodyInit = JPEG, take = async () => true) => handleKeep(post(body, 'image/jpeg'), { bucket, take, now });
const circuit = (bucket: Bucket, body: unknown) => handleKeep(post(JSON.stringify(body), 'application/json'), { bucket, take: async () => true, now });

test('a photo is kept under its day and a name nobody can guess', async () => {
  const bucket = bucketOf();
  const answer = await (await photo(bucket)).json();
  assert.match(answer.name, /^2026-12-05\/[0-9a-f-]{36}$/);
  assert.deepEqual([...bucket.files.keys()], [`${answer.name}.jpg`]);
});

test('the circuits go with a photo that is there, once each', async () => {
  const bucket = bucketOf();
  const { name } = await (await photo(bucket)).json();
  assert.equal((await circuit(bucket, { name, at: 'read', circuit: { parts: [] } })).status, 200);
  assert.equal((await circuit(bucket, { name, at: 'built', circuit: { parts: [{}] } })).status, 200);
  assert.equal((await circuit(bucket, { name, at: 'built', circuit: { parts: [] } })).status, 409);
  assert.deepEqual(JSON.parse(bucket.files.get(`${name}-built.json`) as string), { parts: [{}] });
  assert.equal((await circuit(bucket, { name: '2026-12-05/00000000-0000-0000-0000-000000000000', at: 'read', circuit: { parts: [] } })).status, 409);
});

test('anything else is turned away, and nothing of it is kept', async () => {
  const bucket = bucketOf();
  assert.equal((await photo(bucket, 'not a picture')).status, 400);
  assert.equal((await photo(bucket, new Uint8Array(MAX_PHOTO + 1).fill(0xff))).status, 400);
  assert.equal((await photo(bucket, JPEG, async () => false)).status, 429);
  assert.equal((await photo(undefined)).status, 503);
  assert.equal((await handleKeep(post('x', 'text/plain'), { bucket, take: async () => true })).status, 400);
  assert.equal((await handleKeep(new Request('https://circuitplan.com/api/keep'), { bucket, take: async () => true })).status, 405);
  const { name } = await (await photo(bucket)).json();
  for (const body of [null, [], {}, { name: '../x', at: 'read', circuit: { parts: [] } }, { name, at: 'other', circuit: { parts: [] } }, { name, at: 'read', circuit: null }, { name, at: 'read', circuit: { parts: 'x' } }])
    assert.equal((await circuit(bucket, body)).status, 400, JSON.stringify(body));
  assert.equal((await circuit(bucket, { name, at: 'read', circuit: { parts: ['x'.repeat(MAX_CIRCUIT)] } })).status, 413);
  assert.equal(bucket.files.size, 1);
});

test('a circuit that says it is too big is turned away before it is read', async () => {
  const bucket = bucketOf();
  const request = new Request('https://circuitplan.com/api/keep', { method: 'POST', headers: { 'content-type': 'application/json', 'content-length': String(MAX_CIRCUIT + 1) }, body: '{}' });
  assert.equal((await handleKeep(request, { bucket, take: async () => true, now })).status, 413);
  assert.equal(request.bodyUsed, false);
});

test('it never grows past what is free', () => {
  // The last day before a night's cleaning, too.
  assert.ok(KEEP_CAPS.everyone * (MAX_PHOTO + 2 * MAX_CIRCUIT) * (KEEP_DAYS + 2) < 10e9);
});

test('after a year they are deleted', async () => {
  const bucket = bucketOf(new Map([['2025-12-04/a.jpg', 1], ['2025-12-04/a-built.json', 1], ['2025-12-05/b.jpg', 1], ['2026-12-05/c.jpg', 1]]));
  assert.equal(await deleteOld(bucket, now), 2);
  assert.deepEqual([...bucket.files.keys()], ['2025-12-05/b.jpg', '2026-12-05/c.jpg']);
});
