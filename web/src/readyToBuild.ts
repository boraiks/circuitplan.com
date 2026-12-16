// Whether a circuit can go straight to its build: nothing the Check screen would ask about. A
// circuit someone shared was checked when it was made, so it usually can.

import type { Catalog } from '../../core/src/catalog.ts';
import type { Circuit } from '../../core/src/circuit.ts';
import { electricalChecks } from '../../core/src/checks.ts';
import { circuitsIn } from '../../core/src/split.ts';
import { missingChips, needsAdapter } from '../../core/src/stand-in.ts';
import { supplyIssues, validateCircuit } from '../../core/src/validate.ts';

export function readyToBuild(circuit: Circuit, catalog: Catalog): boolean {
  return (
    circuit.parts.length > 0 &&
    !circuit.doubts?.length &&
    validateCircuit(circuit, catalog).length === 0 &&
    supplyIssues(circuit, catalog).length === 0 &&
    missingChips(circuit, catalog).length === 0 &&
    needsAdapter(circuit, catalog).length === 0 &&
    circuitsIn(circuit).length <= 1 &&
    !electricalChecks(circuit, catalog).some((x) => x.severity === 'danger')
  );
}
