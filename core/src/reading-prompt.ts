// What any vision model is asked, and the JSON shape it must answer in. Kept apart from
// the provider so the same request works with whichever model reads the photo; the answer
// always goes through checkReading() before the student sees it.

import { GATES } from './catalog.ts';
import { PART_KINDS } from './circuit.ts';
import { DRAWN } from './devices.ts';
import type { Side } from './reading.ts';

export const READING_PROMPT = `You are reading a photo or screenshot of a hand-drawn or printed electronics lab schematic.
Report only what is printed on it. Never add parts, values, pin numbers or wires that are not drawn.

Which way is up
- turn: if the page lies turned in the picture (its writing and part labels run sideways or upside down), how far the
  picture must be turned clockwise for the page to stand upright: 90, 180 or 270. Leave turn out when the page is upright.

Parts
- ref: the reference as printed (R1, C2, D1, U1). If a part has no reference, make one up in that style (G1, G2 for
  gates).
- kind: resistor, capacitor (non-polarized), capacitor-polarized (electrolytic: a + mark, a curved plate, or one plate drawn as a filled or hatched block), inductor, led (a diode with arrows pointing out), diode, zener,
  photoresistor (LDR), thermistor, diac (two diodes or triangles facing opposite ways with no gate), photodiode (a diode with arrows
  pointing in), phototransistor (a transistor with arrows pointing in, often with no base lead), microphone, battery (a cell or battery: a long
  and a short plate, or several pairs of them), lamp (a circle with an X in it, or a bulb), transistor (BJT), mosfet, jfet, scr (thyristor: a diode with a gate), triac (two thyristors back to back with one gate),
  put (programmable unijunction: a thyristor with its gate by the anode), ujt (unijunction: a bar with a slanted emitter arrow), potentiometer, button (push
  button), switch (slide or toggle switch), relay (a coil and the contacts it moves), display (7-segment), buzzer, speaker (also a box labelled speaker in any language), connector (a jack, socket, header or
  terminal block: where wires leave the board), ic (a chip
  drawn as a box, also a voltage regulator, a sensor, a DIP switch drawn as a box, or a microcontroller board such as an
  Arduino), gate (one logic gate, one op-amp
  or one comparator drawn as its own symbol). An instrument drawn beside the circuit (a music player, a signal generator,
  an oscilloscope) is not a part: it is a mark on the wire it connects to.
- gate: gates only, from the shape of the symbol: and, or, not, nand, nor, xor, xnor, buffer, opamp (any triangle with a + and a -
  input). A small circle at the output makes and into nand, or into nor, xor into xnor, buffer into not. Keep the letter in
  references like U1A and U1B.
- polarity: transistor: npn if the arrow points away from the base, pnp if it points to it. mosfet and jfet: n or p. A circle at the
  gate of a mosfet makes it p.
- value: exactly as printed ("4k7", "10uF", "100n", "1mH", "470"). For an LED, its colour if printed. For a battery or a lamp, its
  voltage if printed ("9V", "1.5V"). Leave it out if none is printed.
- partNumber: chips, gates, transistors, FETs, SCRs, relays, displays and boards, exactly as printed ("NE555", "LM741", "2N3904", "common anode",
  "Arduino Nano").
- x, y: the centre of the symbol. Each runs from 0 (left, top) to 1000 (right, bottom), whatever the image's proportions.
- rotation: 0 if the symbol lies flat, 90 if it stands upright. For polarized parts, where the + or anode end is (the collector of a phototransistor):
  0 left, 90 top, 180 right, 270 bottom. For gates, the side the inputs are on, in the same way.
- sides: chips only, the pins drawn on each side of the symbol, top to bottom and left to right. Use the printed pin
  numbers, or the labels if there are no numbers.
- unsure: true if the value or part number is hard to make out.

Wires (nets)
- One entry per electrical node: every pin joined by lines or by the same net label belongs to one entry.
- Lines that cross are not joined unless there is a dot where they cross: without a dot (or where one line hops over the
  other) they are two wires and two entries. A dot, or a T where one line ends on another, joins them.
- Each pin: the part ref, and for chips the pin number printed by the lead and/or the label inside the symbol.
  For polarized parts label the leg "+"/"-" or "A"/"K" from the printed mark or the shape of the symbol (the triangle of a
  diode, LED or photodiode points from A to K). A polarized capacitor with no + printed: "-" at the curved or filled
  plate, "+" at the other. Phototransistor: "C" and "E" (the arrow is on E). Microphone: "+" and "-". Battery: "+" at
  the long plate, "-" at the short one. For other two-legged parts the ref is enough. Never work out a chip pin number from
  your own knowledge of the chip: give only what is printed.
  For a gate label each end "in" or "out", for an op-amp "+", "-" or "out" and its supply ends "V+" or "V-" (the
  higher and the lower voltage), and add the pin number if one is printed. Leave out pins with no wire. If
  both inputs of a gate are on one wire, list that gate twice on it.
  Keep a line over a name as a mark at its end (CLR'). Transistor: "B", "C", "E". FET: "G", "D", "S". Switch with three ends:
  "COM" for the one the lever starts at, nothing for the others. Potentiometer: "W" for the arrow, nothing for the two ends. Display: the segment ("a" to "g",
  "dp") or "COM". Buzzer: "+" and "-". SCR and PUT: "A", "K", "G". Triac: "MT1", "MT2", "G". UJT: "E", "B1", "B2". Connector: the pin number, or the name printed at the pin (T, R, S on a jack). Relay: "COIL" for both ends of the coil, and for each switch "COM" for the
  contact that moves, "NC" for the one it rests on and "NO" for the other; for a second switch "COM2", "NC2", "NO2". Speaker: the ref
  is enough. Add the pin number if one is printed.
- Also give a node with a single pin when its wire ends at a name (A, B, OUT).
- label: the net label if one is printed, or the name its wire ends at (VCC, +9V, A, OUT). For a ground symbol, GND.
- marks: names of signal generators, probes, meters and players drawn on this wire ("ripple source", "Vout probe", "music player").
- crossings: in a hand drawing, where you cannot tell whether two lines are joined (a faint or smudged dot where they
  cross, a line that stops just short of another or runs just past it), do not guess. Give the two wires as separate
  entries and put the same name ("X1", "X2") in the crossings of both. Leave crossings out wherever it is clear.
- unsure: true on a pin whose connection you cannot make out clearly.

Supplies
- Every supply symbol (a bar, an arrow or a circle with a voltage), with the net label it powers and its voltage (GND is 0).
  A battery is a part, not a supply.
  In simulators this can be an arrow or tag at a pin with a name and a value ("U1(V+) VALUE=12").
  A source without a printed voltage, or one that is not DC, is a mark on its wire instead.

Leave out graphs, tables, formulas and measured values. If the picture holds several circuits, read all of them. Ground
and each supply are one node in the whole picture; any other name printed in two circuits that share no wire is two nodes.

If something is unreadable, mark it unsure rather than guessing. If the picture shows no electronics schematic at all (a
photo of an object, a person, a page with no circuit), answer with "schematic": false and empty parts, nets and supplies.`;

