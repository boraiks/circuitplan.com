// What the Check screen asks about a schematic read from a photo, apart from the parts themselves.
//
// Every part is shown to the student one at a time ("It matches" or "Fix it"), so nothing that
// card covers is asked again: which value a part has, which kind it is, which way round it goes or
// where its legs go. What is left is asked one question at a time, in plain words about the
// schematic: a wire one read alone saw or didn't, which part a part with no number is, a part
// number that is no part, a supply's voltage, which wire is ground, and what a chip runs from that is on
// no supply. Two questions are about the student's own board instead, and are asked whatever the circuit
// came from: which labels a module has, where boards of its name print different ones, and where a jumper
// on it is, where that decides what a pin is.

import type { GroundAsk } from '../../../core/src/ask-ground.ts';
import type { JumperAsk } from '../../../core/src/ask-jumpers.ts';
import type { LabelsAsk } from '../../../core/src/ask-labels.ts';
import type { PowerAsk, PowerChoice } from '../../../core/src/ask-power.ts';
import type { Circuit, Doubt } from '../../../core/src/circuit.ts';
export { aboutPart, forPartCards } from './cards.ts';
import { bareSupplies, readKinds, readTwoWays, wireNamed } from '../../../core/src/compare.ts';
import { isUnnamed } from '../../../core/src/devices.ts';
import { voltsName } from '../../../core/src/edit.ts';
import { few, readNear } from '../../../core/src/naming.ts';
import type { Missing } from '../../../core/src/stand-in.ts';

// Drawn with no part number: "transistor", or a regulator's box left blank or marked only "5V".
export const noNumber = (m: { part: string; regulator?: true }): boolean => isUnnamed(m.part) || (!!m.regulator && !/\d{3}|[A-Z]\d{2}/i.test(m.part));

// A note about a part that its card covers: the value or the kind the reads saw differently, or a
// value taken for one more usual. Not shown among the notes.
const USUAL_TAKEN = /^\S+ was read as .+, which is unusual(?: for .+, so .+ is used\. Check it|\. .+ is used, so check it)\.$/;
export const coveredByCard = (c: Circuit, note: string): boolean =>
  USUAL_TAKEN.test(note) || readKinds([note]).length > 0 || readTwoWays([note]).some((d) => c.parts.some((p) => p.ref === d.name));

export interface ReadQuestions {
  // A supply wire read as two voltages, while it still has one of them.
  volts: ReturnType<typeof readTwoWays>;
  // Parts marked with a number that is no part, while they still are: the part one character off it.
  nears: ReturnType<typeof readNear>;
  // Supplies the schematic gives no voltage, while their wire is there and has none.
  bare: ReturnType<typeof bareSupplies>;
}

// The questions in the notes of a reading that are still open: not answered, and still true of the circuit.
export function readQuestions(circuit: Circuit, notes: string[], answered: string[] = []): ReadQuestions {
  const open = (note: string) => !answered.includes(note);
  const volts = readTwoWays(notes).filter((d) => {
    const supply = circuit.supplies.find((s) => s.net === d.name);
    return open(d.note) && !circuit.parts.some((p) => p.ref === d.name) && !!supply && d.seen.some((s) => parseFloat(s) === supply.volts);
  });
  const nears = readNear(notes)
    .map((d) => ({ ...d, refs: d.refs.filter((r) => circuit.parts.find((p) => p.ref === r)?.part === d.printed) }))
    .filter((d) => open(d.note) && d.refs.length > 0);
  const bare = bareSupplies(notes).filter((d) => {
    const net = wireNamed(circuit, d.name);
    return open(d.note) && !!net && !circuit.supplies.some((s) => s.net === net.name);
  });
  return { volts, nears, bare };
}

