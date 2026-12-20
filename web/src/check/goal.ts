// What the Check screen says depends on what the student came for: to build the circuit, or only
// to have the schematic checked. Find mistakes turns a build into a check on the same screen.

import type { Goal } from '../work.ts';

export interface Held {
  goal: Goal;
  // The circuit was read by AI from a photo or a screenshot.
  aiRead: boolean;
  // Check now was pressed before every part was confirmed.
  early: boolean;
  // Every part was confirmed once while checking: the findings stay from then on.
  confirmed: boolean;
  // Every part is confirmed now.
  allSame: boolean;
}

// Checking a reading by AI, the findings wait until every part is confirmed, or Check now is
// pressed: a finding before that may come from our misreading. Turning to the check from Build
// goes by the same rule.
export const holdsFindings = ({ goal, aiRead, early, confirmed, allSame }: Held): boolean => goal === 'check' && aiRead && !early && !confirmed && !allSame;
