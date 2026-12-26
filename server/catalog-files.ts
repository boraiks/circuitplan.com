// The catalog for the MCP server (rpc.ts). On this computer, for the tests and the dev server, it is
// read from its files. The worker has no files to read, so the build puts all of them into one file
// of the built site, which the worker fetches once. The npm package has that one file beside it too.

import { readdirSync, readFileSync } from 'node:fs';
import type { Plugin } from 'vite';
import { createCatalog } from '../core/src/catalog.ts';
import { CATALOG_FILE } from './tools.ts';
import type { CatalogFiles } from './tools.ts';

export function readCatalogFiles(root = new URL('../catalog/', import.meta.url)): CatalogFiles {
  const dir = new URL('parts/', root);
  const parts = readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => JSON.parse(readFileSync(new URL(f, dir), 'utf8')) as unknown);
  return { parts, basics: JSON.parse(readFileSync(new URL('basics.json', root), 'utf8')) as unknown[] };
}

export function catalogInBuild(): Plugin {
  return {
    name: 'circuitplan-catalog-file',
    apply: 'build',
    // Every entry is checked here, and a wrong one stops the build: the site takes them as they are (web/src/data.ts).
    buildStart() {
      createCatalog(readCatalogFiles().parts, { minReviews: 0 });
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: CATALOG_FILE, source: JSON.stringify(readCatalogFiles()) });
    },
  };
}
