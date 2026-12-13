// The four tools of the MCP server (mcp.ts): what an AI client can ask of CircuitPlan. Nothing here
// guesses a pin. A catalog part only ever gets its pins from the verified catalog, a photo is read
// by the client's own model and checked here like any other reading, and every circuit goes through
// the same checks and the same placer as on the site.

import { printedHole, printedRow } from '../core/src/board.ts';
import type { Hole, Lettering, Point, RowLetter } from '../core/src/board.ts';
import { checkedBy, createCatalog } from '../core/src/catalog.ts';
import type { Catalog, CatalogEntry } from '../core/src/catalog.ts';
import { electricalChecks } from '../core/src/checks.ts';
import type { CheckResult } from '../core/src/checks.ts';
import { CIRCUIT_FORMAT, PART_KINDS } from '../core/src/circuit.ts';
import type { Circuit, Doubt, PartKind } from '../core/src/circuit.ts';
import { askUnusual } from '../core/src/compare.ts';
import { ImportError, importSchematic, LARGEST_FILE } from '../core/src/import.ts';
import { matchPart } from '../core/src/naming.ts';
import { isModelFile, isNetlistFile } from '../core/src/spice.ts';
import { placeCircuit, PlacementError } from '../core/src/place.ts';
import type { Placement } from '../core/src/place.ts';
import { READING_PROMPT, READING_SCHEMA } from '../core/src/reading-prompt.ts';
import { checkReading, ReadingError } from '../core/src/reading.ts';
import type { ReadingResult } from '../core/src/reading.ts';
import { fromShareCode, toShareCode } from '../core/src/share.ts';
import { buildSteps } from '../core/src/steps.ts';
import type { BuildStep, KitItem } from '../core/src/steps.ts';
import { supplyIssues, validateCircuit } from '../core/src/validate.ts';
import type { Issue } from '../core/src/validate.ts';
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
speakers and boards such as an Arduino.`;

const PINS_IN_WORDS = `Each pin is "REF.PIN".
- resistor, capacitor, inductor, photoresistor, thermistor, diac, lamp: "1" and "2" (either way round).
- capacitor-polarized and microphone: "+" and "-".
- battery: "+" and "-", with its voltage as value ("9V"). It stays off the breadboard: its leads clip onto the rails.
- led, diode, zener, photodiode: "A" and "K". The triangle of a diode, LED or photodiode points from A to K; an LED's longer leg is A.
- phototransistor: "C" and "E" (the arrow is on E).
- kind "ic": the pin names find_part gives for that part ("U1.TRIG", "Q1.B", "RV1.W"). Never work out a pin from your own knowledge of the part: when a schematic
  prints pin numbers, find_part says which name each number is.
Leave out pins with no wire.`;

export const CIRCUIT_IN_WORDS = `The circuit format ("circuitplan/circuit@0"):
- parts: one entry per part: ref as printed (R1, C2, D1, U1, Q1), kind, value, and for kind "ic" the catalog id in "part".
  kind is ${KINDS_IN_WORDS}
  value: resistors, capacitors and inductors need one, as printed ("4k7", "10u", "100n", "1m"). For an LED, its colour.
- nets: one entry per electrical node, every pin joined by lines, dots or the same net label: { "name", "pins" }. ${PINS_IN_WORDS}
  Every net joins at least two pins, except the net of a supply.
- supplies: every bench supply, { "net", "volts" }, ground included as 0 V. Each one's net is in nets. A battery is a part (kind "battery"),
  not a supply: CircuitPlan works out the voltages it gives, and without a ground its minus is ground.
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
          pins: { type: 'array', items: { type: 'string' }, description: '"REF.PIN": "R1.1", "C1.+", "D1.A", "Q1.B", "U1.TRIG". For kind "ic", only the pin names find_part gives.' },
        },
      },
    },
    terminals: {
      type: 'array',
      description: 'Names printed at the end of a wire (VIN, A, OUT), each with a pin on that wire. Optional.',
      items: { type: 'object', required: ['name', 'pin'], properties: { name: { type: 'string' }, pin: { type: 'string' } } },
    },
    doubts: {
      type: 'array',
      description: 'Connections import_schematic was not sure about. Settle each one, then leave it out: plan_breadboard takes no circuit with doubts.',
      items: { type: 'object', properties: { pins: { type: 'array', items: { type: 'string' } }, note: { type: 'string' }, away: { type: 'array', items: { type: 'string' } } } },
    },
    layout: { type: 'object', description: 'Where each part sat on the schematic, as import_schematic gave it. Keep it as it came; it only changes how circuitplan.com draws the schematic.' },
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
by a person too). Gives the catalog id to use as "part" in a circuit,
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
a reversed LED or electrolytic capacitor, an LED without a resistor, a chip with no power or too much voltage, and more. "issues" must be fixed before plan_breadboard.
"checks" are about what happens when power goes on: danger means a part is likely to be damaged, warning that the circuit likely won't work. Tell the user about both.

