// What the Connect screen opens with: none of the 3D, and of the catalog its own small piece alone, which says the
// same of a board and a module as the whole one does. How many bytes that comes to is held by web/budget.ts.

import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { relative } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createCatalog } from '../../core/src/catalog.ts';
import type { CatalogEntry } from '../../core/src/catalog.ts';
import { connect } from '../../core/src/connect.ts';
import type { ConnectAsk } from '../../core/src/connect.ts';
import { readCatalogFiles } from '../../server/catalog-files.ts';
import { connectEntries, otherNames } from '../connect-parts.ts';
import { STILLS, stillsWanted } from '../stills.ts';

const root = fileURLToPath(new URL('../../', import.meta.url));
const { parts: files, basics } = readCatalogFiles();
const whole = createCatalog(files, { minReviews: 2 });
const small = createCatalog(connectEntries(files), { minReviews: 2, checked: true });

test('the Connect screen waits for no 3D and not for the whole catalog', () => {
  const seen = new Set<string>();
  const follow = (url: URL) => {
    const name = relative(root, fileURLToPath(url)).replaceAll('\\', '/');
    if (seen.has(name)) return;
    seen.add(name);
    if (!/\.tsx?$/.test(name)) return;
    for (const [, from] of readFileSync(url, 'utf8').matchAll(/^(?:import|export) (?!type )(?:[^;]*? from )?'([^']+)';/gm)) {
      if (from.startsWith('.')) follow(new URL(from, url));
      else seen.add(from);
    }
  };
  follow(new URL('../src/connect/ConnectScreen.tsx', import.meta.url));
  for (const f of ['web/src/connect/Shelf.tsx', 'core/src/connect.ts', 'virtual:connect-parts', 'virtual:stills']) assert.ok(seen.has(f), f);
  const heavy = [...seen].filter((f) => /^three|^catalog\/|^web\/src\/(data|samples)\.ts$|^web\/src\/parts\/list\.ts$|^web\/src\/scene\/(?!module-colours|wire-colours)|BuildScreen|CheckScreen/.test(f));
  assert.deepEqual(heavy, []);
});

// Without what is left out of the small piece.
const plain = ({ source: _, ...e }: CatalogEntry): unknown => ({
  ...e,
  reviews: e.reviews.map(({ by }) => by),
  pins: e.pins.map(({ canFrom: _, ...p }) => p),
  ...(e.module ? { module: { ...e.module, sets: e.module.sets.map(({ seen: _, ...s }) => s) } } : {}),
  ...(e.connect ? { connect: { ...e.connect, documents: 0 } } : {}),
});

test('its piece of the catalog has every board and module as the whole one has it', () => {
  const mine = whole.entries().filter((e) => e.module || e.connect);
  assert.deepEqual(small.entries().map((e) => e.id), mine.map((e) => e.id));
  for (const e of mine) assert.deepEqual(plain(small.entry(e.id)!), plain(e), e.id);
  for (const e of mine) for (const s of e.module?.sets ?? []) if (s.id) assert.deepEqual(plain(small.entry(e.id, s.id)!), plain(whole.entry(e.id, s.id)!), `${e.id} ${s.id}`);
});

test('the wires are the same from either', () => {
  const boards = small.entries().filter((e) => e.connect).map((e) => e.id);
  const modules = small.entries().filter((e) => e.module).map((e) => e.id);
  const asks = [...modules.map((m) => [m]), ['HC-SR04', 'SG90', 'OLED-SSD1306'], ['L298N', 'TT-MOTOR', 'TT-MOTOR', 'HC-05'], ['HC-SR04', 'DHT11', 'LCD1602-I2C', 'RC522', 'KY-040']];
  for (const [i, parts] of asks.entries()) {
    const ask = { board: boards[i % boards.length], parts: parts.map((part) => ({ part })), answers: {}, pins: {} } as ConnectAsk;
    assert.deepEqual(connect(ask, small), connect(ask, whole), `${ask.board} ${parts.join()}`);
  }
});

test('it still knows what every other part is called', () => {
  const names = otherNames(files, basics);
  assert.ok(names.includes('NE555P') || names.includes('NE555'));
  assert.ok(!names.includes('HC-SR04'));
  assert.ok(names.length > 400);
});

test('its pictures are drawn ahead, from the models as they are now', async () => {
  const { stills } = await stillsWanted();
  const old = stills.filter((s) => !existsSync(STILLS + s.file)).map((s) => `${s.id} (${s.kind})`);
  assert.deepEqual(old, [], 'A model changed: npm run stills -w web. Until then each browser draws these itself, seconds later.');
  assert.deepEqual(readdirSync(STILLS).sort(), stills.map((s) => s.file).sort());
});
