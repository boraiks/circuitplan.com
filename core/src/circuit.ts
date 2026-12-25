// The circuit format: what the Check screen hands to the placer.
// A circuit is parts plus nets. A net is a set of pins that are electrically one node.
// Pins are written "REF.PIN", for example "R1.1", "C1.+" or "U1.VCC".

import type { Gate } from './catalog.ts';
import type { DeviceSymbol } from './devices.ts';

export const CIRCUIT_FORMAT = 'circuitplan/circuit@0';

export const PART_KINDS = ['resistor', 'capacitor', 'capacitor-polarized', 'inductor', 'led', 'diode', 'zener', 'photoresistor', 'thermistor', 'diac', 'photodiode', 'phototransistor', 'microphone', 'battery', 'lamp', 'ic'] as const;
export type PartKind = (typeof PART_KINDS)[number];

export interface Part {
  ref: string;
  kind: PartKind;
  // Resistance, capacitance or inductance as written on the schematic ("4k7", "10u"). Colour for
  // LEDs.
  value?: string;
  // Catalog id for parts whose pins come from the verified catalog: kind "ic" is every one of
  // them, chips as well as transistors, buttons and displays.
  part?: string;
  // Which labels are on the student's board, where the student is asked (asksLabels): the id
  // of a set in the catalog, or "other" (ask-labels.ts). None until the student has said so.
  labels?: string;
  // Where the jumpers of a module are, by the ids of its catalog entry: { "5v-en": "on" }. Only what the
  // student was asked (ask-jumpers.ts).
  jumpers?: Record<string, string>;
}

export interface Net {
  name: string;
  pins: string[];
}

export interface Supply {
  net: string;
  volts: number;
}

// Where each part sat in the source image, so the Check screen can redraw the schematic
// with the same layout the student is looking at. Coordinates are in schematic units
// (one grid step = 10); rot turns the part clockwise. For chips, `sides` lists which pins
// were drawn on which side of the symbol, in order.
export interface SchematicLayout {
  parts: Record<string, { x: number; y: number; rot?: 0 | 90 | 180 | 270 }>;
  sides?: Record<string, Partial<Record<'left' | 'right' | 'top' | 'bottom', string[]>>>;
  // Parts with a symbol of their own (a transistor, a button).
  symbols?: Record<string, DeviceSymbol>;
  // Chips drawn one gate, op-amp or flip-flop at a time: where each piece sat. A piece drawn as a
  // box, such as a flip-flop, has no gate.
  units?: Record<string, { unit: number; gate?: Gate; x: number; y: number; rot?: 0 | 90 | 180 | 270 }[]>;
  // Where the student moved the box with the rest of such a chip's pins.
  power?: Record<string, { x: number; y: number }>;
  // Roughly where each part was in the photo, 0 to 1000 across and down. One place for each
  // piece, in the order of `units`. Says where to look, and which part of one read is which
  // part of another.
  seen?: Record<string, { x: number; y: number }[]>;
  // How a place in the photo, as in `seen`, was turned into schematic units: x * scale.x + 100
  // across and y * scale.y + 100 down, before parts were moved apart. Tells the drawing where each
  // part sat in the photo whichever part has been moved since.
  scale?: { x: number; y: number };
  // Laid out from a schematic file (fileLayout in reading.ts): its parts are where the sheet has them,
  // exactly, so the drawing doesn't line them up as it does the places read off a photo.
  sheet?: true;
}

// A connection the reader was not sure about (for example, two reads disagreed).
// The Check screen asks the student to keep or remove it before going on.
export interface Doubt {
  pins: [string, string];
  note: string;
  // Not a connection but a part the reads saw the other way round: pins are its two legs.
  // Keeping it leaves it as shown; the other answer turns it round, each leg onto the other's wire.
  turn?: true;
  // The pins that leave the net if the student removes this connection. Without it, the
  // pins on the far side of the drawn wire leave.
  away?: string[];
  // Not a connection but a part with three legs the reads put on different wires: pins are two of
  // its legs. Each choice says in words where its legs go, and which leg each leg shown becomes
  // ({ C: 'E', E: 'C' }, as moveLegs() takes it); the first is the part as shown.
  legs?: { label: string; take: Record<string, string> }[];
}

