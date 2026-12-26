// All that the Connect screen itself says. A button is one or two plain words, anything else one short
// sentence (web/test/connect.test.ts). What the wires, the problems and the questions say is in core.

export const SAYS = {
  prompt: 'Pick your parts. We show the wires.',
  empty: 'Pick a board and a module.',
  noModule: 'Now pick a module.',
  noBoard: 'Connect needs a board, such as an Uno.',
  oneBoard: 'Connect takes one board only.',
  canMove: 'More fits if some wires move.',
  notYet: "We can't pick its pins yet.",
  finish: 'Check each wire against the labels on your parts.',
  noOther: 'No other pin can do this.',
  battery: 'Motors need their own battery.',
  servoBattery: 'Servos need their own battery.',
  oneServo: 'It runs the servo.',
  supply: 'This motor needs a 5 V supply of its own.',
  unsaved: "The picture couldn't be made.",
  copyFailed: 'Select the lines and copy them.',
} as const;
export const HEADINGS = {
  title: 'What do you have?',
  board: 'Your board',
  modules: 'Your modules',
  added: 'You also need',
  jumpers: 'Jumper wires',
  code: 'Pins for your code',
  move: 'Move to another pin',
  which: 'Which one?',
  loose: 'Not connected',
  wires: 'Your wires',
} as const;
export const BUTTONS = {
  add: 'Add',
  build: 'Build',
  check: 'Check',
  copy: 'Copy',
  copied: 'Copied',
  over: 'Start over',
  try: 'Try one',
  uno: 'Add Uno',
  draw: 'Draw it',
  move: 'Move wires',
  change: 'Change',
  answer: 'Answer',
  picture: 'Picture',
  all: 'Show all',
  show: 'Show wires',
  edit: 'Edit parts',
  back: 'Back',
  other: 'Other',
  connect: 'Connect it',
  start: 'Connect modules',
  again: 'Connect again',
} as const;
export const PLACEHOLDER = 'Uno, HC-SR04, servo...';

export const unknownSaid = (word: string): string => `We don't know "${word.slice(0, 30)}" yet.`;
export const notModuleSaid = (word: string): string => `Connect wires modules only, not "${word.slice(0, 30)}".`;
export const resistorsSaid = (values: string[]): string => (values.length === 2 ? `You need two resistors: ${values[0]} and ${values[1]}.` : `You need ${values.length} resistors: ${values.join(', ')}.`);
export const jumpersSaid = (count: number): string => `You need ${count} female-to-male ${count === 1 ? 'wire' : 'wires'}.`;
export const addedSaid = (name: string, wires: number): string => (wires ? `${name} added, ${wires} ${wires === 1 ? 'wire' : 'wires'}.` : `${name} added.`);
export const removedSaid = (name: string): string => `${name} removed.`;
// Of a motor, whose wires go to its driver.
export const goesToSaid = (name: string): string => `It goes to the ${name}, not to the board.`;
export const showsSaid = (name: string): string => `Only the wires of ${name} are shown.`;
// "Arduino Uno" and "3 modules".
export const partsSaid = (board: string | undefined, count: number): string[] => [board ?? '', count ? `${count} ${count === 1 ? 'module' : 'modules'}` : ''].filter(Boolean);
