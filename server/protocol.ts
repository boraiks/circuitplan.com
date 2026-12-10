// What the site and the reader say to each other at /api/read.
//
// GET asks if the reader is on. POST sends a picture and gets a reading, which the site then
// checks against the catalog like any other answer.

export interface ReadStatus {
  ready: boolean;
  // There is a place for photos that people choose to give.
  keep?: boolean;
}

export interface ReadRequest {
  // A JPEG, in base64.
  image: string;
  look: Look;
}

// 0 is a quick look at which way the page lies, made first. 1 and 2 are the two cheap looks made at
// once. 3 is the closer look when those two differ.
export type Look = 0 | 1 | 2 | 3;

// off: no key, or the provider won't take it (no credit left, say). limit: today's money is spent.
// busy: the provider is too busy. unreadable: it looked, and gave no reading.
export type ReadError = 'off' | 'limit' | 'busy' | 'unreadable' | 'bad-request' | 'failed';

export type ReadAnswer = { reading: unknown } | { error: ReadError };

// And at /api/keep: first a photo that its owner chose to give, as a JPEG, which gets a name. Then,
// under that name, the circuit that was read from it and the one that was built.
export interface KeepCircuit {
  name: string;
  at: 'read' | 'built';
  circuit: unknown;
}

export type KeepAnswer = { kept: true; name: string } | { kept: false };

// And at /api/links: a share code, which gets a short name. The short link is /s/ and that name.
// With `post`, the circuit is shown on the community page too, under that title.
export interface LinkRequest {
  code: string;
  post?: { title: string; topics: Topic[] };
}

// `posted` answers a post: false when the circuit was taken off the community page before.
export type LinkAnswer = { name: string; posted?: boolean } | { error: 'broken' | 'too-big' | 'limit' | 'off' | 'bad-request' | 'title' };

// What a circuit on the community page can be about, besides its parts. At most MAX_TOPICS each.
export const TOPICS = ['LED', 'Timer', 'Logic', 'Counter', 'Amplifier', 'Sensor', 'Motor', 'Sound', 'Power', 'Microcontroller', 'Lab sheet'] as const;
export type Topic = (typeof TOPICS)[number];
export const MAX_TOPICS = 3;
export const TITLE_LENGTH = { min: 3, max: 80 };

// A title as it is shown: one line, no links in it. Undefined when it can't be shown. The page
// names a posted circuit by it too, so the two always agree.
export function titleOf(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const title = raw.normalize('NFC').replace(/[\p{Cc}\p{Cf}]/gu, ' ').replace(/\s+/g, ' ').trim();
  if ([...title].length < TITLE_LENGTH.min || [...title].length > TITLE_LENGTH.max) return undefined;
  if (/https?:|www\.|\.(com|net|org|io|ly|me|xyz|ru|tk)\b|@/i.test(title)) return undefined;
  return title;
}

// GET /api/community?topic=&q=&sort=&from=: the newest circuits first, or the most built, a page
// at a time.
export interface Posted {
  name: string;
  title: string;
  topics: Topic[];
  // When it was posted, as an ISO time.
  posted: string;
  code: string;
  // How many said it works once they built it.
  built: number;
}
export const SORTS = ['new', 'built'] as const;
export type Sort = (typeof SORTS)[number];

// POST /api/community/mark: a circuit someone built and found working, or one that should not be
// on the community page. Unknown when it is not on the page.
// With undo, takes back the one this network made today: not-marked when it made none.
export interface MarkRequest {
  code: string;
  mark: 'built' | 'report';
  undo?: boolean;
}
export type MarkAnswer = { built: number } | { reported: true } | { undone: true } | { error: 'unknown' | 'broken' | 'limit' | 'not-marked' | 'off' | 'bad-request' };
// The first page also says how many circuits are on the page in all, and about each topic.
export interface Counts {
  all: number;
  topics: Record<Topic, number>;
}
export type CommunityAnswer = { circuits: Posted[]; more: boolean; counts?: Counts } | { error: 'off' };
