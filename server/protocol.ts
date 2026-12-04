// What the site and the reader say to each other at /api/read.
//
// GET asks if the reader is on. POST sends a picture and gets a reading, which the site then
// checks against the catalog like any other answer.

export interface ReadStatus {
  ready: boolean;
}

export interface ReadRequest {
  // A JPEG, in base64.
  image: string;
  look: Look;
}

// 1 and 2 are the two cheap looks made at once. 3 is the closer look when those two differ.
export type Look = 1 | 2 | 3;

// off: no key, or the provider won't take it (no credit left, say). limit: today's money is spent.
// busy: the provider is too busy. unreadable: it looked, and gave no reading.
export type ReadError = 'off' | 'limit' | 'busy' | 'unreadable' | 'bad-request' | 'failed';

export type ReadAnswer = { reading: unknown } | { error: ReadError };