${CIRCUIT_IN_WORDS}`,
    inputSchema: { type: 'object', required: ['circuit'], properties: { circuit: CIRCUIT_SCHEMA } },
    annotations: HANDS_OFF,
  },
  {
    name: 'plan_breadboard',
    title: 'Plan the breadboard',
    description: `Lay a circuit out on a full-size solderless breadboard (830 holes). The same circuit always gives the same board, and a second, separate check goes over it: a
layout that fails it is never given. "checks" repeats check_circuit's dangers and warnings. Gives the hole of
every leg and every wire, the build steps in order (parts list, rails, chips, parts, wires, a check before power and what the circuit should do), and a circuitplan.com link
that opens the circuit, its check and the 3D build step by step. The circuit must have no issues and no doubts left in check_circuit; it uses the same format.
Jumper wires unless "wires" is "flat": wires cut to length that lie on the board along its rows and columns, each step giving its length and shape. A circuit too crowded
for flat wires comes with jumper wires, and "note" says so. On many full-size boards each rail stops in the middle: a rail used on both sides of the middle gets a wire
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
back as notes, and connections that are unsure as doubts.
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
}

export async function callTool(name: string, args: Record<string, unknown>, context: ToolContext): Promise<Outcome> {
  try {
    if (name === 'find_part') return { result: findPart(args, context.library) };
    if (name === 'check_circuit') return { result: checkCircuit(args, context.library.catalog) };
    if (name === 'plan_breadboard') return { result: await planBreadboard(args, context) };
    if (name === 'import_schematic') return { result: importOne(args, context.library.catalog) };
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
      number: p.number,
      name: p.name,
      type: p.type,
      ...(p.unit !== undefined ? { unit: p.unit } : {}),
      ...(p.optional ? { optional: true } : {}),
      ...(p.volts !== undefined ? { volts: p.volts } : {}),
      ...(p.joined ? { joined: p.joined } : {}),
      ...(p.reserved ? { reserved: true } : {}),
    })),
    ...(e.printedAs ? { printedAs: e.printedAs } : {}),
    ...(e.note ? { note: e.note } : {}),
    ...(e.limits ? { limits: e.limits } : {}),
    datasheet: { title, document, revision, url, page: pinoutPage, view: pinoutView, where: pinoutReference },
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
    const text = [e.id, e.partNumber, ...(e.printedAs ?? []), e.description, e.manufacturer, e.family ?? '', e.gate ?? '', e.polarity ?? '', e.common ? `common ${e.common}` : '', e.package.type]
      .join(' ')
      .toLowerCase();
    const bare = text.replaceAll('-', '');
    const found = asked.filter((w) => text.includes(w) || bare.includes(w.replaceAll('-', ''))).length;
    if (found < asked.length) return 0;
    // Then a part number that is the asked number with a maker's letters around it (NE555P for 555),
    // and the part used for a gate drawn without one.
    const numbered = asked.filter((w) => /\d/.test(w) && names.some((n) => n.replace(/^[A-Z]+/, '').startsWith(code(w)))).length;
    return (wanted.length >= 3 && names.some((n) => n.includes(wanted)) ? 500 : 0) + found * 2 + numbered + (e.usual ? 1 : 0);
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

