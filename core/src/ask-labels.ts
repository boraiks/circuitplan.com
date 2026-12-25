// Which labels are on the student's board, where boards of one name print different ones: one kind of
// flame sensor has G and +, another GND and VCC. Everything the app says about a module's pin is what
// is printed at it, so the student is asked, and the answer is kept with the part (Part.labels). Where
// only one kind can be wired but others are known (module.others), they are asked just the same. A servo has
// wires of its own, known by their colour: the same is asked of those.

import { alikeInPrint, asksLabels, labelsInLine, labelsPicked, OTHER_LABELS } from './catalog.ts';
import type { Catalog, CatalogEntry } from './catalog.ts';
import type { Circuit } from './circuit.ts';
import { renamePins } from './edit.ts';
import { compareRefs } from './mounting.ts';
import { labelNames } from './naming.ts';

export interface LabelsAsk {
  ref: string;
  // What it is: "Flame sensor".
  name: string;
  // The sets seen on real boards, each with its labels as they go on a button: "AO G + DO".
  sets: { id: string; labels: string }[];
  // The board has none of these.
  other?: true;
  // What is asked about are the colours of its wires.
  colours?: true;
  // Where to look for them.
  look?: string;
}

export const LABELS_ASKED = 'Which labels are on your board?';
export const COLOURS_ASKED = 'Which colours are its wires?';
export const ANY_ORDER = 'Any order is fine.';
// What is said with the question.
export const besidesAsked = ({ look }: LabelsAsk): string => (look ? `${look} ${ANY_ORDER}` : ANY_ORDER);
// What is said once the board has other ones.
export const CANT_WIRE = "We can't wire this board safely yet.";
export const CANT_WIRE_PART = "We can't wire this part safely yet.";
// Of one of these, what is asked and what is said then.
export const labelsAsked = ({ other, colours }: LabelsAsk): string => (other ? (colours ? CANT_WIRE_PART : CANT_WIRE) : colours ? COLOURS_ASKED : LABELS_ASKED);

// The modules whose labels are not settled: not asked about yet, or none of those we know.
export function askLabels(c: Circuit, catalog: Catalog): LabelsAsk[] {
  return [...c.parts].sort((a, b) => compareRefs(a.ref, b.ref)).flatMap((p): LabelsAsk[] => {
    const entry = p.kind === 'ic' && p.part ? catalog.entry(p.part) : undefined;
    if (!entry || !asksLabels(entry) || labelsPicked(entry, p.labels)) return [];
    return [{ ref: p.ref, name: entry.partNumber, sets: setsOf(entry), ...(p.labels === OTHER_LABELS ? { other: true as const } : {}), ...(entry.module!.wires === 'colours' ? { colours: true as const } : {}), ...(entry.module!.look ? { look: entry.module!.look } : {}) }];
  });
}

// The sets of a module there is something to ask about, or none.
export const setsOf = (entry: CatalogEntry | undefined): LabelsAsk['sets'] => (asksLabels(entry) ? entry!.module!.sets.map((s) => ({ id: s.id!, labels: labelsInLine(s.shows ?? Object.values(s.labels)) })) : []);

// The answer: the id of a set, OTHER_LABELS, or nothing, to be asked again.
export const giveLabels = (c: Circuit, ref: string, labels?: string): Circuit => ({
  ...c,
  parts: c.parts.map((p) => {
    if (p.ref !== ref) return p;
    const { labels: _, ...rest } = p;
    return labels === undefined ? rest : { ...rest, labels };
  }),
});

// A circuit written by hand (server/tools.ts) may have a module's pins by any label of any of its
// sets, and the answer as the labels themselves: "GND VCC DO AO", in any order, the letter O or the digit 0 alike, and I or 1. Each pin gets the name
// the catalog has for it, and the answer the id of its set.
export function asInCatalog(c: Circuit, catalog: Catalog): Circuit {
  const modules = new Map(c.parts.flatMap((p) => {
    const entry = p.kind === 'ic' && p.part ? catalog.entry(p.part) : undefined;
    return entry?.module ? [[p.ref, entry] as const] : [];
  }));
  if (!modules.size) return c;
  const words = (s: string) => alikeInPrint(s.toUpperCase()).split(/[\s,]+/).filter((w) => w && w !== 'AND').sort().join(' ');
  const parts = c.parts.map((p) => {
    // All of its labels, or those on its button.
    const set = p.labels === undefined || !asksLabels(modules.get(p.ref)) ? undefined : modules.get(p.ref)!.module!.sets.find((s) => [Object.values(s.labels), ...(s.shows ? [s.shows] : [])].some((x) => [x.join(' '), labelsInLine(x)].some((said) => words(said) === words(p.labels!))));
    return set ? { ...p, labels: set.id! } : p;
  });
  return renamePins({ ...c, parts }, (pin) => {
    const [ref, name] = [pin.slice(0, pin.indexOf('.')), pin.slice(pin.indexOf('.') + 1)];
    const pins = modules.get(ref)?.pins ?? [];
    const named = pins.some((p) => p.name === name) ? [] : pins.filter((p) => labelNames(name, p));
    return named.length === 1 ? `${ref}.${named[0].name}` : pin;
  });
}

// Why such a module can't be built yet, in one short finding.
export const labelsMissing = ({ ref, other, colours }: LabelsAsk): string =>
  colours ? (other ? `We can't wire ${ref} safely yet. Its colours are not ones we know.` : `Say which colours the wires of ${ref} are first.`) : (other ? `We can't wire ${ref} safely yet. Its labels are not ones we know.` : `Say which labels are on ${ref} first.`);
