// The ready circuits on the start page, easiest first, by their file in fixtures/circuits. Each also
// has a page of its own (web/build-pages.ts).
export const EXAMPLES: { name: string; file: string }[] = [
  { name: 'First light', file: 'first-light' },
  { name: 'LED blinker', file: 'ne555-blinker' },
  { name: 'Two-LED flasher', file: 'two-led-flasher' },
  { name: 'Arduino blink', file: 'arduino-blink' },
];

// Circuits with one mistake each, by their file in fixtures/mistakes: linked from the schematic
// checker page (web/build-pages.ts), each opening straight to what was found.
export const MISTAKES: { name: string; file: string }[] = [
  { name: 'LED, no resistor', file: 'led-no-resistor' },
  { name: '555, no ground', file: 'ne555-no-ground' },
];
