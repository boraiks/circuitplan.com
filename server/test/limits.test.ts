import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CAPS, capsFrom, nameFor, networkOf, takeRead } from '../limits.ts';

const counts = () => {
  const kept = new Map<string, number>();
  return { get: (k: string) => kept.get(k), put: (k: string, n: number) => void kept.set(k, n) };
};

test('a network has its share of the day, and another network still has its own', async () => {
  const day = counts();
  const caps = { network: 2, everyone: 10 };
  assert.deepEqual([await takeRead(day, 'a', caps), await takeRead(day, 'a', caps), await takeRead(day, 'a', caps)], [true, true, false]);
  assert.equal(await takeRead(day, 'b', caps), true);
});

test('the limit for everyone holds however many networks ask, and a refused read counts for nothing', async () => {
  const day = counts();
  const caps = { network: 5, everyone: 3 };
  for (const who of ['a', 'b', 'c']) assert.equal(await takeRead(day, who, caps), true);
  assert.equal(await takeRead(day, 'd', caps), false);
  assert.equal(day.get('n:d'), undefined);
  assert.equal(day.get('all'), 3);
});

test('limits come from the settings, and nonsense there changes nothing', () => {
  assert.deepEqual(capsFrom({}), CAPS);
  assert.deepEqual(capsFrom({ READS_PER_NETWORK: '5', READS_PER_DAY: ' 40 ' }), { network: 5, everyone: 40 });
  assert.deepEqual(capsFrom({ READS_PER_NETWORK: '-1', READS_PER_DAY: 'lots' }), CAPS);
  assert.deepEqual(capsFrom({ READS_PER_DAY: '0' }).everyone, 0);
});

test('one IPv6 connection is one network, however it is written', () => {
  assert.equal(networkOf('203.0.113.7'), '203.0.113.7');
  assert.equal(networkOf('2001:db8:1:2:aaaa::1'), '2001:db8:1:2');
  assert.equal(networkOf('2001:0DB8:0001:0002:ffff:ffff:ffff:ffff'), '2001:db8:1:2');
  assert.equal(networkOf('2001:db8::1'), '2001:db8:0:0');
  assert.equal(networkOf('::1'), '0:0:0:0');
});

test('an address is kept as a name that says nothing, and changes by the day', async () => {
  const name = await nameFor('203.0.113.7', '2026-12-04', 'k');
  assert.match(name, /^[0-9a-f]{24}$/);
  assert.equal(await nameFor('203.0.113.7', '2026-12-04', 'k'), name);
  assert.notEqual(await nameFor('203.0.113.7', '2026-12-05', 'k'), name);
  assert.notEqual(await nameFor('203.0.113.8', '2026-12-04', 'k'), name);
});
