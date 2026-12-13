import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NotRead, readersFor } from '../replay.ts';
import type { Kept } from '../replay.ts';

test('kept looks are read again for nothing; a look not kept stops the reading, unless it may be bought', async () => {
  const kept: Kept = { prompt: 'p', photo: { width: 1600, height: 1200 }, looks: { 1: { a: 1 }, 2: { b: 2 } }, usage: [] };
  const readers = readersFor(kept);
  assert.deepEqual(await readers.first(), { a: 1 });
  await assert.rejects(readers.second!(), (e) => e instanceof NotRead && e.name === 'AbortError');
  // Read before there was a quick look: none is asked for.
  assert.equal(readers.orient, undefined);
  const turned = await readers.turned!(90);
  assert.deepEqual(turned.photo, { width: 1200, height: 1600 });
  await assert.rejects(turned.first(), /at the page turned 90°/);

  const bought: number[] = [];
  const buying = readersFor(kept, async (n) => {
    bought.push(n);
    return { n };
  });
  assert.deepEqual(await buying.second!(), { n: 3 });
  assert.deepEqual([bought, kept.looks[3]], [[3], { n: 3 }]);
});
