// The circuits behind "Try the example" and the start page's buttons. Apart from the catalog
// (data.ts), so that the start page can show them before it has loaded.

import type { Circuit } from '../../core/src/circuit.ts';
import { EXAMPLES } from './examples.ts';
import arduinoBlink from '../../fixtures/circuits/arduino-blink.json';
import blinker from '../../fixtures/circuits/ne555-blinker.json';
import firstLight from '../../fixtures/circuits/first-light.json';
import flasher from '../../fixtures/circuits/two-led-flasher.json';
import ledNoResistor from '../../fixtures/mistakes/led-no-resistor.json';
import timerNoGround from '../../fixtures/mistakes/ne555-no-ground.json';

// JSON imports widen tuples to arrays; the fixture itself is checked by the core tests.
export const sampleCircuit = blinker as unknown as Circuit;

// Ready circuits on the start page, easiest first, and last one on a board beside the breadboard:
// an Arduino Uno, the board most labs start with, with the LED of its Blink sketch.
export interface Example {
  name: string;
  circuit: Circuit;
}
const exampleCircuits: Record<string, unknown> = { 'first-light': firstLight, 'ne555-blinker': blinker, 'two-led-flasher': flasher, 'arduino-blink': arduinoBlink };
export const examples: Example[] = EXAMPLES.map((e) => ({ name: e.name, circuit: exampleCircuits[e.file] as Circuit }));

// Circuits with one mistake each, on the checker page: to see what a finding looks like. They have
// no page of their own, and are never offered to build.
export const mistakes: Example[] = [
  { name: 'LED, no resistor', circuit: ledNoResistor as unknown as Circuit },
  { name: '555, no ground', circuit: timerNoGround as unknown as Circuit },
];
