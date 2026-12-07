// Who reads the photo. A reader gets the prepared picture and gives back a model's raw answer;
// checkReading() then checks it against the verified catalog. Any provider fits behind this one
// method. Two cheap looks are made at once, and a closer one that core/src/read-flow.ts only asks
// for when those differ or left something unclear.
//
// The site's own reader is on the server (server/read.ts), where the key is. Where there is no
// server, or no key, the demo stands in for it.

import firstReading from '../../../fixtures/readings/ne555-blinker.json';
import secondReading from '../../../fixtures/readings/ne555-blinker-second.json';
import type { Look, ReadAnswer, ReadError, ReadRequest, ReadStatus } from '../../../server/protocol.ts';
import { forReading } from './image.ts';
import type { PreparedImage } from './image.ts';

export interface SchematicReader {
  // True while no real model is connected: the app then says plainly that the result is
  // the example circuit, not the student's photo.
  readonly demo: boolean;
  read(image: PreparedImage, signal: AbortSignal): Promise<unknown>;
}

export interface Readers {
  // A quick look at which way the page lies, before it is read.
  orient?: SchematicReader;
  first: SchematicReader;
  twin?: SchematicReader;
  second?: SchematicReader;
  // A photo can be given, to make reading better.
  keep?: boolean;
}

export class ReadFailed extends Error {
  readonly why: ReadError;
  constructor(why: ReadError) {
    super(why);
    this.why = why;
  }
}

const wait = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => {
      clearTimeout(timer);
      reject(new DOMException('Reading was cancelled.', 'AbortError'));
    });
  });

// The demo readers walk through the whole flow with fixed answers: they ignore the photo and
// return what two models might read off the NE555 example. The first is unsure of one wire, so
// the second read happens; the second is sure of everything but misses the wire to pin 7, so
// the comparison has one wire to ask about.
const demo = (answer: unknown, ms: number): SchematicReader => ({
  demo: true,
  async read(_image, signal) {
    await wait(ms, signal);
    return structuredClone(answer);
  },
});

const DEMO: Readers = { first: demo(firstReading, 2200), second: demo(secondReading, 1800) };

const base64 = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const file = new FileReader();
    file.onload = () => resolve(String(file.result).replace(/^data:[^,]*,/, ''));
    file.onerror = () => reject(file.error);
    file.readAsDataURL(blob);
  });

const API = '/api/read';

const builtIn = (look: Look): SchematicReader => ({
  demo: false,
  async read(image, signal) {
    const body: ReadRequest = { image: await base64(await forReading(image)), look };
    const response = await fetch(API, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal });
    let answer: ReadAnswer;
    try {
      answer = await response.json();
    } catch (e) {
      if ((e as Error).name === 'AbortError') throw e;
      throw new ReadFailed('failed');
    }
    if ('error' in answer) throw new ReadFailed(answer.error);
    if (!response.ok) throw new ReadFailed('failed');
    return answer.reading;
  },
});

const BUILT_IN: Readers = { orient: builtIn(0), first: builtIn(1), twin: builtIn(2), second: builtIn(3) };

async function find(): Promise<Readers> {
  try {
    const response = await fetch(API, { signal: AbortSignal.timeout(5000) });
    const status: ReadStatus = await response.json();
    return response.ok && status.ready === true ? { ...BUILT_IN, keep: status.keep === true } : DEMO;
  } catch {
    // No server, or no connection just now: ask again next time.
    found = undefined;
    return DEMO;
  }
}

// Asked once, as the page opens, so that the answer is there by the time a photo is.
let found: Promise<Readers> | undefined;
export const findReaders = () => (found ??= find());
