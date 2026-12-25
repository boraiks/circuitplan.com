import { strict as assert } from 'node:assert';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createCatalog } from '../../core/src/catalog.ts';
import type { Circuit } from '../../core/src/circuit.ts';
import { fromShareCode } from '../../core/src/share.ts';
import { loadCatalogEntries, loadFixture } from '../../core/test/helpers.ts';
import { rulesChecked } from '../../core/src/findings.ts';
import { collect } from '../build-pages.ts';
import { EXAMPLES, MISTAKES } from '../src/examples.ts';
import { routeOf } from '../src/route.ts';
import { MAIL } from '../src/repo.ts';
import { CHECKER_DESCRIPTION, CHECKER_TITLE, esc, kitWords, LETTERED, otherNames, SITE, slugOf, sponsorRow } from '../src/static-pages.ts';
import { inOrder, SPONSOR_PAGE, SPONSORS } from '../src/sponsors.ts';
import type { LibraryItem } from '../src/parts/library.ts';

const { pages, sitemap, examples } = await collect();
const page = (path: string) => pages.find((p) => p.path === path)?.html ?? assert.fail(`no page ${path}`);
const repoFile = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const plain = (html: string) => html.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ');
// What a reader sees of a text the pages escape.
const seen = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
// Addresses on the site that are not pages made here: the app and the files in web/public.
const SERVED = new Set(['', ...readdirSync(new URL('../public/', import.meta.url)).map((f) => f.replace(/\.html$/, ''))]);
const linksIn = (html: string) => [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1].replace(/&amp;/g, '&'));

test('every part and every example has a page of its own, at an address no other page has', () => {
  const usable = createCatalog(loadCatalogEntries(), { minReviews: 2 });
  const catalogParts = usable.entries().length;
  const basics = JSON.parse(repoFile('catalog/basics.json')).length;
  const paths = pages.map((p) => p.path);
  assert.equal(new Set(paths).size, paths.length);
  assert.equal(paths.filter((p) => p.startsWith('parts/')).length, catalogParts + basics);
  assert.deepEqual(
    paths.filter((p) => p.startsWith('examples/')),
    EXAMPLES.map((e) => `examples/${slugOf(e.name)}`),
  );
  for (const p of paths) assert.match(p, /^((parts|examples)(\/[a-z0-9]+(-[a-z0-9]+)*)?|schematic-checker)$/, p);
  assert.ok(paths.includes('schematic-checker'));
  // A part that waits for its second reading has none, and is named on no page.
  assert.deepEqual(usable.awaitingReview(), ['MQ-2', 'SOIL-MOISTURE']);
  for (const id of ['ky-026', 'dht11', 'ds3231', 'lcd1602-i2c', 'line-sensor', 'mpu-6050', 'oled-ssd1306', 'tm1637', 'ttp223']) assert.ok(paths.includes(`parts/${id}`), id);
  for (const id of ['mq-2', 'soil-moisture']) assert.ok(!paths.includes(`parts/${id}`) && !sitemap.includes(id), id);
  for (const p of pages) assert.doesNotMatch(p.html, /\bMQ-2\b|soil moisture/i, p.path);
});

test('the schematic checker page links each circuit with a mistake, as a circuit someone shared', async () => {
  const catalog = createCatalog(loadCatalogEntries(), { minReviews: 2 });
  const html = page('schematic-checker');
  const tried = /<h2>Try an example<\/h2>\s*<ul>([\s\S]*?)<\/ul>/.exec(html)![1];
  const links = [...tried.matchAll(/<a href="([^"]+)">([^<]+)<\/a>/g)];
  assert.deepEqual(links.map((m) => m[2]), MISTAKES.map((m) => esc(m.name)));
  for (const [i, m] of MISTAKES.entries()) {
    const route = routeOf(links[i][1].slice(1));
    assert.equal(route.screen, 'shared', m.name);
    assert.doesNotMatch(links[i][1], /\/check$/, m.name);
    const fixture = JSON.parse(repoFile(`fixtures/mistakes/${m.file}.json`)) as Circuit;
    const opened = await fromShareCode(route.code ?? '', catalog);
    assert.equal(opened.title, fixture.title, m.name);
    assert.deepEqual(opened.parts.map((x) => x.ref), fixture.parts.map((x) => x.ref), m.name);
  }
});

test('a chip page lists every pin with its number and name, and the datasheet page they come from', () => {
  const html = page('parts/sn74ls76an');
  for (const [number, name] of [
    [1, "1CP'"],
    [4, '1J'],
    [5, 'VCC'],
    [15, '1Q'],
  ] as const) {
    assert.ok(html.includes(`<tr><td>${number}</td><td><strong>${seen(name)}</strong>`), `${number} ${name}`);
  }
  assert.ok(html.includes('#page='), 'no link to the datasheet page');
  assert.ok(plain(html).includes("A ' means the datasheet draws a line over the name."));
  assert.ok(plain(html).includes('Also known as'));
  assert.ok(html.includes(`href="/#/parts/SN74LS76AN"`));
});

