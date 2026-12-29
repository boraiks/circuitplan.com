// The five tools of the MCP server (mcp.ts): what an AI client can ask of CircuitPlan. Nothing here
// guesses a pin. A catalog part only ever gets its pins from the verified catalog, a photo is read
// by the client's own model and checked here like any other reading, and every circuit goes through
// the same checks and the same placer as on the site.

import { askGround } from '../core/src/ask-ground.ts';
import { askJumpers } from '../core/src/ask-jumpers.ts';
import type { JumperAsk } from '../core/src/ask-jumpers.ts';
import { asInCatalog, askLabels, besidesAsked, labelsAsked, setsOf } from '../core/src/ask-labels.ts';
import type { LabelsAsk } from '../core/src/ask-labels.ts';
import { askPower } from '../core/src/ask-power.ts';
import type { PowerAsk, PowerChoice } from '../core/src/ask-power.ts';
import { groundToMinus } from '../core/src/battery.ts';
import { malePins } from '../core/src/beside.ts';
import { printedHole, printedRow } from '../core/src/board.ts';
import type { Hole, Lettering, Point, RowLetter } from '../core/src/board.ts';
import { asksLabels, checkedBy, createCatalog, labelOn, OTHER_LABELS, pinLabelled } from '../core/src/catalog.ts';
import type { Catalog, CatalogEntry } from '../core/src/catalog.ts';
import type { PinEnd } from '../core/src/module-board.ts';
import { electricalChecks } from '../core/src/checks.ts';
import type { CheckResult } from '../core/src/checks.ts';
import { CIRCUIT_FORMAT, mayStayOpen, PART_KINDS } from '../core/src/circuit.ts';
import type { Circuit, Doubt, PartKind, Power } from '../core/src/circuit.ts';
import { namesFor, namesOf } from '../core/src/called.ts';
import type { Names } from '../core/src/called.ts';
import { connect, pinBlock, rearrange } from '../core/src/connect.ts';
import type { ConnectAsk, ConnectResult } from '../core/src/connect.ts';
import { askCommon, askReversed, askUnusual, askVolts } from '../core/src/compare.ts';
import { voltsName } from '../core/src/edit.ts';
import { notChecked } from '../core/src/findings.ts';
import type { Unchecked } from '../core/src/findings.ts';
import { ImportError, importSchematic, LARGEST_FILE } from '../core/src/import.ts';
import { few, matchPart, text as cleaned } from '../core/src/naming.ts';
import { isModelFile, isNetlistFile } from '../core/src/spice.ts';
import { placeCircuit, PlacementError } from '../core/src/place.ts';
import type { Placement, SupplyLead } from '../core/src/place.ts';
import { READING_PROMPT, READING_SCHEMA } from '../core/src/reading-prompt.ts';
import { checkReading, ReadingError } from '../core/src/reading.ts';
import type { ReadingResult } from '../core/src/reading.ts';
import { toShareCode } from '../core/src/share.ts';
import { buildSteps, sheetName } from '../core/src/steps.ts';
import type { BuildStep, KitItem } from '../core/src/steps.ts';
import { supplyIssues, validateCircuit } from '../core/src/validate.ts';
import type { Issue } from '../core/src/validate.ts';
import { formatOhms, parseValue } from '../core/src/values.ts';
import { verifyPlacement } from '../core/src/verify.ts';

// --- the catalog ---

// The catalog's files as they are in the repository: one per part, and the basic parts.
export interface CatalogFiles {
  parts: unknown[];
  basics: unknown[];
}

// Where the built site keeps them as one file, for the worker, which has no files of its own to read.
export const CATALOG_FILE = 'mcp/catalog.json';

// A part without a catalog file of its own: any maker's resistor, LED and so on.
interface Basic {
  id: string;
  kind: PartKind;
  name: string;
  about: string;
  value?: string;
  legs: { pin: string; name: string; tell: string }[];
  source?: { maker: string; part: string; document: string; revision: string; url: string; page: number; reference: string };
}

export interface Library {
  catalog: Catalog;
  basics: Basic[];
}

// Only the parts the site itself may use: read off the datasheet twice.
export function libraryFrom(files: CatalogFiles): Library {
  return { catalog: createCatalog(files.parts, { minReviews: 2 }), basics: files.basics as Basic[] };
}

// --- what a client is told ---

const KINDS_IN_WORDS = `resistor, capacitor (non-polarized), capacitor-polarized (electrolytic, a + mark or a curved plate), inductor, led (a diode with arrows pointing out), diode, zener,
photoresistor (LDR), thermistor, diac, photodiode (a diode with arrows pointing in), phototransistor (two legs), microphone, battery, lamp, or ic. Every other part is kind "ic" with its
catalog id in "part": chips, op-amps, regulators, sensors, transistors, MOSFETs, JFETs, SCRs, triacs, potentiometers, buttons, switches, relays, 7-segment displays, buzzers,
speakers, boards such as an Arduino, and modules such as an HC-SR04.`;

const PINS_IN_WORDS = `Each pin is "REF.PIN".
- resistor, capacitor, inductor, photoresistor, thermistor, diac, lamp: "1" and "2" (either way round).
- capacitor-polarized and microphone: "+" and "-".
- battery: "+" and "-", with its voltage as value ("9V"). It stays off the breadboard: its leads clip onto the rails.
- led, diode, zener, photodiode: "A" and "K". The triangle of a diode, LED or photodiode points from A to K; an LED's longer leg is A.
- phototransistor: "C" and "E" (the arrow is on E).
- kind "ic": the pin names find_part gives for that part ("U1.TRIG", "Q1.B", "RV1.W"). Never work out a pin from your own knowledge of the part: when a schematic
  prints pin numbers, find_part says which name each number is.
- a module (family "module"): the labels printed on its board. They have no numbers, and their order differs from board to board: never tell the user where a pin is.
Leave out pins with no wire.`;

const CIRCUIT_IN_WORDS = `The circuit format ("circuitplan/circuit@0"):
- parts: one entry per part: ref as printed (R1, C2, D1, U1, Q1), kind, value, and for kind "ic" the catalog id in "part". Where find_part gives
  "labelSets", also "labels": the id of the set on the user's own board, or "other". Ask, never guess.
  kind is ${KINDS_IN_WORDS}
  value: resistors, capacitors and inductors need one, as printed ("4k7", "10u", "100n", "1m"). For an LED, its colour; for a zener, its voltage ("5V1").
- nets: one entry per electrical node, every pin joined by lines, dots or the same net label: { "name", "pins" }. ${PINS_IN_WORDS}
  Every net joins at least two pins, except the net of a supply.
- supplies: every bench supply, { "net", "volts" }, ground included as 0 V. Each one's net is in nets. A battery is a part (kind "battery"),
  not a supply: CircuitPlan works out the voltages it gives, and without a ground its minus is ground.
- open: legs the schematic leaves with no wire, once the user has said so: ["R5.2"]. For one leg of a two-legged part; without it that leg is an issue.
- runsOn: only where a note on the schematic, and nothing above, says it runs from mains or a voltage too high to touch (over 60 V DC or 30 V AC):
  {"is":"mains","words":"230V AC"} or {"is":"high","words":"100 V"}. Keep what import_schematic gave: the danger warning comes from it.
Example: {"format":"circuitplan/circuit@0","title":"First light","supplies":[{"net":"VCC","volts":5},{"net":"GND","volts":0}],"parts":[{"ref":"R1","kind":"resistor","value":"330"},{"ref":"D1","kind":"led","value":"green"}],"nets":[{"name":"VCC","pins":["R1.1"]},{"name":"LED","pins":["R1.2","D1.A"]},{"name":"GND","pins":["D1.K"]}]}
From a photo or screenshot of a schematic, don't write the circuit yourself: read it into import_schematic's "reading", and the catalog decides which pin each printed
number is.`;

