import type { Circuit } from '../../../core/src/circuit.ts';

// What Connect makes of the two parts How it works picks, an Arduino Uno and an HC-SR04, kept here so
// that the start page needn't load Connect for it. web/test/how-build.test.ts checks that it is the same.
export const moduleCircuit: Circuit = {
  format: 'circuitplan/circuit@0',
  title: 'Arduino Uno with HC-SR04',
  supplies: [],
  parts: [
    { ref: 'U1', kind: 'ic', part: 'ARDUINO-UNO' },
    { ref: 'U2', kind: 'ic', part: 'HC-SR04' },
  ],
  nets: [
    { name: 'GND', pins: ['U1.GND', 'U2.GND'] },
    { name: '5V', pins: ['U1.5V', 'U2.VCC'] },
    { name: 'U2_Trig', pins: ['U2.Trig', 'U1.D7'] },
    { name: 'U2_Echo', pins: ['U2.Echo', 'U1.D8'] },
  ],
  layout: { parts: { U1: { x: 200, y: 340 }, U2: { x: 640, y: 120 } } },
};
