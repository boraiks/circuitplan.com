// The verified catalog, the example circuit behind "Try the example", and the step from a
// checked circuit to a placement and build steps.

import type { Circuit } from '../../core/src/circuit.ts';
import { createCatalog } from '../../core/src/catalog.ts';
import { placeCircuit } from '../../core/src/place.ts';
import { buildSteps } from '../../core/src/steps.ts';
import blinker from '../../fixtures/circuits/ne555-blinker.json';

const catalogFiles = import.meta.glob('../../catalog/parts/*.json', { eager: true, import: 'default' });

export const catalog = createCatalog(Object.values(catalogFiles), { minReviews: 2 });

// JSON imports widen tuples to arrays; the fixture itself is checked by the core tests.
export const sampleCircuit = blinker as unknown as Circuit;

export function prepare(circuit: Circuit) {
  const placement = placeCircuit(circuit, catalog);
  const steps = buildSteps(circuit, catalog, placement);
  return { circuit, placement, steps };
}
