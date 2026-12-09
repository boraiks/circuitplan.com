// The parts page's list, from the catalog the app is built with.

import { basics, everyChip } from '../data.ts';
import { groupsOf, libraryOf } from './library.ts';

export const library = libraryOf(basics, everyChip);
export const groups = groupsOf(library);
