import { readFileSync, readdirSync } from 'node:fs';
import type { Circuit } from '../src/circuit.ts';

const root = new URL('../../', import.meta.url);

export const loadFixture = (name: string): Circuit =>
  JSON.parse(readFileSync(new URL(`fixtures/circuits/${name}.json`, root), 'utf8'));

export const loadCatalogEntries = (): unknown[] => {
  const dir = new URL('catalog/parts/', root);
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => JSON.parse(readFileSync(new URL(f, dir), 'utf8')));
};