// The most that is safe to touch, by IEC 62368-1 (energy source class 1, ES1): 60 V DC, or 30 V AC
// (rms, 42.4 V at its peak).
export const SAFE_VOLTS = { dc: 60, ac: 30 };
// Mains, or a voltage too high to touch, and the words on the schematic that say so ("230V AC").
export interface Power {
  is: 'mains' | 'high';
  words: string;
}

export interface Circuit {
  format: typeof CIRCUIT_FORMAT;
  title: string;
  supplies: Supply[];
  parts: Part[];
  nets: Net[];
  // Names printed at wires (A, VIN, OUT) and a pin on that wire.
  terminals?: { name: string; pin: string }[];
  // Legs the student says have no wire on the schematic either ("R5.2"): see leftOpen.
  open?: string[];
  layout?: SchematicLayout;
  doubts?: Doubt[];
  // What it runs from, where only the schematic said so and nothing above does: a note on a file's
  // sheet, a generator drawn in a photo (mains.ts).
  runsOn?: Power;
}

export const emptyCircuit = (title: string): Circuit => ({ format: CIRCUIT_FORMAT, title, supplies: [], parts: [], nets: [], layout: { parts: {} } });

// Pins of generic parts. These are terminal names, not package pin numbers:
// where each terminal goes on the board is decided by the placer.
// Pins of catalog parts (ICs) only ever come from the verified catalog.
export const GENERIC_PINS: Partial<Record<PartKind, readonly string[]>> = {
  resistor: ['1', '2'],
  capacitor: ['1', '2'],
  'capacitor-polarized': ['+', '-'],
  inductor: ['1', '2'],
  led: ['A', 'K'],
  diode: ['A', 'K'],
  zener: ['A', 'K'],
  photoresistor: ['1', '2'],
  thermistor: ['1', '2'],
  diac: ['1', '2'],
  photodiode: ['A', 'K'],
  phototransistor: ['C', 'E'],
  microphone: ['+', '-'],
  // A battery has a plus and a minus, but it stays off the breadboard: its leads go to the rails
  // (battery.ts).
  battery: ['+', '-'],
  lamp: ['1', '2'],
};

// Kinds that never go on the breadboard.
export const OFF_BOARD: ReadonlySet<PartKind> = new Set<PartKind>(['battery']);

// Either way round is the same.
export const SAME_ENDS: ReadonlySet<PartKind> = new Set<PartKind>(['resistor', 'capacitor', 'inductor', 'photoresistor', 'thermistor', 'diac', 'lamp']);

// The legs left open on purpose. Only a leg with no wire and no name, of a part whose other leg goes
// somewhere: one joined to nothing at all is not in the circuit. Never a battery's, which gives its
// voltage between two wires.
export function leftOpen(c: Circuit): Set<string> {
  if (!c.open?.length) return new Set();
  const said = new Set(c.open);
  return new Set(c.parts.flatMap((p) => mayStayOpen(c, p)).filter((pin) => said.has(pin)));
}
export function mayStayOpen(c: Circuit, part: Part): string[] {
  const legs = part.kind === 'battery' ? [] : (GENERIC_PINS[part.kind] ?? []).map((name) => `${part.ref}.${name}`);
  const free = legs.filter((pin) => !c.nets.some((n) => n.pins.includes(pin)) && !c.terminals?.some((t) => t.pin === pin));
  return free.length < legs.length ? free : [];
}

export interface PinRef {
  ref: string;
  pin: string;
}

export function parsePinRef(text: string): PinRef | undefined {
  const dot = text.indexOf('.');
  if (dot <= 0 || dot === text.length - 1) return undefined;
  return { ref: text.slice(0, dot), pin: text.slice(dot + 1) };
}
