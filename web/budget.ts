// What a browser has to fetch before the Connect screen can be used, opened by its own address: the page, and the
// files its script asks for (plugins.ts). Run by `npm run build`, which stops where it has grown past the budget.
// If that is worth it, raise the budget here; most often something heavy came along with an import.

import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

// In kB, packed with gzip.
export const BUDGET = 330;

const dist = new URL('dist/', import.meta.url);
const html = readFileSync(new URL('index.html', dist), 'utf8');
const files = [...new Set([...html.matchAll(/assets\/[\w.-]+\.(?:js|css)/g)].map(([f]) => f))];
const sizes = [{ f: 'index.html', kB: gzipSync(html).length / 1000 }, ...files.map((f) => ({ f, kB: gzipSync(readFileSync(new URL(f, dist))).length / 1000 }))].sort((a, b) => b.kB - a.kB);
const all = sizes.reduce((n, s) => n + s.kB, 0);
const heavy = files.filter((f) => /^assets\/(three|catalog|data|BoardScene|PartScene)-/.test(f));
console.log(`Connect opens with ${all.toFixed(0)} kB in ${sizes.length} files (budget ${BUDGET} kB).`);
if (all > BUDGET || heavy.length) {
  console.error(`Too much for the first look at Connect${heavy.length ? `: ${heavy.join(', ')} must come later` : ''}.\n${sizes.map((s) => `${s.kB.toFixed(1).padStart(7)} ${s.f}`).join('\n')}`);
  process.exit(1);
}