export type Question =
  | { key: string; kind: 'part'; missing: Missing }
  | { key: string; kind: 'near'; near: ReadQuestions['nears'][number] }
  | { key: string; kind: 'wire'; index: number; doubt: Doubt }
  | { key: string; kind: 'turn'; index: number; doubt: Doubt }
  | { key: string; kind: 'legs'; index: number; doubt: Doubt }
  | { key: string; kind: 'volts'; volts: ReadQuestions['volts'][number] }
  | { key: string; kind: 'bare'; bare: ReadQuestions['bare'][number] }
  | { key: string; kind: 'ground'; ground: GroundAsk }
  | { key: string; kind: 'power'; power: PowerAsk }
  | { key: string; kind: 'labels'; labels: LabelsAsk }
  | { key: string; kind: 'jumper'; jumper: JumperAsk };

// Every open question, in the order they are asked: which part it is first, as that decides what is
// built at all, then the wires, then the supplies and ground, what runs from them, and last the labels and
// the jumpers on the student's modules.
export function questionsOf(doubts: Doubt[], read: ReadQuestions, asking: Missing[], { ground, power, labels = [], jumpers = [] }: { ground?: GroundAsk; power?: PowerAsk; labels?: LabelsAsk[]; jumpers?: JumperAsk[] } = {}): Question[] {
  return [
    ...asking.map((m): Question => ({ key: `part ${m.refs.join()}`, kind: 'part', missing: m })),
    ...read.nears.map((d): Question => ({ key: d.note, kind: 'near', near: d })),
    ...doubts.map((d, index): Question => ({ key: `doubt ${d.pins.join()}`, kind: d.legs ? 'legs' : d.turn ? 'turn' : 'wire', index, doubt: d }) as Question),
    ...read.volts.map((d): Question => ({ key: d.note, kind: 'volts', volts: d })),
    ...read.bare.map((d): Question => ({ key: d.note, kind: 'bare', bare: d })),
    ...(ground ? [{ key: 'ground', kind: 'ground' as const, ground }] : []),
    ...(power ? [{ key: `power ${power.pins.map((p) => p.pin).join()}`, kind: 'power' as const, power }] : []),
    ...labels.map((x): Question => ({ key: `labels ${x.ref}`, kind: 'labels', labels: x })),
    ...jumpers.map((x): Question => ({ key: `jumper ${x.ref} ${x.jumper}`, kind: 'jumper', jumper: x })),
  ];
}

// The part a question is about, to ring in the photo and the drawing.
export function refOf(q: Question): string | undefined {
  if (q.kind === 'part') return q.missing.refs[0];
  if (q.kind === 'near') return q.near.refs[0];
  if (q.kind === 'power') return q.power.refs[0];
  if (q.kind === 'labels') return q.labels.ref;
  if (q.kind === 'jumper') return q.jumper.ref;
  if (q.kind === 'wire' || q.kind === 'turn' || q.kind === 'legs') return q.doubt.pins[0].slice(0, q.doubt.pins[0].indexOf('.'));
  return undefined;
}

// What a chip runs from, as it is asked, and one answer on its button. `pinLabel`: "U1 V-".
export function powerLine({ refs, pins, way }: PowerAsk, pinLabel: (pin: string) => string): string {
  if (way !== 'minus') return `What ${refs.length > 1 ? 'do' : 'does'} ${few(refs)} run from?`;
  return pins.length > 1 ? `What do the minus pins of ${few(refs)} go to?` : `What does ${pinLabel(pins[0].pin)} go to?`;
}
export function powerLabel(way: PowerAsk['way'], { plus, minus }: PowerChoice): string {
  if (way === 'plus') return voltsName(plus);
  if (way === 'minus') return minus === 0 ? 'Ground' : voltsName(minus);
  return minus === -plus ? `\u00b1${plus} V` : `${voltsName(plus)} and ${voltsName(minus)}`;
}

// "2 of 6": the one asked now, counting those answered on this screen, and how many there are.
export const countOf = (answered: number, left: number): { at: number; total: number } => ({ at: answered + 1, total: answered + left });

// Under what the checks found, while the reading of a photo may still be wrong: there is something
// found, and something about the reading still to answer or a part still to compare.
export const mayBeMisread = ({ aiRead, found, open }: { aiRead: boolean; found: number; open: number }): boolean => aiRead && found > 0 && open > 0;
