// Who reads the photo. A reader sends the prepared image to a vision model with
// READING_PROMPT and READING_SCHEMA (core/src/reading-prompt.ts) and returns the model's
// raw answer; checkReading() then checks it against the verified catalog. Any provider fits
// behind this one method. There are two: a cheap first reader, and a stronger second reader
// that core/src/read-flow.ts only calls when the first read left something unclear, to
// compare the two.

import firstReading from '../../../fixtures/readings/ne555-blinker.json';
import secondReading from '../../../fixtures/readings/ne555-blinker-second.json';
import type { PreparedImage } from './image.ts';

export interface SchematicReader {
  // True while no real model is connected: the app then says plainly that the result is
  // the example circuit, not the student's photo.
  readonly demo: boolean;
  read(image: PreparedImage, signal: AbortSignal): Promise<unknown>;
}

const wait = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => {
      clearTimeout(timer);
      reject(new DOMException('Reading was cancelled.', 'AbortError'));
    });
  });

// No model is connected yet. The demo readers walk through the whole flow with fixed
// answers: they ignore the photo and return what two models might read off the NE555
// example. The first is unsure of one wire, so the second read happens; the second is sure
// of everything but misses the wire to pin 7, so the comparison has one wire to ask about.
const demo = (answer: unknown, ms: number): SchematicReader => ({
  demo: true,
  async read(_image, signal) {
    await wait(ms, signal);
    return structuredClone(answer);
  },
});

export const readers: { first: SchematicReader; second?: SchematicReader } = {
  first: demo(firstReading, 2200),
  second: demo(secondReading, 1800),
};
