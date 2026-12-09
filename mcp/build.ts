// Builds the npm package in mcp/dist: the server as one plain JavaScript file, the catalog beside it as
// one JSON file, and the license. Run by `npm run build:mcp` in the repository, and by npm itself
// before it packs or publishes the package.
//
// esbuild comes with Vite, which builds the site.

import { copyFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { readCatalogFiles } from '../server/catalog-files.ts';

const here = new URL('./', import.meta.url);
const dist = new URL('dist/', here);

rmSync(dist, { recursive: true, force: true });
mkdirSync(dist);
await build({
  entryPoints: [fileURLToPath(new URL('cli.ts', here))],
  outfile: fileURLToPath(new URL('circuitplan.js', dist)),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  legalComments: 'none',
  logLevel: 'warning',
});
writeFileSync(new URL('catalog.json', dist), JSON.stringify(readCatalogFiles(new URL('../catalog/', here))));
copyFileSync(new URL('../LICENSE', here), new URL('LICENSE', dist));
console.log('mcp/dist: circuitplan.js, catalog.json, LICENSE');
