// Writes the static pages (src/static-pages.ts) into dist after the app is built: one for every
// part, one for every example circuit, the list of parts, the schematic checker, Connect and
// the sitemap. Run by `npm run build`.
// Node reads the catalog and the examples itself, as Vite's import.meta.glob is only there in Vite.

import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createCatalog } from '../core/src/catalog.ts';
import type { Circuit } from '../core/src/circuit.ts';
import { rulesChecked } from '../core/src/findings.ts';
import { placeCircuit } from '../core/src/place.ts';
import { toShareCode } from '../core/src/share.ts';
import { buildSteps } from '../core/src/steps.ts';
import { CONNECT_EXAMPLES, connectExample } from './src/connect-examples.ts';
import type { Basic } from './src/data.ts';
import { EXAMPLES, MISTAKES } from './src/examples.ts';
import { groupsOf, libraryOf } from './src/parts/library.ts';
import { checkerPage, connectPage, examplePage, partPage, partsIndex, sitemap } from './src/static-pages.ts';
import type { ExamplePage, Page } from './src/static-pages.ts';

const root = new URL('../', import.meta.url);
const json = (path: string): unknown => JSON.parse(readFileSync(new URL(path, root), 'utf8'));

// The pages, and every address for the sitemap: the app, the About page and the pages here.
export async function collect(): Promise<{ pages: Page[]; sitemap: string; examples: ExamplePage[] }> {
  const files = readdirSync(new URL('catalog/parts/', root))
    .filter((f) => f.endsWith('.json'))
    .map((f) => json(`catalog/parts/${f}`));
  const basics = json('catalog/basics.json') as Basic[];
  // Only the parts the app may use have a page, and the examples are built with them (src/data.ts).
  const catalog = createCatalog(files, { minReviews: 2 });
  const library = libraryOf(basics, catalog.entries());

  const examples: ExamplePage[] = [];
  for (const e of EXAMPLES) {
    const circuit = json(`fixtures/circuits/${e.file}.json`) as Circuit;
    const parts = circuit.parts.map((p) => (p.part ? catalog.entry(p.part)?.id : basics.find((b) => b.kind === p.kind)?.id)).filter((id): id is string => !!id);
    examples.push({
      name: e.name,
      title: circuit.title,
      steps: buildSteps(circuit, catalog, placeCircuit(circuit, catalog)),
      share: await toShareCode(circuit),
      parts: [...new Set(parts)],
    });
  }

  // The circuits with a mistake, as links that open them checked.
  const mistakes = await Promise.all(MISTAKES.map(async (m) => ({ name: m.name, share: await toShareCode(json(`fixtures/mistakes/${m.file}.json`) as Circuit) })));

  const pages = [
    partsIndex(groupsOf(library)),
    ...library.map((item) => partPage(item, examples.filter((e) => e.parts.includes(item.id)))),
    ...examples.map(examplePage),
    checkerPage(rulesChecked(), mistakes),
    connectPage(CONNECT_EXAMPLES.map((e) => connectExample(e, catalog)), library),
  ];
  return { pages, sitemap: sitemap(['', 'about', 'sponsor', ...pages.map((p) => p.path)]), examples };
}

async function main() {
  const dist = new URL('dist/', import.meta.url);
  const { pages, sitemap: map } = await collect();
  for (const page of pages) {
    const file = fileURLToPath(new URL(`${page.path}.html`, dist));
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, page.html);
  }
  writeFileSync(new URL('sitemap.xml', dist), map);
  console.log(`Static pages: ${pages.length}, and the sitemap.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
