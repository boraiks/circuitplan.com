import { strict as assert } from 'node:assert';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createCatalog } from '../src/catalog.ts';
import { electricalChecks } from '../src/checks.ts';
import { GENERIC_PINS, OFF_BOARD } from '../src/circuit.ts';
import type { PartKind } from '../src/circuit.ts';
import { MOUNTS } from '../src/mounting.ts';
import { placeCircuit } from '../src/place.ts';
import { validateCircuit } from '../src/validate.ts';
import { verifyPlacement } from '../src/verify.ts';
import { loadCatalogEntries, loadFixture } from './helpers.ts';

const catalog = createCatalog(loadCatalogEntries(), { minReviews: 2 });
const json = (path: string) => JSON.parse(readFileSync(new URL(`../../catalog/${path}`, import.meta.url), 'utf8'));
interface Basic {
  id: string;
  kind: PartKind;
  span: number;
  legs: { pin: string; tell: string }[];
  source?: { url: string; page: number; reference: string };
}
const basics: Basic[] = json('basics.json');

test('the parts page shows every basic part that goes on the board, with the same legs', () => {
  const onBoard = Object.keys(GENERIC_PINS).filter((k) => !OFF_BOARD.has(k as PartKind));
  assert.deepEqual(basics.map((b) => b.kind).sort(), onBoard.sort());
  for (const b of basics) {
    assert.deepEqual(b.legs.map((l) => l.pin), GENERIC_PINS[b.kind], b.id);
    assert.ok(MOUNTS[b.kind]!.spans.includes(b.span), b.id);
  }
});

test('a basic part with a direction says where its legs are told apart', () => {
  for (const b of basics) {
    const directed = b.legs[0].tell !== b.legs[1].tell;
    if (directed) assert.ok(b.source, b.id);
    if (b.source) {
      assert.match(b.source.url, /^https:\/\//);
      assert.ok(Number.isInteger(b.source.page) && b.source.reference);
    }
  }
});

test('planned parts are not parts the app already has', () => {
  const have = new Set([...basics.map((b) => b.id), ...catalog.entries().map((e) => e.id)]);
  for (const p of json('planned.json')) assert.ok(!have.has(p.id) && p.name && p.why && p.needs, p.id);
});

for (const name of ['first-light', 'two-led-flasher', 'arduino-blink']) {
  test(`example ${name} is clean from check to board`, () => {
    const circuit = loadFixture(name);
    assert.deepEqual(validateCircuit(circuit, catalog), []);
    assert.deepEqual(electricalChecks(circuit, catalog), []);
    assert.deepEqual(verifyPlacement(circuit, catalog, placeCircuit(circuit, catalog)), []);
  });
}

const repoFile = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
// Text as a reader sees it: no tags, one space between words.
const plain = (html: string) => html.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

test('the README, the About page and llms.txt say how many parts there are, the modules not among them', () => {
  // Every part's pins are from its maker's datasheet; a module has none.
  const parts = json('basics.json').length + (loadCatalogEntries() as { module?: object }[]).filter((e) => !e.module).length;
  for (const file of ['README.md', 'web/public/about.html', 'web/public/llms.txt']) {
    for (const said of repoFile(file).match(/\b\d+ parts\b/g) ?? ['none']) assert.equal(said, `${parts} parts`, file);
  }
  // The README in other languages (docs/translations) says it in its own words.
  for (const file of readdirSync(new URL('../../docs/translations/', import.meta.url)).filter((f) => /^README\.[\w-]+\.md$/.test(f))) {
    assert.ok(repoFile(`docs/translations/${file}`).includes(String(parts)), `${file} has no ${parts}`);
  }
});

test('the start page as plain HTML says what the app says', () => {
  const page = plain(repoFile('web/index.html'));
  const app = ['web/src/start/StartScreen.tsx', 'web/src/start/HowItWorks.tsx', 'web/src/Footer.tsx'].map(repoFile).join('\n');
  const said = [
    ...[...app.matchAll(/\bd: '([^']+)'/g)].map((m) => m[1]),
    ...[...app.matchAll(/<p>([^<{]+)<\/p>/g)].map((m) => m[1]),
    plain(/Your lab schematic becomes[^\n]+/.exec(app)![0]),
    'Paper in.',
    'Breadboard out.',
  ];
  assert.ok(said.length >= 7, said.join(' | '));
  for (const s of said) assert.ok(page.includes(plain(s)), `index.html doesn't say: ${s}`);
  const title = /START_TITLE = '([^']+)'/.exec(repoFile('web/src/App.tsx'))![1];
  assert.ok(repoFile('web/index.html').includes(`<title>${title}</title>`), `index.html's title isn't: ${title}`);
});

test("the About page's questions for search engines are the ones it shows", () => {
  const html = repoFile('web/public/about.html');
  const faq = JSON.parse(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html)![1]);
  const page = plain(html.replace(/<script[\s\S]*?<\/script>/g, ''));
  assert.ok(faq.mainEntity.length >= 5);
  for (const q of faq.mainEntity) {
    assert.ok(page.includes(q.name), q.name);
    assert.ok(page.includes(q.acceptedAnswer.text), q.acceptedAnswer.text);
  }
});