function text(x: unknown, what: string, most = 80): string {
  if (typeof x === 'number' && Number.isFinite(x)) return String(x);
  if (typeof x !== 'string' || !x.trim()) return refuse(`${what} must be text.`);
  if (x.length > most) return refuse(`${what} is too long.`);
  return x.trim();
}

function list(x: unknown, what: string, most: number): unknown[] {
  if (!Array.isArray(x)) return refuse(`${what} must be a list.`);
  if (x.length > most) return refuse(`${what} has more than ${most} entries, far more than a breadboard holds.`);
  return x;
}

const entry = (x: unknown, what: string): Obj => (isObj(x) ? x : refuse(`${what} must be an object.`));

const NOT_A_KIND = (kind: string) =>
  `"${kind}" is not a kind of part. Use one of ${PART_KINDS.join(', ')}. A chip, transistor, potentiometer, button, switch, relay, display or board is kind "ic", with its catalog id from find_part in "part".`;

// Built up again field by field: whatever else was sent is left behind, apart from the layout, which
// only goes into the link (and is left out of it if the site can't read it).
export function circuitFrom(raw: unknown): Circuit {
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
    const ref = text(p.ref, `The ref of part ${i + 1}`, 40);
    const kind = text(p.kind, `The kind of ${ref}`, 40);
    if (!(PART_KINDS as readonly string[]).includes(kind)) refuse(`${ref}: ${NOT_A_KIND(kind)}`);
    return {
      ref,
      kind: kind as PartKind,
      ...(p.value === undefined || p.value === '' ? {} : { value: text(p.value, `The value of ${ref}`, 40) }),
      ...(p.part === undefined || p.part === '' ? {} : { part: text(p.part, `The part of ${ref}`, 40) }),
    };
  });
  if (!parts.length) refuse('The circuit has no parts.');
  const nets = list(c.nets, 'nets', MOST_PINS).map((y, i) => {
    const n = entry(y, `Net ${i + 1}`);
    const name = text(n.name, `The name of net ${i + 1}`, 40);
    return { name, pins: list(n.pins, `The pins of net ${name}`, MOST_PINS).map((p) => text(p, `A pin of net ${name}`)) };
  });
  const supplies = list(c.supplies ?? [], 'supplies', 20).map((y, i) => {
    const s = entry(y, `Supply ${i + 1}`);
    const net = text(s.net, `The net of supply ${i + 1}`, 40);
    if (typeof s.volts !== 'number' || !Number.isFinite(s.volts) || Math.abs(s.volts) > 1000) refuse(`Supply ${net} needs its voltage in "volts", as a number.`);
    return { net, volts: s.volts as number };
  });
  const terminals = c.terminals === undefined ? undefined : list(c.terminals, 'terminals', 100).map((y, i) => {
    const t = entry(y, `Terminal ${i + 1}`);
    return { name: text(t.name, `The name of terminal ${i + 1}`, 40), pin: text(t.pin, `The pin of terminal ${i + 1}`) };
  });
  const doubts = c.doubts === undefined ? undefined : list(c.doubts, 'doubts', MOST_PINS).map((y, i): Doubt => {
    const d = entry(y, `Doubt ${i + 1}`);
    const pins = list(d.pins, `The pins of doubt ${i + 1}`, 2).map((p) => text(p, `A pin of doubt ${i + 1}`));
    if (pins.length !== 2) refuse(`Doubt ${i + 1} must name two pins.`);
    return {
      pins: [pins[0], pins[1]],
      note: typeof d.note === 'string' ? d.note.slice(0, 300) : '',
      ...(d.away === undefined ? {} : { away: list(d.away, `The pins of doubt ${i + 1}`, MOST_PINS).map((p) => text(p, `A pin of doubt ${i + 1}`)) }),
    };
  });
  return {
    format: CIRCUIT_FORMAT,
    title: typeof c.title === 'string' && c.title.trim() ? c.title.trim().slice(0, 200) : 'My circuit',
    supplies,
    parts,
    nets,
    ...(terminals ? { terminals } : {}),
    ...(isObj(c.layout) ? { layout: c.layout as unknown as Circuit['layout'] } : {}),
    ...(doubts?.length ? { doubts } : {}),
  };
}

// --- check_circuit ---