test('the other names of a logic chip are its bare numbers, not its own', () => {
  const item = { name: 'SN74LS76AN', chip: { partNumber: 'SN74LS76AN', printedAs: ['74LS76'] } } as unknown as LibraryItem;
  assert.deepEqual(otherNames(item), ['74LS76', '7476']);
});

test('a basic part says how its legs are told apart, and a part with no direction says so', () => {
  assert.ok(plain(page('parts/resistor')).includes('No direction. Both legs are the same.'));
  const led = plain(page('parts/led'));
  assert.ok(!led.includes('No direction') && led.includes('Built step by step') && led.includes('First light'));
});

test('an example page has every build step, the parts list, and a link that opens the same circuit', async () => {
  const catalog = createCatalog(loadCatalogEntries(), { minReviews: 2 });
  for (const e of EXAMPLES) {
    const shown = examples.find((x) => x.name === e.name)!;
    const html = page(`examples/${slugOf(e.name)}`);
    assert.equal(html.match(/<h3>/g)?.length, shown.steps.length, e.name);
    for (const s of shown.steps) assert.ok(html.includes(esc(s.title)), s.title);
    for (const k of shown.steps[0].kit!) assert.ok(html.includes(`<li>${esc(kitWords(k))}</li>`), kitWords(k));
    const code = /#\/c\/([^"]+)"/.exec(html)![1];
    const { doubts: _, ...drawn } = loadFixture(e.file) as Circuit;
    assert.deepEqual(await fromShareCode(code, catalog), await fromShareCode(shown.share, catalog));
    assert.equal((await fromShareCode(code, catalog)).parts.length, drawn.parts.length);
    // The holes are named for a board with row a at the top, and the page says so.
    assert.ok(html.includes(`<p>${esc(LETTERED)}</p>`), e.name);
    const howTo = JSON.parse(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html)![1]);
    assert.equal(howTo['@type'], 'HowTo');
    assert.equal(howTo.step.length, shown.steps.length);
  }
});

test('the checklist line that asks to compare pins links to the datasheet', () => {
  const { compare } = examples.find((x) => x.name === 'Arduino blink')!.steps.find((s) => s.compare)!;
  const html = page('examples/arduino-blink');
  assert.ok(html.includes(`<li>${esc(compare!.line)} <a href="${esc(compare!.sheets[0].url)}">U1 board datasheet</a></li>`));
});

test('a parts list line reads as words', () => {
  assert.equal(kitWords({ kind: 'resistor', label: '1 kΩ', count: 2 }), '2 × 1 kΩ resistor');
  assert.equal(kitWords({ kind: 'capacitor-polarized', label: '10 µF', count: 1 }), '10 µF electrolytic capacitor');
  assert.equal(kitWords({ kind: 'wire', label: 'Jumper wire', count: 3, colour: 'other' }), '3 × Jumper wire, any other colour');
  assert.equal(kitWords({ kind: 'board', label: 'Full size, 830 holes', count: 1 }), 'Breadboard, full size, 830 holes');
});

test('text from the catalog cannot break out of the page', () => {
  assert.equal(esc(`<a href="x">'&'</a>`), '&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;');
  for (const p of pages) {
    // Nothing but the theme script and the data for search engines runs.
    const scripts = p.html.match(/<script[^>]*>/g) ?? [];
    assert.ok(scripts.every((s) => s === '<script>' || s === '<script type="application/ld+json">'), p.path);
    assert.ok(scripts.length <= 2, p.path);
  }
});

test('every link from one page to another lands on a page, and the sitemap lists them all', () => {
  const paths = new Set([...SERVED, ...pages.map((p) => p.path)]);
  const own = (href: string) => href.startsWith('/') && !href.startsWith('//');
  for (const html of [...pages.map((p) => p.html), repoFile('web/index.html'), repoFile('web/public/about.html'), repoFile('web/public/sponsor.html')]) {
    for (const href of linksIn(html).filter(own)) assert.ok(paths.has(href.slice(1).split('#')[0]), href);
  }
  for (const href of [...repoFile('web/public/llms.txt').matchAll(/\(https:\/\/circuitplan\.com\/([^)]*)\)/g)].map((m) => m[1])) {
    assert.ok(paths.has(href), `llms.txt: ${href}`);
  }
  const listed = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  assert.deepEqual(listed, [`${SITE}/`, `${SITE}/about`, `${SITE}/sponsor`, ...pages.map((p) => `${SITE}/${p.path}`)]);
  for (const p of pages) assert.ok(p.html.includes(`<link rel="canonical" href="${SITE}/${p.path}" />`), p.path);
});

test('the parts list names every part and how many there are', () => {
  const html = page('parts');
  const modules = createCatalog(loadCatalogEntries(), { minReviews: 2 }).entries().filter((e) => e.module).length;
  const count = pages.filter((p) => p.path.startsWith('parts/')).length - modules;
  assert.ok(plain(html).includes(`${count} parts and ${modules} module`));
  for (const p of pages.filter((x) => x.path.startsWith('parts/'))) assert.ok(html.includes(`href="/${p.path}"`), p.path);
});

