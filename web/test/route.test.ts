import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hashOf, routeOf } from '../src/route.ts';

test('every screen has the address it had, and the checker page one of its own', () => {
  for (const [hash, screen] of [
    ['', 'start'],
    ['#/', 'start'],
    ['#/check', 'check'],
    ['#/build', 'build'],
    ['#/draw', 'draw'],
    ['#/photo/chat', 'paste'],
    ['#/checker', 'checker'],
    ['#/nothing', 'start'],
  ] as const) {
    assert.equal(routeOf(hash).screen, screen, hash);
  }
  assert.equal(hashOf({ screen: 'checker' }), '#/checker');
  assert.equal(hashOf({ screen: 'check' }), '#/check');
  assert.equal(hashOf({ screen: 'start' }), '');
});

test('a shared link opens to build as before, or to the check when it ends in /check', () => {
  assert.deepEqual(routeOf('#/c/abc'), { screen: 'shared', code: 'abc' });
  assert.deepEqual(routeOf('#/c/abc/flat'), { screen: 'shared', code: 'abc', flat: true });
  assert.deepEqual(routeOf('#/c/abc/check'), { screen: 'shared', code: 'abc', check: true });
  assert.deepEqual(routeOf('#/c/abc/flat/check'), { screen: 'shared', code: 'abc', flat: true, check: true });
  assert.equal(hashOf({ screen: 'shared', code: 'abc' }), '#/c/abc');
  assert.equal(hashOf({ screen: 'shared', code: 'abc', check: true }), '#/c/abc/check');
  for (const r of [routeOf('#/c/x1/check'), routeOf('#/c/x1/flat'), routeOf('#/c/x1')]) assert.deepEqual(routeOf(hashOf(r)), r);
});
