// The verified parts catalog. Pin numbers, names and limits only ever come from here,
// and every entry must say exactly where in the manufacturer's datasheet they were read.
// A part becomes usable once enough people have checked it against that datasheet.

import type { PinCatalog } from './validate.ts';

export type PinType = 'supply' | 'ground' | 'input' | 'output' | 'input-output' | 'nc';

export interface CatalogPin {
  number: number;
  name: string;
  type: PinType;
}

export interface CatalogSource {
  title: string;
  document: string;
  revision: string;
  url: string;
  pinoutPage: number;
  // Pinouts are always stored as the datasheet's top view. Bottom-view mix-ups are
  // the classic way a pinout gets mirrored, so any other view is rejected.
  pinoutView: 'TOP_VIEW';
  pinoutReference: string;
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
  package: { type: 'DIP'; pins: number };
  pins: CatalogPin[];
  limits?: {
    supplyVolts?: { min: number; max: number };
    absoluteMaxSupplyVolts?: number;
    outputMilliamps?: number;
  };
  source: CatalogSource;
  reviews: CatalogReview[];
}

export class CatalogError extends Error {}

const PIN_TYPES = new Set<PinType>(['supply', 'ground', 'input', 'output', 'input-output', 'nc']);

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

  if (e.package?.type !== 'DIP') fail(id, 'only DIP packages are supported so far');
  const count = e.package.pins;
  if (!Number.isInteger(count) || count < 4 || count % 2 !== 0) fail(id, `a DIP needs an even pin count, got ${count}`);
  if (!Array.isArray(e.pins) || e.pins.length !== count) {
    fail(id, `package has ${count} pins but ${e.pins?.length ?? 0} are listed`);
  }

  const numbers = new Set<number>();
  const names = new Set<string>();
  for (const pin of e.pins) {
    if (!Number.isInteger(pin.number) || pin.number < 1 || pin.number > count) fail(id, `pin number ${pin.number} is out of range`);
    if (numbers.has(pin.number)) fail(id, `pin ${pin.number} is listed twice`);
    numbers.add(pin.number);
    if (!PIN_TYPES.has(pin.type)) fail(id, `pin ${pin.number} has unknown type "${String(pin.type)}"`);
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
  if (s.pinoutView !== 'TOP_VIEW') fail(id, `pinout must be stored as TOP_VIEW, got "${String(s.pinoutView)}"`);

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

// minReviews is how many independent checks against the datasheet a part needs before
// the app may use it. Production uses 2; tests may lower it to exercise unreviewed entries.
export function createCatalog(rawEntries: unknown[], options: { minReviews: number }): Catalog {
  const all = new Map<string, CatalogEntry>();
  for (const raw of rawEntries) {
    const entry = checkEntry(raw);
    if (all.has(entry.id)) throw new CatalogError(`Catalog entry ${entry.id} is defined twice`);
    all.set(entry.id, entry);
  }

  const reviewers = (e: CatalogEntry) => new Set(e.reviews.map((r) => r.by)).size;
  const usable = (e: CatalogEntry | undefined) => (e && reviewers(e) >= options.minReviews ? e : undefined);

  return {
    entry: (id) => usable(all.get(id)),
    entries: () => [...all.values()].filter((e) => usable(e)),
    pins: (id) => usable(all.get(id))?.pins.filter((p) => p.type !== 'nc').map((p) => p.name),
    awaitingReview: () => [...all.values()].filter((e) => reviewers(e) < options.minReviews).map((e) => e.id),
  };
}