const issueOut = ({ code, message, ref, pin, net }: Issue) => ({ code, message, ...(ref ? { ref } : {}), ...(pin ? { pin } : {}), ...(net ? { net } : {}) });

const SETTLE = 'Settle each doubt by looking at the schematic again or asking the user. To keep the connection, take the doubt out of "doubts". To remove it, take the pins in its "away" list (or else its second pin) out of that net, into a net of their own, and take the doubt out.';

// A circuit too broken to say anything about its electricity (a pin of a part that isn't there) is
// left at its issues.
function checksOf(circuit: Circuit, catalog: Catalog): CheckResult[] {
  try {
    return electricalChecks(circuit, catalog);
  } catch {
    return [];
  }
}

function checkCircuit(args: Obj, catalog: Catalog) {
  const circuit = circuitFrom(args.circuit);
  const issues = [...validateCircuit(circuit, catalog), ...supplyIssues(circuit, catalog)];
  const checks = checksOf(circuit, catalog);
  const doubts = circuit.doubts ?? [];
  const danger = checks.some((c) => c.severity === 'danger');
  const next = issues.length
    ? 'Fix the issues, then check again. find_part gives the right ids and pin names.'
    : doubts.length
      ? SETTLE
      : danger
        ? 'It can be laid out, but tell the user about the dangers first: power on as it is and a part is likely to be damaged.'
        : 'Ready for plan_breadboard.';
  return { ok: !issues.length && !doubts.length && !danger, issues: issues.map(issueOut), doubts, checks, next };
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
  if (s.checklist) parts.push(...s.checklist.map((line) => `[ ] ${sentence(line)}`));
  if (s.finish) {
    parts.push(...s.finish.see.map(sentence));
    if (s.finish.look.length) parts.push(`If it doesn't: ${s.finish.look.map(sentence).join(' ')}`);
  }
  return parts.join(' ');
}

function railName(rail: string, placement: Placement): string {
  const supply = placement.supplies.find((s) => s.net === placement.rails[rail as keyof Placement['rails']]);
  const volts = supply ? ` (${supply.volts === 0 ? 'ground' : `${supply.volts > 0 ? '+' : ''}${supply.volts} V`})` : '';
  return `${rail.startsWith('top') ? 'top' : 'bottom'} ${rail.endsWith('+') ? 'red' : 'blue'} rail${volts}`;
}

// What a wire from one half of a rail to the other is for.
const JOIN_NOTE = 'Joins the two halves of a rail: on many full-size boards each rail stops in the middle, where its red or blue line has a gap. On a board whose lines run on without a gap it can be left out.';

const where = (p: Point, placement: Placement, lettering: Lettering): string =>
  p.kind === 'hole' ? printedHole(p, lettering) : p.kind === 'rail' ? `${railName(p.rail, placement)} by column ${p.col}` : `${p.ref} socket ${p.mark}`;

// Which lettering the holes are named in, and whether it was asked for or assumed.
function rowsSaid(lettering: Lettering, given: boolean): string {
  const row = (r: RowLetter) => printedRow(r, lettering);
  const said = `Holes are named as on a board with rows ${row('a')} to ${row('e')} above the center channel and ${row('f')} to ${row('j')} below it, held so that its numbers grow from left to right.`;
  if (given) return said;
  return `No "lettering" was given, so it is assumed. ${said} Boards are lettered both ways, and on the other kind these names point to the mirror image of the layout: ask the user whether row a or row j is at the top of theirs, and if it is j, plan again with "lettering": "j-top".`;
}

// The link that opens the circuit on the site, with flat wires if the board has them. The site
// reads a link carefully and turns away any it can't; then the drawing of the schematic is left
// out, and it is drawn afresh.
async function linkTo(circuit: Circuit, site: string, catalog: Catalog, flat = false): Promise<string | undefined> {
  const { layout: _, ...plain } = circuit;
  for (const c of circuit.layout ? [circuit, plain] : [plain]) {
    try {
      const code = await toShareCode(c);
      await fromShareCode(code, catalog);
      return `${site}/#/c/${code}${flat ? '/flat' : ''}`;
    } catch {
      // Try without the drawing.
    }
  }
  return undefined;
}

