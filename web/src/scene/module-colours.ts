// The colours of a module, for its 3D model (module.ts) and its small picture (build/PartIcon.tsx),
// which is shown before the 3D view has loaded.

import type { ModuleBoard, ModuleThing, Tone } from '../../../core/src/module-board.ts';

// Its board's top, and its edge.
export const BOARD_FACE: Record<NonNullable<ModuleBoard['colour']>, { top: string; edge: string }> = {
  blue: { top: '#1b63ab', edge: '#154d86' },
  green: { top: '#14784a', edge: '#105f3b' },
  red: { top: '#b32a2e', edge: '#8c2124' },
  black: { top: '#2a2d33', edge: '#1f2126' },
};
export const TONE: Record<Tone, string> = {
  dark: '#26282b',
  metal: '#c9cdd2',
  steel: '#8f959c',
  white: '#f1f1ec',
  milky: '#e5e8e9',
  clear: '#e4ecef',
  // As the blue of the trimmer that goes in the breadboard (device.ts), and the paler blue of a DHT11.
  blue: '#2a66c6',
  sky: '#4a9be0',
  orange: '#ee8420',
  yellow: '#e3b22c',
  tan: '#b59a6c',
  grey: '#5a6068',
  green: '#23935f',
  amber: '#f2c14e',
  brass: '#cfa347',
  red: '#e0423b',
};
// A battery and the holder it lies in, in 3D and in the small picture: the holder with its ribs and the signs moulded in it,
// the sleeve of a cell and the band at its plus end.
export const BATTERY = { holder: '#686e75', ribs: '#686e75', print: '#c9cdd2', sleeve: '#34373c', band: '#c8993c' };
const USUAL: Partial<Record<ModuleThing['shape'], Tone>> = { terminals: 'blue', socket: 'white', columns: 'yellow', servo: 'blue', gearmotor: 'yellow', stepper: 'metal', can: 'metal', mic: 'metal', basket: 'metal', dome: 'milky', fork: 'dark', ldr: 'tan', radio: 'green', crystal: 'metal', shaft: 'metal' };
// The colour of a wire of a part's own, by its name. One known by no colour is grey: a motor's two wires can
// have any.
const LEAD: Record<string, string> = { brown: '#7a4a24', red: '#d0342c', orange: '#ee8420', black: '#222428', white: '#e9e9e4', yellow: '#efc41f', blue: '#2f6fd6', pink: '#e58fae', green: '#2f9a55', grey: '#8d939a', purple: '#7f5fc4' };
// Those of a strip of LEDs and of a soil sensor's cable, as most photos show them. A step never says them: they differ.
Object.assign(LEAD, { '+5V': LEAD.red, DIN: LEAD.green, GND: LEAD.white, VCC: LEAD.red, AUOT: LEAD.yellow, AOUT: LEAD.yellow });
export const leadColour = (name: string): string => LEAD[name] ?? LEAD.grey;
export const toneOf = (t: ModuleThing): Tone => t.tone ?? USUAL[t.shape] ?? 'dark';
