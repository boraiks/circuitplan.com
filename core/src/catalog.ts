// The verified parts catalog. Pin numbers, names and limits only ever come from here,
// and every entry must say exactly where in the manufacturer's datasheet they were read.
// A part becomes usable once enough people have checked it against that datasheet.

import { isChip, PACKAGES } from './packages.ts';
import type { Package, PackageType } from './packages.ts';
import type { PinCatalog } from './validate.ts';

// negative-supply is an op-amp's lower supply pin: -12 V, or ground on a single supply.
// terminal is a leg of a part that isn't a chip: a base, a wiper, a segment.
export type PinType = 'supply' | 'negative-supply' | 'ground' | 'input' | 'output' | 'input-output' | 'terminal' | 'nc';

// Parts with their own symbol. Everything else in the catalog is a chip.
export const FAMILIES = ['transistor', 'potentiometer', 'button', 'display', 'buzzer'] as const;
export type Family = (typeof FAMILIES)[number];

// How the pinout is seen in the source. Chips are always stored as the datasheet's top view.
// The others by the mark that tells their ends apart on the part itself.
const VIEWS: Record<PackageType, string> = {
  DIP: 'TOP_VIEW',
  SOIC: 'TOP_VIEW',
  DISPLAY: 'TOP_VIEW',
  BUTTON: 'TOP_VIEW',
  'TO-92': 'FLAT_SIDE_TOWARDS_YOU',
  TRIMMER: 'PIN_1_AT_THE_SCREW',
  ROUND: 'PIN_1_IS_THE_LONGER',
};

// What each piece of a chip is, for chips drawn one symbol at a time.
export const GATES = ['and', 'or', 'not', 'nand', 'nor', 'xor', 'xnor', 'buffer', 'opamp'] as const;
export type Gate = (typeof GATES)[number];

export interface CatalogPin {
  number: number;
  name: string;
  type: PinType;
  // Chips with several gates, op-amps or flip-flops inside: which one this pin belongs to.
  unit?: number;
  // May be left open, so an open pin is no reason for a warning. source.openPinsReference
  // says where the datasheet shows that.
  optional?: true;
}

export interface CatalogSource {
  title: string;
  document: string;
  revision: string;
  url: string;
  pinoutPage: number;
  // Bottom-view mix-ups are the classic way a pinout gets mirrored, so each package has one
  // view (VIEWS above) and any other is rejected.
  pinoutView: string;
  pinoutReference: string;
  openPinsReference?: string;
  limitsPage?: number;
  limitsReference?: string;
  packagePage?: number;
  packageReference?: string;
}

export interface CatalogReview {
  by: string;
  date: string;
  method: string;
}

export interface CatalogEntry {
  id: string;
  kind: 'ic';
  description: string;
  manufacturer: string;
  partNumber: string;
  // Other names schematics print for this chip ("7400", "74LS00" for the SN74LS00N).
  printedAs?: string[];
  gate?: Gate;
  family?: Family;
  // Transistors: npn or pnp. Displays: which side all segments share.
  polarity?: 'npn' | 'pnp';
  common?: 'anode' | 'cathode';
  package: Package;
  pins: CatalogPin[];
  limits?: {
    supplyVolts?: { min: number; max: number };
    absoluteMaxSupplyVolts?: number;
    outputMilliamps?: number;
  };
  source: CatalogSource;
  reviews: CatalogReview[];
}

// Reviewers that are not people.
const AI = new Set(['claude']);

// How often the part was read off its datasheet: once by each person, and every separate
// reading by AI.
const readings = (e: CatalogEntry): number => new Set(people(e)).size + e.reviews.filter((r) => AI.has(r.by)).length;
const people = (e: CatalogEntry): string[] => e.reviews.map((r) => r.by).filter((by) => !AI.has(by));

// Whether a person has compared the part with its datasheet, or only AI has. The app says
// which wherever it matters.
export const checkedBy = (e: CatalogEntry): 'person' | 'ai' => (people(e).length > 0 ? 'person' : 'ai');

export class CatalogError extends Error {}

const PIN_TYPES = new Set<PinType>(['supply', 'negative-supply', 'ground', 'input', 'output', 'input-output', 'terminal', 'nc']);

const fail = (id: string, why: string): never => {
  throw new CatalogError(`Catalog entry ${id}: ${why}`);
};

