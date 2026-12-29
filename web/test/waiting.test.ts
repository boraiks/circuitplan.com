// What the app itself offers, from the very lists its Parts page and Draw search use: Vite reads
// the catalog for them, so they are loaded through it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { find, libraryFindable } from '../src/parts/find.ts';
import type { LibraryItem } from '../src/parts/library.ts';

test('a part that waits for its second reading is in no list of the app, only on the review page', async () => {
  const vite = await createServer({ root: fileURLToPath(new URL('../', import.meta.url)), configFile: false, logLevel: 'silent', appType: 'custom', server: { middlewareMode: true, hmr: false, ws: false, watch: null }, optimizeDeps: { noDiscovery: true } });
  try {
    const { library, groups } = await vite.ssrLoadModule('/src/parts/list.ts') as { library: LibraryItem[]; groups: { items: LibraryItem[] }[] };
    const { catalog, awaitingPerson } = await vite.ssrLoadModule('/src/data.ts');
    const waiting = ['SOIL-MOISTURE'];
    assert.deepEqual(catalog.awaitingReview(), waiting);
    for (const items of [library, groups.flatMap((g) => g.items), ...['soil', 'moisture', 'plant', 'fork', 'module'].map((q) => find(library, q, libraryFindable))]) assert.ok(!items.some((i) => waiting.includes(i.id)));
    // The others are in the list of the Parts page and found by the search of Draw.
    for (const [id, words] of Object.entries({ 'KY-026': 'flame', 'KY-037': 'clap', DHT11: 'humidity', 'LCD1602-I2C': 'lcd', 'OLED-SSD1306': 'oled', TM1637: 'four digits', DS3231: 'rtc', 'MPU-6050': 'gyro', 'LINE-SENSOR': 'line', TTP223: 'touch', SG90: 'servo', 'TT-MOTOR': 'motor', L298N: 'motor driver', L9110S: 'L9110S', 'ULN2003-BOARD': 'stepper', '28BYJ-48': '28BYJ-48', 'HC-05': 'bluetooth', 'HC-06': 'HC-06', 'SPEED-SENSOR': 'speed', PCA9685: 'servo driver', 'MQ-2': 'gas', 'SOIL-CAPACITIVE': 'soil', DS18B20: 'DS18B20', DS1307: 'DS1307' })) {
      for (const items of [library, groups.flatMap((g) => g.items)]) assert.ok(items.some((i) => i.id === id), id);
      assert.equal(find(library, words, libraryFindable)[0]?.id, id, words);
    }
    for (const id of waiting) assert.ok(awaitingPerson.some((e: { id: string }) => e.id === id), id);
  } finally {
    await vite.close();
  }
});