const CIRCUIT_SCHEMA = {
  type: 'object',
  description: 'A circuit in CircuitPlan\'s format, "circuitplan/circuit@0".',
  required: ['parts', 'nets', 'supplies'],
  properties: {
    format: { type: 'string', enum: [CIRCUIT_FORMAT], description: 'Always "circuitplan/circuit@0". May be left out.' },
    title: { type: 'string', description: 'A short name for the circuit.' },
    supplies: {
      type: 'array',
      description: 'Every bench supply: the net it powers and its voltage. Ground is a supply of 0 V. A battery is a part of kind "battery" instead.',
      items: {
        type: 'object',
        required: ['net', 'volts'],
        properties: { net: { type: 'string', description: 'The name of a net in nets.' }, volts: { type: 'number' } },
      },
    },
    parts: {
      type: 'array',
      items: {
        type: 'object',
        required: ['ref', 'kind'],
        properties: {
          ref: { type: 'string', description: 'The reference as printed: R1, C2, D1, U1, Q1.' },
          kind: { type: 'string', enum: PART_KINDS, description: 'Kind "ic" is every part from the catalog: chips, transistors, regulators, potentiometers, buttons, switches, relays, displays, boards.' },
          value: { type: 'string', description: 'As printed ("4k7", "10u", "100n", "1m"). Resistors, capacitors and inductors need one. For an LED, its colour.' },
          part: { type: 'string', description: 'Kind "ic" only: the catalog id that find_part gives ("NE555P", "2N3904", "LM741CN"). Never made up.' },
            labels: { type: 'string', description: 'Only for a module that find_part gives "labelSets" for: the id of the set of labels printed on the user\'s own board, or "other" for none of them. Ask the user.' },
          jumpers: { type: 'object', additionalProperties: { type: 'string' }, description: 'Only where check_circuit asks where a jumper on this module is: the id of the jumper, and the answer of the user ({ "5v-en": "on" }).' },
        },
      },
    },
    nets: {
      type: 'array',
      description: 'One entry per electrical node.',
      items: {
        type: 'object',
        required: ['name', 'pins'],
        properties: {
          name: { type: 'string', description: 'The net label if one is printed (VCC, GND, OUT), else any name.' },
          pins: { type: 'array', items: { type: 'string' }, description: '"REF.PIN": "R1.1", "C1.+", "D1.A", "Q1.B", "U1.TRIG". For kind "ic", only the pin names find_part gives. A part with wires of its own, such as a servo, has the colours of its wires there; "end" says what else is no header pin: a screw terminal, a contact of a socket or a plug.' },
        },
      },
    },
    terminals: {
      type: 'array',
      description: 'Names printed at the end of a wire (VIN, A, OUT), each with a pin on that wire. Optional.',
      items: { type: 'object', required: ['name', 'pin'], properties: { name: { type: 'string' }, pin: { type: 'string' } } },
    },
    open: { type: 'array', items: { type: 'string' }, description: 'Legs the schematic leaves with no wire on purpose, as the user confirmed ("R5.2"). Optional.' },
    runsOn: {
      type: 'object',
      description: 'What it runs from, where only a note on the schematic says so: mains, or a voltage too high to touch. Keep it as import_schematic gave it. Optional.',
      required: ['is', 'words'],
      properties: { is: { type: 'string', enum: ['mains', 'high'] }, words: { type: 'string', description: 'The words on the schematic that say so: "230V AC".' } },
    },
    doubts: {
      type: 'array',
      description: 'What import_schematic was not sure about: a connection, which way round a part goes ("turn"), or where its legs go ("legs"). Settle each one, then leave it out: plan_breadboard takes no circuit with doubts.',
      items: {
        type: 'object',
        properties: {
          pins: { type: 'array', items: { type: 'string' } },
          note: { type: 'string' },
          away: { type: 'array', items: { type: 'string' } },
          turn: { type: 'boolean' },
          legs: { type: 'array', items: { type: 'object', properties: { label: { type: 'string' }, take: { type: 'object', additionalProperties: { type: 'string' } } } } },
        },
      },
    },
    layout: { type: 'object', description: 'Where each part sat on the schematic, as import_schematic gave it. Keep it as it came: circuitplan.com draws the schematic from it.' },
  },
} as const;

const HANDS_OFF = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;

export interface Tool {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations: Record<string, boolean>;
}

export const TOOLS: Tool[] = [
  {
    name: 'find_part',
    title: 'Find a part',
    description: `Look a part up in CircuitPlan's verified catalog, where every pinout was read from the maker's datasheet twice ("checkedBy" says whether by AI only or
by a person too). A module, a little board such as an HC-SR04, has no maker's datasheet: its pins are the labels printed on it, seen on real boards, and its voltages are from
the guide in "guide". Gives the catalog id to use as "part" in a circuit,
each pin's number and name, and the datasheet page the pinout comes from. Use it before putting any chip, transistor, regulator, potentiometer, button, switch, relay,
display or board into a circuit, and to find which pin name a number printed on a schematic is. A basic part (resistor, LED, diode, capacitor) gives the names of its legs.
A part that isn't found can't be built with CircuitPlan yet: say so, and never make up its pins.`,
    inputSchema: {
      type: 'object',
      required: ['query'],
      properties: {
        query: {
          type: 'string',
          description: 'A part number as printed ("NE555", "LM741", "2N3904", "7805", "Arduino Nano"), or words ("555 timer", "npn transistor", "op-amp", "led"). A value or colour in it ("10k resistor", "100uF capacitor", "red LED") is left out of the search: it goes into the circuit as the part\'s value.',
        },
        limit: { type: 'integer', minimum: 1, maximum: 20, description: 'How many parts at most. 5 if left out.' },
      },
    },
    annotations: HANDS_OFF,
  },
  {
    name: 'check_circuit',
    title: 'Check a circuit',
    description: `Check a circuit before anything is built, as circuitplan.com does: parts that aren't in the catalog, pins a part doesn't have, missing values, a pin on two nets,
a reversed LED or electrolytic capacitor, an LED without a resistor, a chip with no power or too much voltage, mains or a high voltage, and more. "issues" must be fixed
before plan_breadboard. "checks" are what the site's Check screen finds, dangers first: danger means it can damage a part or hurt someone, warning that something needs a look.
"unchecked" is what could not be checked. "questions", if any, are what only the user knows: which wire is ground, what a chip runs from, which labels are on their module, where a jumper is. Tell the user about all of them, in
the words given.

${CIRCUIT_IN_WORDS}`,
    inputSchema: { type: 'object', required: ['circuit'], properties: { circuit: CIRCUIT_SCHEMA } },
    annotations: HANDS_OFF,
  },
  {
    name: 'plan_breadboard',
    title: 'Plan the breadboard',
    description: `Lay a circuit out on a full-size solderless breadboard (830 holes). The same circuit always gives the same board, and a second, separate check goes over it: a
layout that fails it is never given. "checks" and "unchecked" are as in check_circuit. Gives the hole of
every leg and every wire ("straight" are those that go from part to part and take no hole), the build steps in order (parts list, rails, chips, parts and wires, a check before power, what the circuit should do and what to look at if it
doesn't), and a circuitplan.com link that opens the circuit, its check and the 3D build step by step. The circuit must have no issues and no doubts left in check_circuit;
it uses the same format.
Jumper wires unless "wires" is "flat": wires cut to length that lie on the board along its rows and columns, each step giving its length and shape ("lengths" says for
which board). The wires from a board beside the breadboard are jumper wires all the same. A circuit too crowded for flat wires comes with jumper wires only, and "note"
says so: tell the user. On many full-size boards each rail stops in the middle: a rail used on both sides of the middle gets a wire
from one half to the other, and its "note" in "wires" says so.
Breadboards are lettered two ways: held so that its numbers grow from left to right, a board has rows a to e above the center channel and f to j below it, or j to f
above and e to a below. Ask the user whether row a or row j is at the top, and give it as "lettering": every hole is named the way their board prints it, and "rows"
says which lettering was used.`,
    inputSchema: {
      type: 'object',
      required: ['circuit'],
      properties: {
        circuit: CIRCUIT_SCHEMA,
        wires: { type: 'string', enum: ['jumper', 'flat'], description: 'The wires the user builds with: "jumper" (the default), with a pin at each end, or "flat", cut to length.' },
        lettering: {
          type: 'string',
          enum: ['a-top', 'j-top'],
          description: 'Which row is at the top of the user\'s breadboard, held so that its numbers grow from left to right: "a-top" or "j-top". Left out, "a-top" is assumed, and "rows" says so.',
        },
      },
    },
    annotations: HANDS_OFF,
  },
  {
    name: 'import_schematic',
    title: 'Import a schematic',
    description: `Turn a schematic into a circuit for check_circuit and plan_breadboard. Give either a file, an LTspice .asc (with any .asy symbol files it uses), a KiCad
.kicad_sch or a SPICE netlist (.cir, .net, .sp, with any model files it uses), which is read without AI, or a "reading" of a photo or screenshot of a schematic that you
made yourself. Chips are matched to the verified catalog by the part number printed on them, and printed pin numbers become pin names there. What doesn't line up comes
back as notes, and what is unsure, a connection or which way round a part goes, as doubts.
To read a photo or screenshot, follow the rules in the description of "reading" exactly: report only what is printed, and never a pin number from your own knowledge of a
chip.`,
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'The file name, ending in .asc, .kicad_sch, or .cir, .net or .sp for a netlist.' },
        text: { type: 'string', description: 'The whole file, as text.' },
        symbols: {
          type: 'array',
          description: "LTspice only: the .asy symbol files the schematic uses, if they are not LTspice's own.",
          items: { type: 'object', required: ['name', 'text'], properties: { name: { type: 'string' }, text: { type: 'string' } } },
        },
        models: {
          type: 'array',
          description: "Netlists only: the model files (.lib, .sub, .mod) the netlist takes chips from. A chip's legs are read from the .subckt of its model, never assumed.",
          items: { type: 'object', required: ['name', 'text'], properties: { name: { type: 'string' }, text: { type: 'string' } } },
        },
        // The site's own instructions to its reader, so that the two can't drift apart.
        reading: {
          ...READING_SCHEMA,
          description: `Instead of a file: what a photo or screenshot of a schematic shows, read by you. Each part's x and y are where its symbol is drawn, from 0 to 1000 across and down the image: an estimate is enough. The rules:\n${READING_PROMPT.slice(READING_PROMPT.indexOf('\n') + 1)}`,
        },
      },
    },
    annotations: HANDS_OFF,
  },
  {
    name: 'connect_parts',
    title: 'Connect parts',
    description: `Work out the wires for a user who says which microcontroller board and which modules they have ("I have an Uno, an HC-SR04 and a servo"): distance, motion, sound
and line sensors, displays, clocks, joysticks, Bluetooth, servos, motors and their drivers. No AI and no guessing: which pin of the board suits which signal comes from the
verified catalog, and the same parts always get the same wires. Boards: Arduino Uno and Nano, ESP32-DevKitC V4, ESP32 DevKit V1 (30 pins), Raspberry Pi Pico. Not for chips,
LEDs or resistors: write a circuit with those for check_circuit.
Gives "wires", for each part the label printed at its pin and the pin of the board it goes to, with "why" in a few words, and "through" where resistors go between;
"circuit", for plan_breadboard as it is; "added", the batteries and resistors in it, and "need", all the user needs besides their parts, the jumper wires too, with how many of each; "pins", lines for the user's own
program; and "link", which opens the circuit on circuitplan.com. "problems" are what could not be wired, and why: tell the user each of them. "questions" are what only
the user knows, such as which labels are printed on their module: ask them, never guess, then call again with the answers in "parts". A part that is asked about has no wires
until then; the others have theirs. "checks" are as in check_circuit.
To add or remove a part later, call again with all the parts, each with its "ref", and the "kept" of the last answer: the signal wires stay on their pins. What a part runs from can still
change, as when a second servo makes the first one move to a battery. Then "moved" says which wires a user who built it has to move first: tell them each line of it before anything else.
"notes" say why an answer the user gave can't be now.
Each part has a "name", such as "HC-SR04" or "DC motor 2": use that with the user, who has never seen a "ref". Refs are for the next call.
Tell the user where a wire goes by the label printed on the module, never by where the pin is: that differs from board to board.`,
    inputSchema: {
      type: 'object',
      required: ['board', 'parts'],
      properties: {
        board: { type: 'string', description: 'The microcontroller board: its catalog id, or its name ("Uno", "Arduino Nano", "ESP32-DEVKITC", "ESP32 DevKit V1", "Pico").' },
        parts: {
          type: 'array',
          description: 'The modules, motors and servos the user has, one entry for each one: two motors are two entries. Either the catalog id or name alone ("HC-SR04"), or an object.',
          items: {
            anyOf: [
              { type: 'string' },
              {
                type: 'object',
                required: ['part'],
                properties: {
                  part: { type: 'string', description: 'Its catalog id from find_part, or its name.' },
                  ref: { type: 'string', description: 'What an earlier answer called it (U2, M1). Left out, it gets a name.' },
                  labels: { type: 'string', description: 'The answer to the question which labels are on it, or which colours its wires have: the "labels" of the choice the user picked.' },
                  jumpers: { type: 'object', additionalProperties: { type: 'string' }, description: 'The answer to the question where a jumper on it is: { "5v": "on" }.' },
                },
              },
            ],
          },
        },
        pins: { type: 'object', additionalProperties: { type: 'string' }, description: 'Only where the user wants a certain pin of the board for a signal: { "U2.Trig": "D9" }. One that can\'t do it is refused in "problems".' },
        kept: { type: 'object', description: 'The "kept" of an earlier answer, as it came, so that the signal wires of those parts stay on their pins, and "moved" can say what else changes.', properties: { pins: { type: 'object' }, volts: { type: 'object' }, feeds: { type: 'object' }, rails: { type: 'object' } } },
      },
    },
    annotations: HANDS_OFF,
  },
];

