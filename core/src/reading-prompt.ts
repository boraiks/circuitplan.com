// What any vision model is asked, and the JSON shape it must answer in. Kept apart from
// the provider so the same request works with whichever model reads the photo; the answer
// always goes through checkReading() before the student sees it.

import type { Side } from './reading.ts';

export const READING_PROMPT = `You are reading a photo or screenshot of a hand-drawn or printed electronics lab schematic.
Report only what is printed on it. Never add parts, values, pin numbers or wires that are not drawn.

Parts
- ref: the reference as printed (R1, C2, D1, U1). If a part has no reference, make one up in that style.
- kind: resistor, capacitor (non-polarized), capacitor-polarized (electrolytic, a + mark or a curved plate), led, diode, ic.
- value: exactly as printed ("4k7", "10uF", "100n", "470"). For an LED, its colour if printed. Leave it out if none is printed.
- partNumber: chips only, exactly as printed ("NE555", "LM741").
- x, y: the centre of the symbol. Each runs from 0 (left, top) to 1000 (right, bottom), whatever the image's proportions.
- rotation: 0 if the symbol is drawn left to right, 90 if top to bottom. For polarized parts, where the + or anode end is:
  0 left, 90 top, 180 right, 270 bottom.
- sides: chips only, the pins drawn on each side of the symbol, top to bottom and left to right. Use the printed pin
  numbers, or the labels if there are no numbers.
- unsure: true if the value or part number is hard to make out.

Wires (nets)
- One entry per electrical node: every pin joined by lines, dots or the same net label belongs to one entry.
- Each pin: the part ref, and for chips the pin number printed by the lead and/or the label inside the symbol.
  For polarized parts label the leg "+"/"-" or "A"/"K" from the printed mark or the shape of the symbol (the triangle of a
  diode or LED points from A to K). For other two-legged parts the ref is enough. Never work out a chip pin number from
  your own knowledge of the chip: give only what is printed.
- label: the net label if one is printed (VCC, GND, OUT).
- unsure: true on a pin whose connection you cannot make out clearly.

Supplies
- Every supply or battery symbol, with the net label it powers and its voltage (GND is 0).

If something is unreadable, mark it unsure rather than guessing.`;

const SIDES: Side[] = ['left', 'right', 'top', 'bottom'];

// JSON Schema for structured output. Plain draft-07 features only, so it is accepted by the
// common providers' "respond in this schema" modes.
export const READING_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['parts', 'nets', 'supplies'],
  properties: {
    title: { type: 'string' },
    parts: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['ref', 'kind', 'x', 'y'],
        properties: {
          ref: { type: 'string' },
          kind: { type: 'string', enum: ['resistor', 'capacitor', 'capacitor-polarized', 'led', 'diode', 'ic'] },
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
