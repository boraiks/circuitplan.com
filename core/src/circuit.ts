// The circuit format: what the Check screen hands to the placer.
// A circuit is parts plus nets. A net is a set of pins that are electrically one node.
// Pins are written "REF.PIN", for example "R1.1", "C1.+" or "U1.VCC".

export const CIRCUIT_FORMAT = 'circuitplan/circuit@0';

export type PartKind =
  | 'resistor'
  | 'capacitor'
  | 'capacitor-polarized'
  | 'led'
  | 'diode'
  | 'ic';

export interface Part {
  ref: string;
  kind: PartKind;
  // Resistance or capacitance as written on the schematic ("4k7", "10u"). Colour for LEDs.
  value?: string;
  // Catalog id for parts whose pins come from the verified catalog (ICs, transistors).
  part?: string;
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
}

// A connection the reader was not sure about (for example, two reads disagreed).
// The Check screen asks the student to keep or remove it before going on.
export interface Doubt {
  pins: [string, string];
  note: string;
  // The pins that leave the net if the student removes this connection. Without it, the
  // pins on the far side of the drawn wire leave.
  away?: string[];
}

export interface Circuit {
  format: typeof CIRCUIT_FORMAT;
  title: string;
  supplies: Supply[];
  parts: Part[];
  nets: Net[];
  layout?: SchematicLayout;
  doubts?: Doubt[];
}

// Pins of generic parts. These are terminal names, not package pin numbers:
// where each terminal goes on the board is decided by the placer.
// Pins of catalog parts (ICs) only ever come from the verified catalog.
export const GENERIC_PINS: Partial<Record<PartKind, readonly string[]>> = {
  resistor: ['1', '2'],
  capacitor: ['1', '2'],
  'capacitor-polarized': ['+', '-'],
  led: ['A', 'K'],
  diode: ['A', 'K'],
};

export interface PinRef {
  ref: string;
  pin: string;
}

export function parsePinRef(text: string): PinRef | undefined {
  const dot = text.indexOf('.');
  if (dot <= 0 || dot === text.length - 1) return undefined;
  return { ref: text.slice(0, dot), pin: text.slice(dot + 1) };
}