async function planBreadboard(args: Obj, { library: { catalog }, site }: ToolContext) {
  const circuit = circuitFrom(args.circuit);
  const issues = [...validateCircuit(circuit, catalog), ...supplyIssues(circuit, catalog)];
  if (issues.length) refuse(`The circuit has issues to fix first (check_circuit lists them): ${issues.map((i) => i.message).join(' ')}`);
  if (circuit.doubts?.length) refuse(`The circuit still has ${circuit.doubts.length === 1 ? 'a doubt' : `${circuit.doubts.length} doubts`}. ${SETTLE}`);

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
  const wrong = verifyPlacement(circuit, catalog, placement);
  if (wrong.length) refuse(`The layout did not pass its second check: ${wrong[0].message}`);
  const steps = buildSteps(circuit, catalog, placement, undefined, lettering);
  const hole = (h: Hole) => printedHole(h, lettering);
  const link = await linkTo(circuit, site, catalog, flat);
  return {
    title: circuit.title,
    board: placement.board.name,
    wireStyle: flat ? 'flat' : 'jumper',
    lettering,
    rows: rowsSaid(lettering, given !== undefined),
    ...(placement.noFlat ? { note: `${placement.noFlat} This board has jumper wires.` } : {}),
    supplies: placement.supplies.map((s) => ({ net: s.net, volts: s.volts, rail: railName(s.rail, placement), ...(s.by ? { from: `${s.by}, over USB` } : {}) })),
    chips: placement.ics.map((ic) => ({ ref: ic.ref, part: ic.part, pins: ic.pins.map((p) => ({ number: p.number, name: p.name, hole: hole(p.hole) })) })),
    parts: placement.parts.map((p) => ({ ref: p.ref, kind: p.kind, ...(p.value ? { value: p.value } : {}), legs: p.legs.map((l) => ({ pin: l.pin, hole: hole(l.hole) })) })),
    ...(placement.beside.length ? { beside: placement.beside.map((b) => ({ ref: b.ref, part: b.part, note: 'Lies on the table beside the breadboard; its wires go onto its header pins.' })) } : {}),
    wires: placement.jumpers.map((j) => ({
      id: j.id,
      net: j.net,
      ...(flat ? { kind: j.path ? 'flat' : 'jumper' } : {}),
      from: where(j.from, placement, lettering),
      to: where(j.to, placement, lettering),
      ...(j.purpose === 'rail-join' ? { note: JOIN_NOTE } : {}),
    })),
    steps: steps.map(stepLine),
    checks: checksOf(circuit, catalog),
    ...(link ? { link } : {}),
  };
}

// --- import_schematic ---

// A reading's notes and doubts, and what to do next.
function imported(from: string, result: ReadingResult, left: string[] = []) {
  const doubts = result.circuit.doubts?.length ?? 0;
  return {
    from,
    circuit: result.circuit,
    notes: result.notes,
    ...(left.length ? { left } : {}),
    next: left.length
      ? 'Parts of the file were left out (see left), so the circuit is not complete. Tell the user, and add them or have the user decide to build without them, before plan_breadboard.'
      : doubts
        ? `Check it with check_circuit. ${SETTLE}`
        : 'Check it with check_circuit, and show the user the notes.',
  };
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
    return imported('photo', askUnusual(checkReading(reading, catalog)));
  }
  if (typeof args.text !== 'string' || !args.text.trim()) refuse('Give the schematic file in "text" and its name in "name", or a reading of a photo in "reading".');
  const name = typeof args.name === 'string' && args.name.trim() ? args.name.trim() : guessName(args.text as string);
  if (!/\.(asc|kicad_sch)$/i.test(name) && !isNetlistFile(name)) refuse('The file must be an LTspice .asc, a KiCad .kicad_sch or a SPICE netlist (.cir, .net or .sp).');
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
    : /^\s*Version\s+4/.test(text)
      ? 'schematic.asc'
      : /^\s*\.(end|tran|op|ac|dc|subckt|model|include|lib|title)\b/im.test(text) || (text.match(/^\s*[RCLDQMVX]\w*\s+\S+\s+\S+/gim)?.length ?? 0) >= 2
        ? 'schematic.cir'
        : '';
