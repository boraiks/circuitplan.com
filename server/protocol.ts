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
  // 2 is the second look at a picture the first look left unclear.
  look: 1 | 2;
}

// off: no key, or the provider won't take it (no credit left, say). limit: today's reads are used up.
// busy: the provider is too busy. unreadable: it looked, and gave no reading.
export type ReadError = 'off' | 'limit' | 'busy' | 'unreadable' | 'bad-request' | 'failed';

export type ReadAnswer = { reading: unknown } | { error: ReadError };
