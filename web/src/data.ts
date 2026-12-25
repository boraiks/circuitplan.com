// The verified catalog, the example circuit behind "Try the example", and the step from a
// checked circuit to a placement and build steps.

import type { BoardProfile } from '../../core/src/board.ts';
import type { Circuit } from '../../core/src/circuit.ts';
import { checkedBy, createCatalog } from '../../core/src/catalog.ts';
import type { WireStyle } from '../../core/src/place.ts';
import type { PartKind } from '../../core/src/circuit.ts';
import basicsFile from '../../catalog/basics.json';
import plannedFile from '../../catalog/planned.json';
import { askWith, prepareWith } from './build/prepare.ts';
import type { Ask, Laid } from './build/prepare.ts';

const catalogFiles = import.meta.glob('../../catalog/parts/*.json', { eager: true, import: 'default' });

export const catalog = createCatalog(Object.values(catalogFiles), { minReviews: 2 });

// Every part there is a page for: those the app may use.
export const everyChip = catalog.entries();
// Those only AI has compared with the datasheet so far, the ones not in the app yet too: the review
// page is where a person does.
export const awaitingPerson = createCatalog(Object.values(catalogFiles), { minReviews: 0 }).entries().filter((e) => checkedBy(e) === 'ai');

export { examples, sampleCircuit } from './samples.ts';
export type { Example } from './samples.ts';

// Parts without a catalog file of their own: any maker's resistor, LED and so on.
export interface Basic {
  id: string;
  kind: PartKind;
  name: string;
  about: string;
  value: string;
  span: number;
  legs: { pin: string; name: string; tell: string }[];
  source?: { maker: string; part: string; document: string; revision: string; url: string; page: number; reference: string };
}
export const basics = basicsFile as Basic[];
export const planned: { id: string; name: string; why: string; needs: string }[] = plannedFile;

export type { Laid, Prepared } from './build/prepare.ts';

// The circuit laid out with this catalog (prepare.ts), for a picture of it, centred on the board it
// is shown on; and what to ask a worker for, to have it laid out there (aside.ts).
export const prepare = (circuit: Circuit, shown?: { board: BoardProfile; centred: boolean }, wires: WireStyle = 'jumper') => prepareWith(catalog, circuit, shown, wires);
export const askFor = (circuit: Circuit, wires: WireStyle): Ask => askWith(catalog, circuit, wires);

// Whether flat wires fit a circuit, and its board laid out for them if they do.
export type FlatFit = { kind: 'checking' } | Laid;