const SIDES: Side[] = ['left', 'right', 'top', 'bottom'];

// JSON Schema for structured output. Plain draft-07 features only, so it is accepted by the
// common providers' "respond in this schema" modes.
export const READING_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['parts', 'nets', 'supplies'],
  properties: {
    title: { type: 'string' },
    schematic: { type: 'boolean' },
    turn: { type: 'integer', enum: [90, 180, 270] },
    parts: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['ref', 'kind', 'x', 'y'],
        properties: {
          ref: { type: 'string' },
          kind: { type: 'string', enum: [...PART_KINDS, ...DRAWN, 'gate', 'connector'] },
          gate: { type: 'string', enum: GATES },
          polarity: { type: 'string', enum: ['npn', 'pnp', 'n', 'p'] },
          value: { type: 'string' },
          partNumber: { type: 'string' },
          x: { type: 'number', minimum: 0, maximum: 1000 },
          y: { type: 'number', minimum: 0, maximum: 1000 },
          rotation: { type: 'integer', enum: [0, 90, 180, 270] },
          sides: {
            type: 'object',
            additionalProperties: false,
            properties: Object.fromEntries(SIDES.map((s) => [s, { type: 'array', items: { type: 'string' } }])),
          },
          unsure: { type: 'boolean' },
        },
      },
    },
    nets: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['pins'],
        properties: {
          label: { type: 'string' },
          marks: { type: 'array', items: { type: 'string' } },
          crossings: { type: 'array', items: { type: 'string' } },
          pins: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['ref'],
              properties: {
                ref: { type: 'string' },
                number: { type: 'integer', minimum: 1 },
                label: { type: 'string' },
                unsure: { type: 'boolean' },
              },
            },
          },
        },
      },
    },
    supplies: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['label', 'volts'],
        properties: {
          label: { type: 'string' },
          volts: { type: 'number' },
        },
      },
    },
  },
} as const;

// The quick look before the reading: only which way the page lies, so that a turned page is read
// upright from the start.
export const TURN_PROMPT = `You are shown a photo or screenshot that may hold an electronics schematic. Say only which way the page lies.

turn: how far the picture must be turned clockwise for the page to stand upright, so that its writing (part names,
values, labels) reads normally: 0, 90, 180 or 270. Go by the writing, not by the shape of the circuit. Where the
writing runs more than one way, go by most of it. Where there is no writing to go by, or no page, answer 0.`;

export const TURN_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['turn'],
  properties: { turn: { type: 'integer', enum: [0, 90, 180, 270] } },
} as const;
