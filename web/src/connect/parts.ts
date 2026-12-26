// The boards and modules of the Connect screen, from their own small piece of the catalog
// (web/connect-parts.ts): the whole one, with some 450 chips and transistors and where everything was read,
// is a megabyte this screen has no use for. Nothing here may import data.ts, or it comes along again
// (web/test/connect-load.test.ts). An entry from here has no `source`.

import { createCatalog } from '../../../core/src/catalog.ts';
import type { Findable } from '../parts/find.ts';
import { libraryOf } from '../parts/library.ts';
import parts from 'virtual:connect-parts';

export const catalog = createCatalog(parts.entries, { minReviews: 2, checked: true });
export const library = libraryOf([], catalog.entries());
// The names of all other parts.
export const others: Findable[] = parts.others.map((name) => ({ id: name, name, words: '', common: false }));