// --- answers ---

// A tool's answer: the result, or why there is none.
export type Outcome = { result: Record<string, unknown> } | { error: string };

class Refused extends Error {}
function refuse(why: string): never {
  throw new Refused(why);
}

export interface ToolContext {
  library: Library;
  // Where the site is, for its links: https://circuitplan.com, or the dev server.
  site: string;
  // The second check of a layout: verifyPlacement, unless a test stands in for it.
  check?: typeof verifyPlacement;
}

export async function callTool(name: string, args: Record<string, unknown>, context: ToolContext): Promise<Outcome> {
  try {
    if (name === 'find_part') return { result: findPart(args, context.library) };
    if (name === 'check_circuit') return { result: checkCircuit(args, context.library.catalog) };
    if (name === 'plan_breadboard') return { result: await planBreadboard(args, context) };
    if (name === 'import_schematic') return { result: importOne(args, context.library.catalog) };
    if (name === 'connect_parts') return { result: await connectParts(args, context) };
  } catch (e) {
    if (e instanceof Refused || e instanceof ImportError || e instanceof ReadingError || e instanceof PlacementError) return { error: e.message };
    throw e;
  }
  return { error: `There is no tool called ${name}.` };
}

// --- find_part ---

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null && !Array.isArray(x);
const code = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');
const words = (s: string) => s.toLowerCase().match(/[a-z0-9+-]+/g) ?? [];

// The sets of labels to pick from, each with what holds for that kind of board alone.
const labelSetsOf = (e: CatalogEntry) =>
  setsOf(e).map((s) => {
    const { limits, tell } = e.module!.sets.find((x) => x.id === s.id)!;
    return { ...s, ...(limits ? { limits } : {}), ...(tell ? { tell: tell.join(' ') } : {}) };
  });

// What a pin of a module is, where a wire's female end doesn't go onto it.
const ENDS: Record<PinEnd, string> = { screw: 'screw terminal', female: 'wire with a contact at its end', bare: 'wire with a bare end', socket: 'contact of a socket', plug: 'contact of a plug', column: 'three pins in a row, for the plug of a servo' };

function partInFull(e: CatalogEntry) {
  const { title, document, revision, url, pinoutPage, pinoutView, pinoutReference } = e.source;
  return {
    id: e.id,
    partNumber: e.partNumber,
    manufacturer: e.manufacturer,
    description: e.description,
    ...(e.family ? { family: e.family } : {}),
    ...(e.gate ? { gate: e.gate } : {}),
    ...(e.polarity ? { polarity: e.polarity } : {}),
    ...(e.common ? { common: e.common } : {}),
    ...(e.outputVolts !== undefined ? { outputVolts: e.outputVolts } : {}),
    package: e.package.type === 'DIP' || e.package.type === 'SOIC' ? `${e.package.type}-${e.package.pins}` : e.package.type,
    inCircuit: { kind: 'ic', part: e.id },
    pins: e.pins.map((p) => ({
      // A module's pins have labels, and no numbers.
      ...(e.module ? {} : { number: p.number }),
      name: p.name,
      // What it prints there, or all that boards of its name do.
      ...(e.module ? (!p.labels ? {} : e.module.wires === 'colours' ? { colours: p.labels } : asksLabels(e) ? { labels: p.labels } : { label: labelOn(e, p.name) }) : {}),
      type: p.type,
      ...(p.end ? { end: ENDS[p.end] } : {}),
      ...(p.takes ? { takes: p.takes } : {}),
      ...(p.maxVolts && p.maxVolts < 5 ? { maxVolts: p.maxVolts } : {}),
      ...(p.series ? { needsResistor: p.series } : {}),
      ...(p.leave ? { neverWired: p.leave === 'jumper' ? 'its jumper stays on it' : 'it stays empty' } : {}),
      ...(p.unit !== undefined ? { unit: p.unit } : {}),
      ...(p.optional ? { optional: true } : {}),
      ...(p.volts !== undefined ? { volts: p.volts } : {}),
      ...(p.joined ? { joined: p.joined } : {}),
      ...(p.reserved ? { reserved: true } : {}),
      ...(p.pullUp ? { needsPullUp: true } : {}),
      ...(p.i2c ? { goesTo: p.i2c === 'data' ? 'SDA' : 'SCL' } : {}),
    })),
    ...(e.printedAs ? { printedAs: e.printedAs } : {}),
    ...(e.note ? { note: e.note } : {}),
    ...(e.limits ? { limits: e.limits } : {}),
    ...(e.module
      ? { does: e.module.does, ...(e.module.tell ? { tell: e.module.tell.join(' ') } : {}), ...(asksLabels(e) ? { labelSets: labelSetsOf(e) } : {}), ...(e.module.jumpers ? { jumpers: e.module.jumpers } : {}), labelsSeenOn: e.module.sets.flatMap((s) => s.seen), guide: { title, document, revision, url, ...(pinoutPage === undefined ? {} : { page: pinoutPage }), where: pinoutReference } }
      : { datasheet: { title, document, revision, url, page: pinoutPage, view: pinoutView, where: pinoutReference } }),
    // Whether a person has compared the pinout with the datasheet yet, or only AI has (twice).
    checkedBy: checkedBy(e),
  };
}

