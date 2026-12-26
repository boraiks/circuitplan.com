// The small piece of the catalog the Connect screen opens with (src/connect/parts.ts), made as the site is
// built, and by the dev server (plugins.ts).

import { createCatalog } from '../core/src/catalog.ts';
import type { CatalogEntry } from '../core/src/catalog.ts';
import { readCatalogFiles } from '../server/catalog-files.ts';
import type { Basic } from './src/data.ts';
import { libraryFindable } from './src/parts/find.ts';
import { libraryOf } from './src/parts/library.ts';

// Its boards and modules, without where each fact was read: that is told by a part's page, a build and the
// review page alone. What the wires are worked out from is all there (test/connect-load.test.ts).
export function connectEntries(files: readonly unknown[]): CatalogEntry[] {
  const usable = createCatalog([...files], { minReviews: 2 });
  return (files as CatalogEntry[]).filter((e) => usable.entry(e.id) && (e.module || (e.family === 'controller' && e.connect))).map((e) => {
    const { source: _, ...rest } = e;
    return {
      ...rest,
      pins: e.pins.map(({ canFrom: _, ...pin }) => pin),
      ...(e.module ? { module: { ...e.module, sets: e.module.sets.map((s) => ({ ...s, seen: [] })) } } : {}),
      ...(e.connect ? { connect: { ...e.connect, documents: {} } } : {}),
      // How many they are, and whose, is all that is asked of them.
      reviews: e.reviews.map(({ by }) => ({ by })),
    } as unknown as CatalogEntry;
  });
}

// What all other parts are called: typed into Connect, a resistor or an NE555 is a part we know, but not one
// that is wired there.
export function otherNames(files: readonly unknown[], basics: readonly unknown[]): string[] {
  const mine = new Set(connectEntries(files).map((e) => e.id));
  const library = libraryOf(basics as Basic[], createCatalog([...files], { minReviews: 2 }).entries());
  return [...new Set(library.filter((i) => !mine.has(i.id)).map(libraryFindable).flatMap((f) => [f.name, ...(f.names ?? [])]))];
}

// All of it, as the app gets it.
export function connectPiece(): { entries: CatalogEntry[]; others: string[] } {
  const { parts, basics } = readCatalogFiles();
  return { entries: connectEntries(parts), others: otherNames(parts, basics) };
}
