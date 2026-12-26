// Where a jumper on a module is, where that decides what one of its pins is and the wiring doesn't: a motor
// driver's 5 V terminal gives 5 V while the jumper is in place, so with an Arduino's 5 V on it the two would
// work against each other. The student looks at their board and says, and the answer is kept with the part
// (Part.jumpers), as the labels on it are (ask-labels.ts).

import { jumperPlaces } from './boards.ts';
import type { Catalog, ModuleJumper } from './catalog.ts';
import type { Circuit } from './circuit.ts';
import { compareRefs } from './mounting.ts';

export interface JumperAsk {
  ref: string;
  // What it is: "Motor driver".
  name: string;
  // The jumper's id, what is printed at it, and what is asked.
  jumper: string;
  printed: string;
  ask: string;
  // The answers, each with the words on its button: "In place", "Taken off".
  places: { id: string; says: string }[];
  // There are wires without an answer too: those of the place that is picked now.
  optional?: true;
  picked?: string;
  // The student said it, and it holds: shown to be changed, not asked.
  answered?: true;
  // Why the place the student said can't be now, in one short sentence.
  forced?: string;
}

const isOnOff = (j: ModuleJumper): boolean => j.places.some((x) => x.id === 'on') && j.places.some((x) => x.id === 'off');
const question = (ref: string, j: ModuleJumper): string => (isOnOff(j) ? `Is the ${j.name} jumper on ${ref} in place?` : `Where is the ${j.name} jumper on ${ref}?`);

// The jumpers whose place is not settled.
export function askJumpers(c: Circuit, catalog: Catalog): JumperAsk[] {
  const places = jumperPlaces(c, catalog);
  return [...c.parts].sort((a, b) => compareRefs(a.ref, b.ref)).flatMap((p): JumperAsk[] => {
    const entry = p.kind === 'ic' && p.part ? catalog.entry(p.part, p.labels) : undefined;
    return (entry?.module?.jumpers ?? [])
      .filter((j) => places.get(p.ref)?.[j.id] === undefined)
      .map((j) => ({ ref: p.ref, name: entry!.partNumber, jumper: j.id, printed: j.name, ask: question(p.ref, j), places: j.places.map(({ id, says }) => ({ id, says })) }));
  });
}

// The answer: where it is, or nothing, to be asked again.
export const giveJumper = (c: Circuit, ref: string, jumper: string, place?: string): Circuit => ({
  ...c,
  parts: c.parts.map((p) => {
    if (p.ref !== ref) return p;
    const { jumpers, ...rest } = p;
    const { [jumper]: _, ...others } = jumpers ?? {};
    const now = place === undefined ? others : { ...others, [jumper]: place };
    return Object.keys(now).length ? { ...rest, jumpers: now } : rest;
  }),
});

// Why such a module can't be built yet, in one short finding.
export const jumperMissing = ({ ref, printed }: JumperAsk): string => `Say where the ${printed} jumper on ${ref} is first.`;

// Where a jumper is, for the check before the power goes on: "the 5V-EN jumper is off".
export const jumperIs = (j: ModuleJumper, place: string): string =>
  `the ${j.name} jumper is ${isOnOff(j) ? (place === 'on' ? 'in place' : 'off') : `here: ${j.places.find((x) => x.id === place)!.says}`}`;

// What the student does with a jumper to have it in that place, for the step that lays its module down.
export const jumperTold = (j: ModuleJumper, place: string): string =>
  isOnOff(j) ? (place === 'on' ? `Keep the ${j.name} jumper in place.` : `Take the ${j.name} jumper off.`) : `Put the ${j.name} jumper here: ${j.places.find((x) => x.id === place)!.says}.`;