function basicInFull(b: Basic) {
  return {
    id: b.id,
    name: b.name,
    about: b.about,
    inCircuit: { kind: b.kind },
    pins: b.legs.map((l) => ({ name: l.pin, leg: l.name, tell: l.tell })),
    ...(b.source ? { datasheet: b.source } : {}),
  };
}

// A number with a unit or a multiplier, and at most one digit after it: 10k, 4k7, 2n2, 100uF, 330R,
// 9V. Not 555, 7805 or 2N3904, which are part numbers.
const VALUE = /^(?=.*[a-zµΩ])\d+(?:[.,]\d+)?(?:[pnuµmkr]|meg)?\d?(?:f|h|v|w|a|mah|ohms?|Ω)?$/i;
// An LED's colour is its value too.
const COLOURS = new Set(['red', 'green', 'blue', 'yellow', 'white', 'orange', 'amber', 'pink', 'purple']);
const isValue = (w: string) => VALUE.test(w) || COLOURS.has(w.toLowerCase());

// Any maker's 1N4148 or 1N4007 is a basic diode, with legs A and K; a 1N47xx or 1N52xx is a zener.
const basicByNumber = (wanted: string): PartKind | undefined =>
  /^1N(?:47[2-6]\d|52[2-8]\d)/.test(wanted) ? 'zener' : /^1N\d{3,4}/.test(wanted) ? 'diode' : undefined;

