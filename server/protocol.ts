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
export interface LinkRequest {
  code: string;
}

export type LinkAnswer = { name: string } | { error: 'broken' | 'too-big' | 'limit' | 'off' | 'bad-request' };
