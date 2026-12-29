import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CAPS, capsFrom, giveBack, nameFor, networkOf, PRICE, READS_A_DAY, spend } from '../limits.ts';

const counts = () => {
  const kept = new Map<string, number>();
  return { get: (k: string) => kept.get(k), put: (k: string, n: number) => void kept.set(k, n) };
};

test('a network has its share of the day, and another network still has its own', async () => {
  const day = counts();
  const caps = { network: 2, everyone: 10 };
  assert.deepEqual([await spend(day, 'a', caps, 1), await spend(day, 'a', caps, 1), await spend(day, 'a', caps, 1)], [true, true, false]);
  assert.equal(await spend(day, 'b', caps, 1), true);
});

test('only what a network took can be given back, and then taken again', async () => {
  const day = counts();
  const caps = { network: 1, everyone: 10 };
  assert.equal(await giveBack(day, 'a', 1), false);
  assert.equal(await spend(day, 'a', caps, 1), true);
  assert.equal(await spend(day, 'a', caps, 1), false);
  assert.equal(await giveBack(day, 'b', 1), false);
  assert.equal(await giveBack(day, 'a', 1), true);
  assert.equal(await giveBack(day, 'a', 1), false);
  assert.deepEqual([day.get('all'), await spend(day, 'a', caps, 1)], [0, true]);
});

test('the limit for everyone holds however many networks ask, and a refused look costs nothing', async () => {
  const day = counts();
  const caps = { network: 5, everyone: 3 };
  for (const who of ['a', 'b', 'c']) assert.equal(await spend(day, who, caps, 1), true);
  assert.equal(await spend(day, 'd', caps, 0.25), false);
  assert.equal(day.get('n:d'), undefined);
  assert.equal(day.get('all'), 3);
});

test('a look that costs more than what is left is refused, and a cheaper one still fits', async () => {
  const day = counts();
  const caps = { network: 3, everyone: 100 };
  assert.equal(await spend(day, 'a', caps, PRICE[1]), true);
  assert.equal(await spend(day, 'a', caps, PRICE[3]), false);
  assert.equal(await spend(day, 'a', caps, PRICE[2]), true);
});

test('however the looks are mixed, a day never costs more than its limit', async () => {
  const day = counts();
  let cents = 0;
  for (let i = 0; i < 3000; i++) {
    const price = PRICE[((i % 3) + 1) as 1 | 2 | 3];
    if (await spend(day, `n${i % 50}`, CAPS, price)) cents += price;
  }
  assert.ok(cents <= CAPS.everyone && cents > CAPS.everyone - PRICE[3], `${cents} cents`);
});

test('limits come from the settings, and nonsense there changes nothing', () => {
  assert.deepEqual(capsFrom({}), CAPS);
  assert.deepEqual(capsFrom({ CENTS_PER_NETWORK: '5', CENTS_PER_DAY: ' 40 ' }), { network: 5, everyone: 40 });
  assert.deepEqual(capsFrom({ CENTS_PER_NETWORK: '-1', CENTS_PER_DAY: 'lots' }), CAPS);
  assert.equal(capsFrom({ CENTS_PER_DAY: '0' }).everyone, 0);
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

test('a network has three photos read in a day, and one given back can be read again', async () => {
  const day = counts();
  const caps = { network: READS_A_DAY, everyone: Infinity };
  assert.equal(READS_A_DAY, 3);
  const taken: boolean[] = [];
  for (let i = 0; i < 4; i++) taken.push(await spend(day, 'a', caps, 1));
  assert.deepEqual(taken, [true, true, true, false]);
  assert.equal(await spend(day, 'b', caps, 1), true);
  assert.equal(await giveBack(day, 'a', 1), true);
  assert.equal(await spend(day, 'a', caps, 1), true);
});