// Checks one entry's shape. Throws on the first problem: a half-valid pinout is worse than none.
export function checkEntry(raw: unknown): CatalogEntry {
  const e = raw as CatalogEntry;
  const id = typeof e?.id === 'string' && e.id ? e.id : '(no id)';

  if (e.kind !== 'ic') fail(id, `unsupported kind "${String(e.kind)}"`);
  for (const key of ['description', 'manufacturer', 'partNumber'] as const) {
    if (typeof e[key] !== 'string' || !e[key]) fail(id, `missing ${key}`);
  }

  if (!e.package || !(e.package.type in PACKAGES)) fail(id, `unknown package "${String(e.package?.type)}"`);
  const count = e.package.pins;
  const fixed = PACKAGES[e.package.type].pins;
  if (fixed !== undefined && count !== fixed) fail(id, `a ${e.package.type} has ${fixed} pins, got ${count}`);
  if (fixed === undefined && (!Number.isInteger(count) || count < 4 || count % 2 !== 0)) fail(id, `a DIP needs an even pin count, got ${count}`);
  if (e.family !== undefined && !FAMILIES.includes(e.family)) fail(id, `unknown family "${String(e.family)}"`);
  if ((e.family === undefined) !== isChip(e.package)) fail(id, 'a chip is a DIP or a SOIC, and the other packages need a family');
  if (e.family === 'transistor' && e.polarity !== 'npn' && e.polarity !== 'pnp') fail(id, 'a transistor is npn or pnp');
  if (e.family === 'display' && e.common !== 'anode' && e.common !== 'cathode') fail(id, 'a display has a common anode or cathode');
  if (!Array.isArray(e.pins) || e.pins.length !== count) {
    fail(id, `package has ${count} pins but ${e.pins?.length ?? 0} are listed`);
  }

  if (e.printedAs !== undefined && !(Array.isArray(e.printedAs) && e.printedAs.every((p) => typeof p === 'string' && p))) {
    fail(id, 'printedAs must be a list of names');
  }

  if (e.gate !== undefined && !GATES.includes(e.gate)) fail(id, `unknown gate "${String(e.gate)}"`);

  const numbers = new Set<number>();
  const names = new Set<string>();
  for (const pin of e.pins) {
    if (!Number.isInteger(pin.number) || pin.number < 1 || pin.number > count) fail(id, `pin number ${pin.number} is out of range`);
    if (numbers.has(pin.number)) fail(id, `pin ${pin.number} is listed twice`);
    numbers.add(pin.number);
    if (!PIN_TYPES.has(pin.type)) fail(id, `pin ${pin.number} has unknown type "${String(pin.type)}"`);
    if (pin.unit !== undefined && (!Number.isInteger(pin.unit) || pin.unit < 1)) fail(id, `pin ${pin.number} has a bad unit number`);
    if (pin.type !== 'nc') {
      if (typeof pin.name !== 'string' || !pin.name) fail(id, `pin ${pin.number} has no name`);
      if (names.has(pin.name)) fail(id, `pin name ${pin.name} is used twice`);
      names.add(pin.name);
    }
  }

  const s = e.source;
  if (!s) fail(id, 'no datasheet source');
  for (const key of ['title', 'document', 'revision', 'url', 'pinoutReference'] as const) {
    if (typeof s[key] !== 'string' || !s[key]) fail(id, `source is missing ${key}`);
  }
  if (!/^https:\/\//.test(s.url)) fail(id, 'source url must be https');
  if (!Number.isInteger(s.pinoutPage) || s.pinoutPage < 1) fail(id, 'source needs the pinout page number');
  if (s.pinoutView !== VIEWS[e.package.type]) fail(id, `pinout must be stored as ${VIEWS[e.package.type]}, got "${String(s.pinoutView)}"`);

  if (e.pins.some((p) => p.optional) && !s.openPinsReference) fail(id, 'pins that may be left open need openPinsReference');

  if (!Array.isArray(e.reviews)) fail(id, 'no reviews list');
  for (const r of e.reviews) {
    if (!r.by || !r.date || !r.method) fail(id, 'every review needs by, date and method');
  }

  return e;
}

export interface Catalog extends PinCatalog {
  entry(id: string): CatalogEntry | undefined;
  // Every entry the app may use (well-formed and reviewed enough).
  entries(): CatalogEntry[];
  // Entries that are well-formed but don't have enough independent reviews yet.
  awaitingReview(): string[];
}

// minReviews is how many separate readings of the datasheet a part needs before the app may
// use it. A reading by AI counts, but the app never calls it a person.
export function createCatalog(rawEntries: unknown[], options: { minReviews: number }): Catalog {
  const all = new Map<string, CatalogEntry>();
  const printed = new Map<string, string>();
  for (const raw of rawEntries) {
    const entry = checkEntry(raw);
    if (all.has(entry.id)) throw new CatalogError(`Catalog entry ${entry.id} is defined twice`);
    all.set(entry.id, entry);
    // One printed name must never mean two chips.
    for (const name of new Set([entry.id, entry.partNumber, ...(entry.printedAs ?? [])])) {
      const key = name.toUpperCase();
      const other = printed.get(key);
      if (other) throw new CatalogError(`Catalog entries ${other} and ${entry.id} both use the name ${name}`);
      printed.set(key, entry.id);
    }
  }

  const usable = (e: CatalogEntry | undefined) => (e && readings(e) >= options.minReviews ? e : undefined);

  return {
    entry: (id) => usable(all.get(id)),
    entries: () => [...all.values()].filter((e) => usable(e)),
    pins: (id) => usable(all.get(id))?.pins.filter((p) => p.type !== 'nc').map((p) => p.name),
    awaitingReview: () => [...all.values()].filter((e) => readings(e) < options.minReviews).map((e) => e.id),
  };
}
