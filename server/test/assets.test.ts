import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ASK_AGAIN, KEEP, keptIfFound } from '../assets.ts';

test('an app file is kept for a year only if it was there', async () => {
  const found = keptIfFound(new Response('x', { status: 200, headers: { 'content-type': 'text/javascript', 'cache-control': 'public, max-age=0, must-revalidate' } }));
  assert.equal(found.headers.get('cache-control'), KEEP);
  assert.equal(found.headers.get('content-type'), 'text/javascript');
  assert.equal(await found.text(), 'x');
  assert.equal(keptIfFound(new Response(null, { status: 304 })).headers.get('cache-control'), KEEP);
  for (const status of [404, 500, 503]) assert.equal(keptIfFound(new Response('', { status, headers: { 'cache-control': KEEP } })).headers.get('cache-control'), ASK_AGAIN, String(status));
});
