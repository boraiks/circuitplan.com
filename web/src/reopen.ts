// What the tab kept (work.ts), checked against the catalog before it opens again: it may be from
// before an update of the site. Apart from work.ts, so that the first screen doesn't wait for the
// checks: this is loaded with the catalog, when there is something to open.

import type { Catalog } from '../../core/src/catalog.ts';
import type { Circuit } from '../../core/src/circuit.ts';
import { supplyIssues, validateCircuit } from '../../core/src/validate.ts';
import { storedDrawing, storedWork } from './work.ts';
import type { Work } from './work.ts';

export function keptWork(catalog: Catalog): Work | null {
  const work = storedWork();
  if (!work) return null;
  try {
    const sound = validateCircuit(work.circuit, catalog).length === 0 && supplyIssues(work.circuit, catalog).length === 0 && !work.circuit.doubts?.length;
    return { circuit: work.circuit, passed: work.passed && sound, reading: work.reading ?? null, same: work.same ?? {} };
  } catch {
    return null;
  }
}

export function keptDrawing(catalog: Catalog): Circuit | null {
  const circuit = storedDrawing();
  if (!circuit) return null;
  try {
    validateCircuit(circuit, catalog);
    return circuit;
  } catch {
    return null;
  }
}