function findPart(args: Obj, { catalog, basics }: Library) {
  const query = typeof args.query === 'string' ? args.query.trim().slice(0, 100) : '';
  if (!query) refuse('Say which part to look for in "query", for example "NE555" or "npn transistor".');
  const limit = typeof args.limit === 'number' && Number.isInteger(args.limit) ? Math.min(20, Math.max(1, args.limit)) : 5;
  // A value ("10k", "4k7", "100uF", "9V", "red") says nothing about which part: the words around it do.
  const named = query.split(/\s+/).filter((w) => !isValue(w));
  const asked = words(named.length ? named.join(' ') : query);
  const wanted = code(query);

  // The basic parts by their kind or their name ("led", "electrolytic capacitor"), by the part
  // their legs were read from ("1N4148", "DB3"), or a diode by its number ("1N4007").
  const numbered = basicByNumber(wanted);
  const basic = basics.filter((b) => {
    const said = words(`${b.id} ${b.kind} ${b.name}`.replaceAll('-', ' '));
    if (asked.length > 0 && asked.every((w) => said.some((s) => s === w || s === `${w}s` || (w.length > 3 && s.startsWith(w))))) return true;
    const from = (b.source?.part ?? '').replace(/\s*series$/i, '').split(/,\s*/).map(code);
    return b.kind === numbered || from.some((c) => c.length >= 3 && wanted.startsWith(c));
  });
  // Said in so many words, so that a 1N4007 isn't taken for the 1N4148 its legs were read from.
  const number = numbered ? query.match(/\b1N\d{3,4}[A-Z]*\b/i)?.[0].toUpperCase() : undefined;
  const stand = number && basics.find((b) => b.kind === numbered && !(b.source?.part ?? '').toUpperCase().includes(number));
  const note = stand
    ? `A ${number} is a basic ${stand.name.toLowerCase()}: in a circuit, kind "${stand.kind}" with value "${number}". Its legs are A and K as on any ${stand.name.toLowerCase()}; the datasheet given is the one they were read from.`
    : undefined;

  // A part number as printed finds its part, whoever made it.
  const printed = matchPart(query, catalog).entry;
  const score = (e: CatalogEntry): number => {
    const names = [e.id, e.partNumber, ...(e.printedAs ?? [])].map(code);
    if (e === printed) return 1000;
    if (names.includes(wanted)) return 900;
    const text = [e.id, e.partNumber, ...(e.printedAs ?? []), e.description, e.manufacturer, e.family ?? '', e.gate ?? '', e.polarity ?? '', e.common ? `common ${e.common}` : '', e.package.type, e.module?.does ?? '', e.module?.words ?? '']
      .join(' ')
      .toLowerCase();
    const bare = text.replaceAll('-', '');
    const found = asked.filter((w) => text.includes(w) || bare.includes(w.replaceAll('-', ''))).length;
    if (found < asked.length) return 0;
    // Then a part number that is the asked number with a maker's letters around it (NE555P for 555),
    // and the part used for a gate drawn without one. Of those that match as well, one whose name starts with it: a
    // touch sensor before a metal touch sensor.
    const numbered = asked.filter((w) => /\d/.test(w) && names.some((n) => n.replace(/^[A-Z]+/, '').startsWith(code(w)))).length;
    return (wanted.length >= 3 && names.some((n) => n.includes(wanted)) ? 500 : 0) + found * 2 + numbered + (e.usual ? 1 : 0) + (code(e.partNumber).startsWith(wanted) ? 0.5 : 0);
  };
  const ranked = catalog
    .entries()
    .map((e) => ({ e, s: score(e) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || a.e.id.localeCompare(b.e.id));

  const parts = [...basic.map(basicInFull), ...ranked.map((x) => partInFull(x.e))];
  return {
    parts: parts.slice(0, limit),
    ...(note ? { note } : {}),
    ...(parts.length > limit ? { more: parts.length - limit } : {}),
    ...(parts.length === 0 ? { notFound: `Nothing in the catalog matches "${query}". Try the part number alone, or other words. A part that isn't in the catalog can't be built with CircuitPlan yet.` } : {}),
  };
}

// --- a circuit as the client sends it ---

const MOST_PARTS = 200;
const MOST_PINS = 600;
// As much as a link takes (share.ts): a schematic file has names of any length, and what
// import_schematic gives must go into the other tools.
const MOST_LETTERS = 1000;
const MOST_VOLTS = 1e6;
// Of the words that say what it runs from: they are quoted in a finding.
const MOST_WORDS = 40;
const MOST_JUMPERS = 20;

function text(x: unknown, what: string, most = MOST_LETTERS): string {
  if (typeof x === 'number' && Number.isFinite(x)) return String(x);
  if (typeof x !== 'string' || !cleaned(x)) return refuse(`${what} must be text.`);
  if (x.length > most) return refuse(`${what} is too long.`);
  return cleaned(x);
}

function list(x: unknown, what: string, most: number): unknown[] {
  if (!Array.isArray(x)) return refuse(`${what} must be a list.`);
  if (x.length > most) return refuse(`${what} has more than ${most} entries, far more than a breadboard holds.`);
  return x;
}

// A ref, a point and the pin's name.
const pinText = (x: unknown, what: string): string => text(x, what, 2 * MOST_LETTERS + 1);

const entry = (x: unknown, what: string): Obj => (isObj(x) ? x : refuse(`${what} must be an object.`));

const NOT_A_KIND = (kind: string) =>
  `"${kind}" is not a kind of part. Use one of ${PART_KINDS.join(', ')}. A chip, transistor, potentiometer, button, switch, relay, display or board is kind "ic", with its catalog id from find_part in "part".`;

// One of the ways the legs of a part may go, of a doubt about them.
function legsFrom(x: unknown, i: number): { label: string; take: Record<string, string> } {
  const way = entry(x, `A choice of doubt ${i + 1}`);
  const take = Object.entries(entry(way.take, `"take" in doubt ${i + 1}`)).map(([leg, to]) => [leg, text(to, `A leg of doubt ${i + 1}`)] as const);
  return { label: text(way.label, `The label of a choice of doubt ${i + 1}`), take: Object.fromEntries(take) };
}

// Never dropped without a word: the warning about mains comes from it.
function powerFrom(x: unknown): Power {
  const p = entry(x, 'runsOn');
  if (p.is !== 'mains' && p.is !== 'high') return refuse('"is" in runsOn must be "mains" or "high".');
  return { is: p.is, words: cleaned(p.words).slice(0, MOST_WORDS).trim() };
}

// Built up again field by field: whatever else was sent is left behind, apart from the layout, which
// only goes into the link (and is left out of it if the site can't read it).
function circuitFrom(raw: unknown): Circuit {
  let x = raw;
  if (typeof x === 'string') {
    try {
      x = JSON.parse(x);
    } catch {
      return refuse('The circuit must be a JSON object.');
    }
  }
  const c = entry(x, 'The circuit');
  if (c.format !== undefined && c.format !== CIRCUIT_FORMAT) refuse(`The circuit's format must be "${CIRCUIT_FORMAT}".`);
  const parts = list(c.parts, 'parts', MOST_PARTS).map((y, i) => {
    const p = entry(y, `Part ${i + 1}`);
    const ref = text(p.ref, `The ref of part ${i + 1}`);
    const kind = text(p.kind, `The kind of ${ref}`);
    if (!(PART_KINDS as readonly string[]).includes(kind)) refuse(`${ref}: ${NOT_A_KIND(kind)}`);
    return {
      ref,
      kind: kind as PartKind,
      ...(p.value === undefined || p.value === '' ? {} : { value: text(p.value, `The value of ${ref}`) }),
      ...(p.part === undefined || p.part === '' ? {} : { part: text(p.part, `The part of ${ref}`) }),
      ...(p.labels === undefined || p.labels === '' ? {} : { labels: text(p.labels, `The labels of ${ref}`) }),
      ...(p.jumpers === undefined ? {} : { jumpers: Object.fromEntries(Object.entries(entry(p.jumpers, `The jumpers of ${ref}`)).slice(0, MOST_JUMPERS).map(([id, place]) => [id.slice(0, MOST_WORDS), text(place, `The place of a jumper of ${ref}`)])) }),
    };
  });
  if (!parts.length) refuse('The circuit has no parts.');
  const nets = list(c.nets, 'nets', MOST_PINS).map((y, i) => {
    const n = entry(y, `Net ${i + 1}`);
    const name = text(n.name, `The name of net ${i + 1}`);
    return { name, pins: list(n.pins, `The pins of net ${name}`, MOST_PINS).map((p) => pinText(p, `A pin of net ${name}`)) };
  });
  const supplies = list(c.supplies ?? [], 'supplies', 20).map((y, i) => {
    const s = entry(y, `Supply ${i + 1}`);
    const net = text(s.net, `The net of supply ${i + 1}`);
    if (typeof s.volts !== 'number' || !Number.isFinite(s.volts)) return refuse(`Supply ${net} needs its voltage in "volts", as a number.`);
    if (Math.abs(s.volts) > MOST_VOLTS) refuse(`Supply ${net} has more volts than a circuit can have.`);
    return { net, volts: s.volts };
  });
  const terminals = c.terminals === undefined ? undefined : list(c.terminals, 'terminals', 100).map((y, i) => {
    const t = entry(y, `Terminal ${i + 1}`);
    return { name: text(t.name, `The name of terminal ${i + 1}`), pin: pinText(t.pin, `The pin of terminal ${i + 1}`) };
  });
  const doubts = c.doubts === undefined ? undefined : list(c.doubts, 'doubts', MOST_PINS).map((y, i): Doubt => {
    const d = entry(y, `Doubt ${i + 1}`);
    const pins = list(d.pins, `The pins of doubt ${i + 1}`, 2).map((p) => pinText(p, `A pin of doubt ${i + 1}`));
    if (pins.length !== 2) refuse(`Doubt ${i + 1} must name two pins.`);
    return {
      pins: [pins[0], pins[1]],
      note: typeof d.note === 'string' ? d.note.slice(0, 300) : '',
      ...(d.away === undefined ? {} : { away: list(d.away, `The pins of doubt ${i + 1}`, MOST_PINS).map((p) => pinText(p, `A pin of doubt ${i + 1}`)) }),
      ...(d.turn === true ? { turn: true as const } : {}),
      ...(d.legs === undefined ? {} : { legs: list(d.legs, `The legs of doubt ${i + 1}`, 10).map((x) => legsFrom(x, i)) }),
    };
  });
  const open = c.open === undefined ? undefined : list(c.open, 'open', MOST_PINS).map((p) => pinText(p, 'A leg in open'));
  return {
    format: CIRCUIT_FORMAT,
    title: cleaned(c.title).slice(0, 200) || 'My circuit',
    supplies,
    parts,
    nets,
    ...(terminals ? { terminals } : {}),
    ...(open?.length ? { open } : {}),
    ...(c.runsOn === undefined ? {} : { runsOn: powerFrom(c.runsOn) }),
    ...(isObj(c.layout) ? { layout: c.layout as unknown as Circuit['layout'] } : {}),
    ...(doubts?.length ? { doubts } : {}),
  };
}

// --- check_circuit ---

const issueOut = ({ code, message, ref, pin, net }: Issue) => ({ code, message, ...(ref ? { ref } : {}), ...(pin ? { pin } : {}), ...(net ? { net } : {}) });

// What to do about the doubts there are: one about a wire, about a part that may be the other way
// round, or about where the legs of a part go, as the site's own answers to them do (CheckScreen.tsx).
function settle(doubts: Doubt[]): string {
  const wires = doubts.some((d) => !d.turn && !d.legs);
  return [
    'Settle each doubt by looking at the schematic again or asking the user, then take it out of "doubts".',
    ...(wires ? ['To keep a connection, change nothing else. To remove it, take the pins in its "away" list (or else its second pin) out of that net, into a new net of their own; a single pin goes into no net.'] : []),
    ...(doubts.some((d) => d.turn) ? ['With "turn", the part may be the other way round: if it is, swap its two pins in the nets.'] : []),
    ...(doubts.some((d) => d.legs) ? ['With "legs", pick the choice the schematic shows and rename the legs of that part in the nets as its "take" says, all at once: {"1":"COM","COM":"1"} swaps the two.'] : []),
  ].join(' ');
}

// A circuit too broken to say anything about its electricity (a pin of a part that isn't there) is
// left at its issues.
function whereItCan<T>(look: () => T, none: T): T {
  try {
    return look();
  } catch {
    return none;
  }
}

// What stops it, with the names of the parts where a circuit from connect_parts has some (called.ts).
function issuesOf(circuit: Circuit, catalog: Catalog): Issue[] {
  const names = namesOf(circuit, catalog);
  return [...validateCircuit(circuit, catalog), ...supplyIssues(circuit, catalog)].map((i) => ({ ...i, message: names.in(i.message) }));
}

// What the Check screen lists, dangers first.
const checksOf = (circuit: Circuit, catalog: Catalog, names = namesOf(circuit, catalog)): CheckResult[] => whereItCan(() => electricalChecks(circuit, catalog, names), []);

// And under "Not checked". A part that has an issue is not said to be unchecked as well, and that the
// circuit as a whole is, only once there are no issues, as on the site (saidNow in says.ts).
const uncheckedOf = (circuit: Circuit, catalog: Catalog, issues: Issue[]): Unchecked[] =>
  whereItCan(() => notChecked(circuit, catalog, issues), []).filter((u) => (u.ref ? !issues.some((i) => i.ref === u.ref) : !issues.length)).map((u) => ({ ...u, message: namesOf(circuit, catalog).in(u.message) }));

// What the site asks because the schematic doesn't say it, in the same words, with its answers.
interface Question {
  ask: string;
  choices: (string | { pin: string; wire: string } | { labels: string; printed: string } | { place: string; says: string })[];
  // The module it is about.
  ref?: string;
  pins?: PowerAsk['pins'];
  // The choice it is wired by until it is answered.
  now?: string;
  answer: string;
}

const powerLine = ({ refs, pins, way }: PowerAsk): string =>
  way !== 'minus' ? `What ${refs.length > 1 ? 'do' : 'does'} ${few(refs)} run from?` : pins.length > 1 ? `What do the minus pins of ${few(refs)} go to?` : `What does ${pins[0].pin.replace('.', ' ')} go to?`;
const powerChoice = (way: PowerAsk['way'], { plus, minus }: PowerChoice): string =>
  way === 'plus' ? voltsName(plus) : way === 'minus' ? voltsName(minus) : minus === -plus ? `\u00b1${plus} V` : `${voltsName(plus)} and ${voltsName(minus)}`;

function questionsOf(circuit: Circuit, catalog: Catalog): Question[] {
  const ground = whereItCan(() => askGround(circuit, catalog), undefined);
  const power = whereItCan(() => askPower(circuit, catalog), undefined);
  return [
    ...(ground ? [{ ask: 'Which wire is ground?', choices: ground.wires.map(({ pin, words }) => ({ pin, wire: words })), answer: 'Give the net of that pin a supply of 0 V.' }] : []),
    ...(power
      ? [{ ask: powerLine(power), choices: power.choices.map((x) => powerChoice(power.way, x)), pins: power.pins, answer: 'Another voltage is fine too. Join each pin, with any wire it has, to the net of its supply, added to supplies if it is new: "plus", "minus" or "ground" as "to" says.' }]
      : []),
    ...ofModules(whereItCan(() => askLabels(circuit, catalog), []), whereItCan(() => askJumpers(circuit, catalog), [])),
  ];
}

// What only the user can see on their modules: the labels, and where a jumper is.
const ofModules = (labels: LabelsAsk[], jumpers: JumperAsk[]): Question[] => [
  ...labels
    .filter((x) => !x.other)
    .map((x) => ({
      ask: labelsAsked(x),
      ref: x.ref,
      choices: [...x.sets.map((s) => ({ labels: s.id, printed: s.labels })), { labels: OTHER_LABELS, printed: 'Other' }],
      answer: `${besidesAsked(x)} Give ${x.ref} in parts the "labels" of the choice the user picks.`,
    })),
  ...jumpers.map((x) => ({
    ask: x.ask,
    ref: x.ref,
    choices: x.places.map(({ id, says }) => ({ place: id, says })),
    ...(x.picked ? { now: x.picked } : {}),
    answer: `Give ${x.ref} in parts "jumpers": { "${x.jumper}": the "place" of the choice the user picks }.`,
  })),
];

function checkCircuit(args: Obj, catalog: Catalog) {
  const circuit = asInCatalog(circuitFrom(args.circuit), catalog);
  const issues = issuesOf(circuit, catalog);
  const checks = checksOf(circuit, catalog);
  const unchecked = uncheckedOf(circuit, catalog, issues);
  const questions = questionsOf(circuit, catalog);
  const doubts = circuit.doubts ?? [];
  const danger = checks.some((c) => c.severity === 'danger');
  // As the site's "Leave open".
  const mayOpen = issues.some((i) => i.code === 'UNCONNECTED_PIN' && circuit.parts.some((p) => p.ref === i.ref && mayStayOpen(circuit, p).includes(`${i.ref}.${i.pin}`)));
  const next = issues.length
    ? `${questions.length ? 'Ask the user the questions. ' : ''}Fix the issues, then check again. find_part gives the right ids and pin names.${mayOpen ? ' If the schematic shows no wire at an unconnected leg either, and the user says so, put that leg in "open".' : ''}`
    : doubts.length
      ? settle(doubts)
      : questions.length
        ? 'Ask the user the questions, put the answers into the circuit, then check again. If the user is not sure, it can be laid out as it is: tell them what the checks say.'
        : danger
          ? 'Tell the user about each danger first: it can damage a part or hurt someone. Plan it only if they still want to build it.'
          : checks.length || unchecked.length
            ? 'Ready for plan_breadboard. Tell the user what was found first.'
            : 'Ready for plan_breadboard.';
  return {
    ok: !issues.length && !doubts.length && !questions.length && !danger,
    issues: issues.map(issueOut),
    doubts,
    ...(questions.length ? { questions } : {}),
    checks,
    unchecked,
    next,
  };
}

// --- plan_breadboard ---

const sentence = (s: string) => (/[.!?:]$/.test(s.trim()) ? s.trim() : `${s.trim()}.`);

function kitLine(k: KitItem): string {
  const colour = k.colour && k.kind === 'wire' ? `, ${k.colour === 'other' ? 'any other colour' : k.colour}` : '';
  const bands = k.bands ? ` (bands ${k.bands.join(', ')})` : '';
  return `${k.count} x ${k.label}${colour}${bands}`;
}

// One step as a line to read out.
function stepLine(s: BuildStep, i: number): string {
  const parts = [`${i + 1}. ${sentence(s.title)}`];
  if (s.detail) parts.push(sentence(s.detail));
  if (s.at.length) parts.push(sentence(`At ${s.at.join(', ')}`));
  parts.push(...s.notes.map(sentence));
  if (s.kit) parts.push(sentence(s.kit.map(kitLine).join('; ')));
  // A list to tick off, line by line, as on the site.
  for (const line of s.checklist ?? []) {
    parts.push(`[ ] ${sentence(line)}`);
    // The datasheets the line is about, open at their pins.
    if (line === s.compare?.line) parts.push(...s.compare.sheets.map((sheet) => `${sheetName(sheet)}: ${sheet.url}`));
  }
  if (s.finish) {
    const { see, checks } = s.finish;
    parts.push(...(see.length ? see.map(sentence) : ['Compare it with your lab sheet.']));
    // Each with the step that put it in, which the site shows on the board.
    if (checks.length) parts.push(see.length ? "It doesn't do that?" : "It doesn't work?", ...checks.map((c) => `[ ] ${sentence(c.text)}${c.step === undefined ? '' : ` (step ${c.step + 1})`}`));
  }
  return parts.join(' ');
}

function railName(rail: string, placement: Placement): string {
  const supply = placement.supplies.find((s) => s.net === placement.rails[rail as keyof Placement['rails']]);
  const volts = supply ? ` (${supply.volts === 0 ? 'ground' : `${supply.volts > 0 ? '+' : ''}${supply.volts} V`})` : '';
  return `${rail.startsWith('top') ? 'top' : 'bottom'} ${rail.endsWith('+') ? 'red' : 'blue'} rail${volts}`;
}

// What a wire from one half of a rail to the other is for.
const JOIN_NOTE = 'Joins the two halves of a rail. Skip it if the rails on your board have no gap.';

// Whether the wires of a board beside the breadboard go onto its pins, or into sockets as an Uno's do.
const hasPins = (ref: string, placement: Placement): boolean => placement.beside.some((b) => b.ref === ref && malePins(b.package.type));

// Where one of them lies, and what its wires do. A module's pins are told by their labels alone.
const besideNote = (b: Placement['beside'][number]): string =>
  b.package.spots
    ? `Lies ${b.lies.side} the breadboard. ${b.package.board!.header === 'none' ? 'It has wires of its own.' : 'Its wires go to its pins and screw terminals, by the label printed at each.'}`
    : b.package.type === 'MODULE'
    ? `Lies flat ${b.lies.side} the breadboard; its wires go onto its pins, by the label printed at each.`
    : `Lies on the table beside the breadboard; its wires go ${malePins(b.package.type) ? 'onto its pins' : 'into its sockets'}.`;

const where = (p: Point, placement: Placement, lettering: Lettering): string =>
  p.kind === 'hole' ? printedHole(p, lettering) : p.kind === 'rail' ? `${railName(p.rail, placement)} by column ${p.col}` : `${p.ref} ${endNamed(p, placement) ?? (hasPins(p.ref, placement) ? pinLabelled(p.mark) : `socket ${p.mark}`)}`;

// A pin that is no header pin: "terminal OUT1", "red wire", "wire".
function endNamed(p: Extract<Point, { kind: 'socket' }>, placement: Placement): string | undefined {
  const b = placement.beside.find((x) => x.ref === p.ref);
  const end = b?.package.spots?.pins[b.pins.find((x) => x.name === p.pin)!.number].end;
  if (end === 'column') return `number ${p.mark}, row ${['PWM', 'V+', 'GND'][p.row ?? 0]}`;
  return !end ? undefined : end === 'screw' ? `terminal ${p.mark}` : end === 'female' || end === 'bare' ? (p.mark === 'wire' ? `wire ${b!.pins.findIndex((x) => x.name === p.pin) + 1}` : `${p.mark} wire`) : `${end} ${p.mark}`;
}

// The rail a supply is on. A bench supply's or a battery's lead clips onto it; what a controller board
// gives may go straight to where it is used, with no wire to a rail.
function railOf(s: SupplyLead, placement: Placement): string | undefined {
  const wired = placement.jumpers.flatMap((j) => [j.from, j.to]).flatMap((p) => (p.kind === 'rail' && placement.rails[p.rail] === s.net ? [p.rail] : []));
  const rail = !s.by || wired.includes(s.rail) ? s.rail : wired[0];
  return rail && railName(rail, placement);
}

// How long a flat wire to a rail is depends on where the student's board has that rail (board.ts:
// DEFAULT_RAIL_ORDER). The site asks.
const LENGTHS = 'Lengths are for a board with each red rail above its blue rail. If a pair is the other way round, a wire to it is a few mm longer or shorter: the link asks, and gives the right lengths.';

// Which lettering the holes are named in, and whether it was asked for or assumed.
function rowsSaid(lettering: Lettering, given: boolean): string {
  const row = (r: RowLetter) => printedRow(r, lettering);
  const said = `Holes are named as on a board with rows ${row('a')} to ${row('e')} above the center channel and ${row('f')} to ${row('j')} below it, held so that its numbers grow from left to right.`;
  if (given) return said;
  return `No "lettering" was given, so it is assumed. ${said} Boards are lettered both ways, and on the other kind these names point to the mirror image of the layout: ask the user whether row a or row j is at the top of theirs, and if it is j, plan again with "lettering": "j-top".`;
}

// The link that opens the circuit on the site, with flat wires if the board has them; none if no
// link can hold it (share.ts).
async function linkTo(circuit: Circuit, site: string, flat = false): Promise<string | undefined> {
  try {
    return `${site}/#/c/${await toShareCode(circuit)}${flat ? '/flat' : ''}`;
  } catch {
    return undefined;
  }
}

async function planBreadboard(args: Obj, { library: { catalog }, site, check = verifyPlacement }: ToolContext) {
  const circuit = asInCatalog(circuitFrom(args.circuit), catalog);
  const issues = issuesOf(circuit, catalog);
  if (issues.length) refuse(`The circuit has issues to fix first (check_circuit lists them): ${issues.map((i) => i.message).join(' ')}`);
  if (circuit.doubts?.length) refuse(`The circuit still has ${circuit.doubts.length === 1 ? 'a doubt' : `${circuit.doubts.length} doubts`}. ${settle(circuit.doubts)}`);

  const asked = args.wires ?? 'jumper';
  if (asked !== 'jumper' && asked !== 'flat') refuse('"wires" must be "jumper" or "flat".');
  // Asked before as "numbering", of a board held with row a at the top: column 1 at its left end
  // is a board with a at the top, and at its right end one with j at the top, turned round.
  const given = args.lettering ?? (args.numbering === 'left' ? 'a-top' : args.numbering === 'right' ? 'j-top' : args.numbering);
  const lettering = given ?? 'a-top';
  if (lettering !== 'a-top' && lettering !== 'j-top') refuse('"lettering" must be "a-top" or "j-top".');
  // The board the site builds on, so that the link opens the same holes, whatever the lettering:
  // only the names below follow it.
  const placement = placeCircuit(circuit, catalog, undefined, { wires: asked });
  const flat = placement.wires === 'flat';
  // The separate check: a board it finds anything wrong with is never given.
  const wrong = check(circuit, catalog, placement);
  if (wrong.length) refuse(`This is a mistake in CircuitPlan, not in the circuit: its board failed the second check, so it is not given. A small change to the circuit may work. Detail: ${wrong[0].message}`);
  const steps = buildSteps(circuit, catalog, placement, undefined, lettering);
  const hole = (h: Hole) => printedHole(h, lettering);
  const link = await linkTo(circuit, site, flat);
  const unchecked = uncheckedOf(circuit, catalog, issues);
  const names = namesOf(circuit, catalog);
  const at = (p: Point) => names.in(where(p, placement, lettering));
  const called = (ref: string) => (names.on ? { name: names.of(ref) } : {});
  return {
    title: circuit.title,
    board: placement.board.name,
    wireStyle: flat ? 'flat' : 'jumper',
    lettering,
    rows: rowsSaid(lettering, given !== undefined),
    ...(placement.noFlat ? { note: `${placement.noFlat} This board has jumper wires.` } : {}),
    ...(flat ? { lengths: LENGTHS } : {}),
    supplies: placement.supplies.map((s) => {
      const rail = railOf(s, placement);
      return { net: s.net, volts: s.volts, ...(rail ? { rail } : {}), ...(s.by ? { from: placement.beside.some((b) => b.ref === s.by && b.package.type === 'MODULE') ? names.of(s.by) : `${names.of(s.by)}, over USB` } : {}) };
    }),
    chips: placement.ics.map((ic) => ({ ref: ic.ref, ...called(ic.ref), part: ic.part, pins: ic.pins.map((p) => ({ number: p.number, name: p.name, hole: hole(p.hole) })) })),
    parts: placement.parts.map((p) => ({ ref: p.ref, ...called(p.ref), kind: p.kind, ...(p.value ? { value: p.value } : {}), legs: p.legs.map((l) => ({ pin: l.pin, hole: hole(l.hole) })) })),
    ...(placement.beside.length ? { beside: placement.beside.map((b) => ({ ref: b.ref, ...called(b.ref), part: b.part, note: besideNote(b) })) } : {}),
    wires: placement.jumpers.map((j) => ({
      id: j.id,
      net: j.net,
      ...(flat ? { kind: j.path ? 'flat' : 'jumper' } : {}),
      from: at(j.from),
      to: at(j.to),
      ...(j.purpose === 'rail-join' ? { note: JOIN_NOTE } : {}),
      ...(j.own && j.from.kind === 'socket' ? { note: names.in(`The wire of ${j.from.ref} itself, no jumper wire.`) } : {}),
    })),
    // What goes from part to part, and takes no hole.
    ...(placement.direct
      ? {
          straight: placement.direct.map((d) => ({
            id: d.id,
            joins: d.joins.map((j) => ({ net: j.net, from: at(j.from), to: at(j.to) })),
            note: names.in(d.joins.some((j) => j.to.row) ? `The plug of ${d.joins[0].from.ref} goes onto the three pins of number ${d.joins[0].to.mark} on ${d.joins[0].to.ref} as a whole.` : d.shared ? `The wire of ${d.joins[0].from.ref} itself goes into the screw terminal, next to a jumper wire.` : d.plug ? `The plug of ${d.joins[0].from.ref} goes into the socket on ${d.joins[0].to.ref} as a whole.` : `The wire of ${d.joins[0].from.ref} itself goes into the screw terminal.`),
          })),
        }
      : {}),
    steps: steps.map(stepLine),
    checks: checksOf(circuit, catalog),
    ...(unchecked.length ? { unchecked } : {}),
    ...(link ? { link } : {}),
  };
}

// --- connect_parts ---

const MOST_MODULES = 40;

// A plain object of text by name, as "pins" is.
const named = (x: unknown, what: string): Record<string, string> =>
  x === undefined ? {} : Object.fromEntries(Object.entries(entry(x, what)).slice(0, MOST_PINS).map(([key, v]) => [key.slice(0, MOST_LETTERS), text(v, `${key.slice(0, MOST_WORDS)} in ${what}`)]));

function connectAsk(args: Obj, catalog: Catalog): ConnectAsk {
  const board = text(args.board, 'board');
  // By the name it has in the app, where that is no name on a drawing: "DC motor".
  const called = (name: string) => catalog.entries().find((e) => e.partNumber.toLowerCase() === name.trim().toLowerCase())?.id;
  const parts = list(args.parts, 'parts', MOST_MODULES).map((y, i) => {
    const p: Obj = typeof y === 'string' ? { part: y } : entry(y, `Part ${i + 1}`);
    const part = text(p.part, `Part ${i + 1}`);
    return {
      part: matchPart(part, catalog).entry?.id ?? called(part) ?? part,
      ...(p.ref === undefined || p.ref === '' ? {} : { ref: text(p.ref, `The ref of part ${i + 1}`) }),
      ...(p.labels === undefined || p.labels === '' ? {} : { labels: text(p.labels, `The labels of part ${i + 1}`) }),
      ...(p.jumpers === undefined ? {} : { jumpers: named(p.jumpers, `the jumpers of part ${i + 1}`) }),
    };
  });
  if (!parts.length) refuse('Give at least one part in "parts".');
  const kept = args.kept === undefined ? undefined : entry(args.kept, 'kept');
  const volts = kept?.volts === undefined ? {} : Object.fromEntries(Object.entries(entry(kept.volts, 'volts in kept')).filter((x): x is [string, number] => typeof x[1] === 'number' && Number.isFinite(x[1])));
  const ask: ConnectAsk = {
    board: matchPart(board, catalog).entry?.id ?? board,
    parts: parts.map(({ part, ref }) => ({ part, ...(ref ? { ref } : {}) })),
    pins: named(args.pins, 'pins'),
    ...(kept ? { kept: { pins: named(kept.pins, 'pins in kept'), volts, feeds: named(kept.feeds, 'feeds in kept'), rails: named(kept.rails, 'rails in kept') } } : {}),
  };
  // Each part's answers go by its name, which it may only get now. The labels can be given as they are printed.
  const refs = connect({ board: ask.board, parts: ask.parts }, catalog).refs;
  const said = asInCatalog({ format: CIRCUIT_FORMAT, title: '', supplies: [], nets: [], parts: parts.map(({ part, labels }, i) => ({ ref: refs[i], kind: 'ic' as const, part, ...(labels ? { labels } : {}) })) }, catalog).parts;
  return { ...ask, parts: parts.map(({ part }, i) => ({ part, ref: refs[i] })), answers: Object.fromEntries(parts.map(({ jumpers }, i) => [refs[i], { ...(said[i].labels ? { labels: said[i].labels } : {}), ...(jumpers ? { jumpers } : {}) }])) };
}

// What the screen lists under "You also need", each once, with how many: batteries, a supply, resistors and jumper
// wires.
function needOf({ added, circuit, femaleWires }: ConnectResult, names: Names): { name: string; count: number }[] {
  const count = new Map<string, number>();
  for (const p of added) {
    const ohms = p.kind === 'resistor' ? parseValue(p.value ?? '') : undefined;
    const name = ohms === undefined ? names.of(p.ref) : `${formatOhms(ohms)} resistor`;
    count.set(name, (count.get(name) ?? 0) + 1);
  }
  for (const s of circuit.supplies.filter((x) => x.volts > 0)) count.set(`${s.volts} V supply`, 1);
  if (femaleWires) count.set('Female-to-male jumper wire', femaleWires);
  return [...count].map(([name, n]) => ({ name, count: n }));
}

async function connectParts(args: Obj, { library: { catalog }, site }: ToolContext) {
  const ask = connectAsk(args, catalog);
  const first = connect(ask, catalog);
  // Nothing is built yet where no wires were to be kept: then the search over all the parts at once is as good.
  const result: ConnectResult = first.canMove && !ask.kept ? rearrange(ask, catalog) : first;
  const { circuit, wires, reasons, problems, added, kept } = result;
  const wired = circuit.nets.length > 0;
  const names = namesFor(result.all, catalog);
  // One that is answered stays on the screen to be changed. Here the user has said it already.
  const asked = result.questions.filter((q) => !('places' in q && (q.answered || q.forced)));
  const questions = ofModules(asked.filter((q): q is LabelsAsk => 'sets' in q), asked.filter((q): q is JumperAsk => 'places' in q)).map((q) => ({ ...q, name: names.of(q.ref!) }));
  const notes = result.questions.flatMap((q) => ('places' in q && q.forced ? [q.forced] : []));
  const checks = wired ? checksOf(circuit, catalog, names) : [];
  const link = wired ? await linkTo(circuit, site) : undefined;
  const pins = pinBlock(result);
  const need = needOf(result, names);
  // Wired as it is, the user may still want it the other way.
  const settled = asked.every((q) => 'optional' in q && q.optional);
  return {
    wires: wires.map((g) => ({
      ref: g.ref,
      part: g.part,
      name: g.name,
      wires: g.rows.map((r) => {
        const why = reasons.filter((x) => x.pin === `${g.ref}.${r.pin}`).map((x) => x.text);
        return { label: r.label, to: r.at, pin: r.to, ...(r.by ? { through: r.by.map(names.of) } : {}), ...(why.length ? { why: why.join(' ') } : {}) };
      }),
      ...(g.asks ? { waits: 'for the answer to its question' } : {}),
    })),
    ...(result.notices.length ? { moved: result.notices.map((n) => n.message) } : {}),
    problems: problems.map(({ code, refs, message }) => ({ code, message, ...(refs.length ? { refs } : {}) })),
    ...(questions.length ? { questions } : {}),
    ...(notes.length ? { notes } : {}),
    ...(added.length ? { added: added.map((p) => ({ ref: p.ref, name: names.of(p.ref), kind: p.kind, value: p.value })) } : {}),
    ...(need.length ? { need } : {}),
    ...(pins ? { pins } : {}),
    checks,
    circuit,
    kept,
    ...(result.canMove ? { canMove: 'More of the parts can be wired if other wires move: call again without "kept", once the user agrees to rebuild.' } : {}),
    ...(link ? { link } : {}),
    next: (result.notices.length ? 'First tell the user each line of "moved": wires they may have built have to move before new ones go in. ' : '') + (questions.length && settled && !problems.length
      ? 'It is wired by the choice named in "now" of each question. If the user wants the other, call connect_parts again with all the parts, each with its "ref", and that answer. Then give "circuit" to plan_breadboard.'
      : questions.length
      ? 'Ask the user the questions, then call connect_parts again with all the parts, each with its "ref", and the answers.'
      : problems.length
        ? 'Tell the user about each problem. What is wired can go into plan_breadboard as it is.'
        : 'Give "circuit" to plan_breadboard for the holes and the steps, or give the user the link.'),
  };
}

// --- import_schematic ---

// A file's notes speak of the Check screen, which comes next on the site: "Type the value on the next
// screen." Here the circuit itself is what is changed.
const here = (note: string): string => note.replaceAll('on the next screen', 'in the circuit');

// A reading's notes and doubts, and what to do next.
function imported(from: string, result: ReadingResult, left: string[] = []) {
  const doubts = result.circuit.doubts?.length ?? 0;
  return {
    from,
    circuit: result.circuit,
    notes: result.notes.map(here),
    ...(left.length ? { left: left.map(here) } : {}),
    next: left.length
      ? 'Parts of the file were left out (see left), so the circuit is not complete. Tell the user, and add them or have the user decide to build without them, before plan_breadboard.'
      : doubts
        ? `Check it with check_circuit, and show the user the notes. ${settle(result.circuit.doubts!)}`
        : 'Check it with check_circuit, and show the user the notes.',
  };
}

// What the site asks about its own reading of a photo (read-flow.ts), in the same order. Only a
// capacitor's unusual value is left as read, with a note (askUnusual).
function asSiteReads(read: ReadingResult, raw: unknown, catalog: Catalog): ReadingResult {
  const result = askVolts(askCommon(askReversed(askUnusual({ ...read, circuit: groundToMinus(read.circuit) }), catalog), catalog), catalog);
  // The site turns such a page upright and reads it again. Here only the client can.
  const turn = isObj(raw) && (raw.turn === 90 || raw.turn === 180 || raw.turn === 270) ? raw.turn : undefined;
  return turn ? { ...result, notes: [`The page lies turned in the picture. If you can, turn it ${turn} degrees clockwise and read it again: read turned, legs are easily mixed up.`, ...result.notes] } : result;
}

function importOne(args: Obj, catalog: Catalog) {
  if (args.reading !== undefined) {
    if (args.text !== undefined) refuse('Give a file or a reading, not both.');
    let reading = args.reading;
    if (typeof reading === 'string') {
      try {
        reading = JSON.parse(reading);
      } catch {
        refuse('The reading must be a JSON object.');
      }
    }
    return imported('photo', asSiteReads(checkReading(reading, catalog), reading, catalog));
  }
  if (typeof args.text !== 'string' || !args.text.trim()) refuse('Give the schematic file in "text" and its name in "name", or a reading of a photo in "reading".');
  const name = typeof args.name === 'string' && args.name.trim() ? args.name.trim() : guessName(args.text as string);
  // A .sch is told by importSchematic what to do: KiCad 5 and older saved those.
  if (!/\.(asc|kicad_sch|sch)$/i.test(name) && !isNetlistFile(name)) refuse('The file must be an LTspice .asc, a KiCad .kicad_sch or a SPICE netlist (.cir, .net or .sp).');
  const extra = (key: 'symbols' | 'models', what: string, fits: (file: string) => boolean, not: string) =>
    args[key] === undefined
      ? []
      : list(args[key], key, 50).map((y, i) => {
          const s = entry(y, `${what} ${i + 1}`);
          const file = text(s.name, `The name of ${what.toLowerCase()} ${i + 1}`, 200);
          if (!fits(file)) refuse(`${file} is not ${not}.`);
          if (typeof s.text !== 'string') refuse(`${file} needs its text.`);
          return { name: file, text: s.text as string };
        });
  const symbols = extra('symbols', 'Symbol file', (f) => /\.asy$/i.test(f), 'an .asy symbol file');
  const models = extra('models', 'Model file', (f) => isModelFile(f) || isNetlistFile(f), 'a model file (.lib, .sub or .mod)');
  const files = [{ name, text: args.text as string }, ...symbols, ...models];
  if (files.reduce((n, f) => n + f.text.length, 0) > LARGEST_FILE) refuse('The files are too big for a schematic.');
  const { from, left, ...result } = importSchematic(files, catalog);
  return imported(from, result, left);
}

// A file sent without its name: KiCad's start with what they are, and a netlist is lines of parts
// (R1 1 2 1k) or SPICE's own commands.
const guessName = (text: string) =>
  /^\s*\(kicad_sch\b/.test(text)
    ? 'schematic.kicad_sch'
    : /^\s*EESchema\b/.test(text)
      ? 'schematic.sch'
      : /^\s*Version\s+4/.test(text)
        ? 'schematic.asc'
        : /^\s*\.(end|tran|op|ac|dc|subckt|model|include|lib|title)\b/im.test(text) || (text.match(/^\s*[RCLDQMVX]\w*\s+\S+\s+\S+/gim)?.length ?? 0) >= 2
          ? 'schematic.cir'
          : '';
