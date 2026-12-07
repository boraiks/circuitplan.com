// The ready circuits on the start page, easiest first, by their file in fixtures/circuits. Each also
// has a page of its own (web/build-pages.ts).
export const EXAMPLES: { name: string; file: string }[] = [
  { name: 'First light', file: 'first-light' },
  { name: 'LED blinker', file: 'ne555-blinker' },
  { name: 'Two-LED flasher', file: 'two-led-flasher' },
  { name: 'Arduino blink', file: 'arduino-blink' },
];