test('the README, the About page and llms.txt say how many modules there are', () => {
  const modules = createCatalog(loadCatalogEntries(), { minReviews: 2 }).entries().filter((e) => e.module).length;
  for (const file of ['README.md', 'web/public/about.html', 'web/public/llms.txt']) {
    for (const said of repoFile(file).match(/\b\d+ modules\b/g) ?? ['none']) assert.equal(said, `${modules} modules`, file);
  }
  // In other languages it is said in their own words, in bold.
  for (const file of readdirSync(new URL('../../docs/translations/', import.meta.url)).filter((f) => /^README\.[\w-]+\.md$/.test(f))) {
    assert.match(repoFile(`docs/translations/${file}`), new RegExp(`\\*\\*${modules} ?\\D`), file);
  }
});

test('every footer links to the sponsor page and our address, and sponsors show only once there are some, from our own files', () => {
  for (const html of [...pages.map((p) => p.html), repoFile('web/public/about.html'), repoFile('web/src/Footer.tsx')]) {
    assert.ok(html.includes(SPONSOR_PAGE) || html.includes('href={SPONSOR_PAGE}'));
    assert.ok(html.includes(`mailto:${MAIL}`) || html.includes('mailto:${MAIL}'));
  }
  assert.equal(sponsorRow([]), '');
  if (SPONSORS.length === 0) assert.ok(pages.every((p) => !p.html.includes('Sponsored by')));
  for (const s of SPONSORS) {
    assert.match(s.url, /^https:\/\//, s.name);
    assert.match(s.logo, /^[a-z0-9-]+\.(svg|png|webp)$/, s.name);
    assert.ok(existsSync(new URL(`../public/sponsors/${s.logo}`, import.meta.url)), s.logo);
  }
  const row = sponsorRow(
    inOrder([
      { name: 'Small & Co', url: 'https://small.example', logo: 'small.svg' },
      { name: 'Big', url: 'https://big.example', logo: 'big.png', lead: true },
    ]),
  );
  assert.ok(row.indexOf('Big') < row.indexOf('Small'));
  assert.ok(row.includes('alt="Small &amp; Co"'));
  assert.equal(row.match(/rel="sponsored noopener noreferrer" referrerpolicy="no-referrer"/g)?.length, 2);
  assert.deepEqual([...row.matchAll(/src="([^"]+)"/g)].map((m) => m[1]), ['/sponsors/big.png', '/sponsors/small.svg']);
});

test('the sponsor page says what docs/sponsors.md says', () => {
  const page = plain(repoFile('web/public/sponsor.html'));
  // The same file as markdown: its links and bold marks taken off, each paragraph or list item on one line.
  const said = repoFile('docs/sponsors.md')
    .replace(/\r/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\*\*/g, '')
    .split(/\n\s*\n|\n(?=- )/)
    .map((s) => s.replace(/^[#-]+ /, '').replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  assert.ok(said.length >= 14, String(said.length));
  for (const s of said) assert.ok(page.includes(s), `sponsor.html doesn't say: ${s}`);
});

test('the schematic checker page lists exactly the rules the app checks by, and what it does not do', () => {
  const html = page('schematic-checker');
  assert.ok(html.includes(`<title>${esc(CHECKER_TITLE)}</title>`));
  assert.equal(CHECKER_TITLE, 'Schematic checker: find common mistakes before you build | CircuitPlan');
  assert.ok(html.includes(`<meta name="description" content="${esc(CHECKER_DESCRIPTION)}" />`));
  assert.ok(html.includes('<h1>Check a schematic for mistakes</h1>'));
  // The app has no checker page of its own: a schematic is checked from the Check screen.
  assert.ok(html.includes('href="/">Check yours</a>'));
  assert.ok(html.includes('<p>Open your schematic and the Check screen lists what we find.</p>'));
  for (const p of pages) assert.ok(!p.html.includes('#/checker'), p.path);
  const what = /<h2>What we check<\/h2>\s*<ul>([\s\S]*?)<\/ul>/.exec(html)![1];
  const listed = [...what.matchAll(/<li>([^<]+)<\/li>/g)].map((m) => m[1]);
  assert.deepEqual(listed, rulesChecked().map((r) => esc(r.title)));
  assert.ok(listed.includes('An LED with no resistor'));
  const text = plain(html).replace(/&#39;/g, "'");
  for (const s of ["We don't simulate the circuit.", "We don't know what the circuit is meant to do.", 'Parts that are not in our parts list are not checked.']) assert.ok(text.includes(s), s);
  // No prices, plans or numbers of use in what the page itself says; the footer is every page's.
  const own = plain(html.slice(html.indexOf('<h1>'), html.indexOf('<footer>')));
  assert.doesNotMatch(own, /\$|€|\bprices?\b|\bplans?\b|sponsor|\bcosts?\b|\busers\b|\bvisits\b/i);
  // The app and its start page lead to it.
  assert.ok(repoFile('web/src/Footer.tsx').includes('href="/schematic-checker"'));
  assert.ok(repoFile('web/index.html').includes('href="/schematic-checker"'));
});
