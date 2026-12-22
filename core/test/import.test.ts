import { strict as assert } from 'node:assert';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createCatalog } from '../src/catalog.ts';
import type { Circuit } from '../src/circuit.ts';
import { isMainsNote } from '../src/files.ts';
import { decodeText, importSchematic, ImportError } from '../src/import.ts';
import { libraryId, parseSexpr, partOf, readKicad, spiceValue, voltsInName } from '../src/kicad.ts';
import { readLtspice } from '../src/ltspice.ts';
import { readSpice } from '../src/spice.ts';
import { placeCircuit } from '../src/place.ts';
import { fromShareCode, toShareCode } from '../src/share.ts';
import { buildWith, missingChips } from '../src/stand-in.ts';
import type { Reading } from '../src/reading.ts';
import { supplyIssues, validateCircuit } from '../src/validate.ts';
import { verifyPlacement } from '../src/verify.ts';
import { dcVolts } from '../src/wires.ts';
import { loadCatalogEntries } from './helpers.ts';

const catalog = createCatalog(loadCatalogEntries(), { minReviews: 2 });
const files = new URL('../../fixtures/files/', import.meta.url);
const open = (name: string, extra: { name: string; text: string }[] = []) => importSchematic([{ name, text: readFileSync(new URL(name, files), 'utf8') }, ...extra], catalog);

// Nets as sorted lists of pins, so names and order don't matter. Legs of resistors and plain
// capacitors can be either way round, so only the part is kept.
const connectivity = (c: Circuit) =>
  c.nets
    .map((n) =>
      n.pins
        .map((p) => {
          const ref = p.slice(0, p.indexOf('.'));
          const kind = c.parts.find((x) => x.ref === ref)?.kind;
          return kind === 'resistor' || kind === 'capacitor' ? ref : p;
        })
        .sort()
        .join(' '),
    )
    .sort();

// The nets of a raw reading: label and the ends on it ("R1", "D1.A", "U1.+").
const rawNets = (r: Reading) => r.nets.map((n) => ({ label: n.label, ends: n.pins.map((p) => (p.label ? `${p.ref}.${p.label}` : p.number !== undefined ? `${p.ref}.${p.number}` : p.ref)).sort() }));
const netNamed = (r: Reading, label: string) => rawNets(r).find((n) => n.label === label)?.ends ?? [];

// --- LTspice ---

test('an LTspice LED and resistor on a 9 V source', () => {
  const { circuit, notes } = open('led-resistor.asc');
  assert.deepEqual(connectivity(circuit), ['D1.A R1', 'D1.K', 'R1'].sort());
  assert.deepEqual(circuit.supplies, [{ net: '+9V', volts: 9 }, { net: 'GND', volts: 0 }]);
  assert.equal(circuit.parts.find((p) => p.ref === 'R1')?.value, '470');
  // An LED's value in LTspice is its simulation model, not a colour.
  assert.equal(circuit.parts.find((p) => p.ref === 'D1')?.value, undefined);
  assert.deepEqual(notes, []);
});

test('an LTspice transistor switch becomes the 2N3904 from the catalog', () => {
  const { circuit } = open('transistor-switch.asc');
  assert.equal(circuit.parts.find((p) => p.ref === 'Q1')?.part, '2N3904');
  assert.deepEqual(connectivity(circuit), ['D1.A R2', 'D1.K Q1.C', 'Q1.B R1', 'Q1.E', 'R2'].sort());
  assert.deepEqual(circuit.supplies, [{ net: 'VCC', volts: 5 }, { net: 'GND', volts: 0 }]);
  assert.deepEqual(circuit.terminals, [{ name: 'IN', pin: 'R1.2' }]);
});

test('an LTspice op-amp with split supplies and a sine source', () => {
  const { circuit, notes } = open('opamp-noninverting.asc');
  assert.equal(circuit.parts.find((p) => p.ref === 'U1')?.part, 'LM741CN');
  assert.deepEqual(connectivity(circuit), ['R1', 'R1 R2 U1.IN-', 'R2 U1.OUT', 'U1.V+', 'U1.V-'].sort());
  assert.deepEqual(circuit.supplies, [{ net: 'VCC', volts: 12 }, { net: 'VEE', volts: -12 }, { net: 'GND', volts: 0 }]);
  assert.ok(circuit.terminals?.some((t) => t.name === 'V3 sine source' && t.pin === 'U1.IN+'));
  assert.ok(notes.some((n) => n.includes('LM741CN')));
});

// Where a diode's + and - land for each orientation, worked out by hand from the + pin at
// (16, 0) and the - pin at (16, 64) of LTspice's diode symbol.
const ORIENTATIONS: Record<string, [[number, number], [number, number]]> = {
  R0: [[16, 0], [16, 64]],
  R90: [[0, 16], [-64, 16]],
  R180: [[-16, 0], [-16, -64]],
  R270: [[0, -16], [64, -16]],
  M0: [[-16, 0], [-16, 64]],
  M90: [[0, 16], [64, 16]],
  M180: [[16, 0], [16, -64]],
  M270: [[0, -16], [-64, -16]],
};

test('LTspice symbols land where each orientation puts them', () => {
  for (const [orient, [[ax, ay], [kx, ky]]] of Object.entries(ORIENTATIONS)) {
    const asc = `Version 4\nSHEET 1 880 680\nFLAG ${ax} ${ay} PA\nFLAG ${kx} ${ky} PK\nSYMBOL diode 0 0 ${orient}\nSYMATTR InstName D1\n`;
    const { reading } = readLtspice(asc, 'test');
    assert.deepEqual(netNamed(reading, 'PA'), ['D1.A'], orient);
    assert.deepEqual(netNamed(reading, 'PK'), ['D1.K'], orient);
  }
});

// R1..R6 placed so that their first pins (A) land on the wires below; their second pins are flagged.
const res = (ref: string, x: number, y: number) => `SYMBOL res ${x - 16} ${y - 16} R0\nSYMATTR InstName ${ref}\nFLAG ${x} ${y + 80} ${ref}B\n`;

test('LTspice wires join at their ends and at T-junctions, but not where they only cross', () => {
  const asc = [
    'Version 4',
    'SHEET 1 880 680',
    // A T: a wire from R1 ends on the middle of the wire that R2 is on.
    'WIRE 0 0 160 0',
    'WIRE 80 0 80 64',
    res('R1', 80, 64),
    res('R2', 160, 0),
    // A crossing without a dot: R3's wire and R4's wire are not joined.
    'WIRE 400 -50 400 50',
    'WIRE 350 0 450 0',
    res('R3', 400, 50),
    res('R4', 450, 0),
    // A pin lying on the middle of a wire: R5 is joined to R6.
    'WIRE 560 0 640 0',
    res('R5', 600, 0),
    res('R6', 640, 0),
  ].join('\n');
  const nets = rawNets(readLtspice(asc, 'test').reading).filter((n) => !n.label).map((n) => n.ends.join(' '));
  assert.ok(nets.includes('R1 R2'));
  assert.ok(nets.includes('R3') && nets.includes('R4'));
  assert.ok(nets.includes('R5 R6'));
});

test('LTspice flags with the same name join; a 0 V source is a wire', () => {
  const asc = ['Version 4', 'SHEET 1 880 680', res('R1', 0, 0), 'FLAG 0 0 A', res('R2', 200, 0), 'FLAG 200 0 A', res('R3', 400, 0), 'SYMBOL voltage 384 -16 R0', 'SYMATTR InstName V9', 'SYMATTR Value 0', 'WIRE 400 0 384 0', 'WIRE 384 0 384 -16'].join('\n');
  const read = readLtspice(asc, 'test');
  assert.deepEqual(netNamed(read.reading, 'A'), ['R1', 'R2']);
  // V9 joins R3's pin to the + end of V9 at (384, 0) and its - end at (384, 80).
  assert.ok(read.notes.some((n) => n.startsWith('The 0 V source V9')));
});

test('LTspice values: Meg is mega, M is milli, a parameter is no value, a default value is no value', () => {
  const asc = ['Version 4', 'SHEET 1 880 680', res('R1', 0, 0), 'SYMATTR Value 1Meg', res('R2', 200, 0), 'SYMATTR Value {Rload}', 'SYMBOL cap 400 0 R0', 'SYMATTR InstName C1', 'SYMATTR Value 10µ Rser=0.1', 'SYMBOL cap 500 0 R0', 'SYMATTR InstName C2', 'SYMATTR Value C', res('R3', 600, 0), 'SYMATTR Value 10M', 'SYMBOL cap 700 0 R0', 'SYMATTR InstName C3', 'SYMATTR Value .1'].join('\n');
  const read = readLtspice(asc, 'test');
  const value = (ref: string) => read.reading.parts.find((p) => p.ref === ref)?.value;
  assert.equal(value('R1'), '1M');
  assert.equal(value('R2'), undefined);
  assert.equal(value('C1'), '10µ');
  assert.equal(value('C2'), undefined);
  assert.equal(value('R3'), '10m');
  // A number without a letter stays as written.
  assert.equal(value('C3'), '.1');
  assert.ok(read.flags.some((f) => f.includes('R2 ({Rload})')));
});

test('LTspice sources: stacked supplies, a pulse source, a current source, no ground', () => {
  const stacked = [
    'Version 4',
    'SHEET 1 880 680',
    // V1 from ground to +5, V2 on top of it: +5 and +12.
    'SYMBOL voltage 0 0 R0', 'SYMATTR InstName V1', 'SYMATTR Value 5', 'FLAG 0 96 0',
    'SYMBOL voltage 0 -96 R0', 'SYMATTR InstName V2', 'SYMATTR Value DC 7', 'WIRE 0 16 0 0',
    'FLAG 0 -80 TOP', 'FLAG 0 16 MID',
    res('R1', 200, 0), 'FLAG 200 0 TOP',
    res('R2', 300, 0), 'FLAG 300 0 MID',
    'SYMBOL voltage 400 0 R0', 'SYMATTR InstName V3', 'SYMATTR Value PULSE(0 5 0 1n 1n 1m 2m)', 'FLAG 400 96 0',
    res('R3', 400, 16),
    'SYMBOL current 600 0 R0', 'SYMATTR InstName I1', 'SYMATTR Value 1m', 'FLAG 600 80 0',
    res('R4', 600, 0),
  ].join('\n');
  const read = readLtspice(stacked, 'test');
  assert.deepEqual(read.reading.supplies.sort((a, b) => a.volts - b.volts), [{ label: 'MID', volts: 5 }, { label: 'TOP', volts: 12 }]);
  assert.deepEqual(read.reading.nets.find((n) => n.pins.some((p) => p.ref === 'R3') && n.marks)?.marks, ['V3 pulse source']);
  assert.ok(read.flags.some((f) => f.startsWith('The current source I1')));

  const floating = ['Version 4', 'SHEET 1 880 680', 'SYMBOL voltage 0 0 R0', 'SYMATTR InstName V1', 'SYMATTR Value 9', res('R1', 0, 16)].join('\n');
  const loose = readLtspice(floating, 'test');
  assert.deepEqual(loose.reading.supplies, []);
  assert.ok(loose.flags.some((f) => f.includes('no ground')));
});

// A symbol of the student's own, with the 555's pins named the way LTspice users name them.
const TIMER_ASY = `Version 4
SymbolType BLOCK
RECTANGLE Normal -64 -64 64 64
SYMATTR Prefix X
SYMATTR Value NE555
PIN -64 -32 LEFT 8
PINATTR PinName Trig
PINATTR SpiceOrder 1
PIN -64 0 LEFT 8
PINATTR PinName Thresh
PINATTR SpiceOrder 2
PIN -64 32 LEFT 8
PINATTR PinName Dis
PINATTR SpiceOrder 3
PIN 64 0 RIGHT 8
PINATTR PinName Out
PINATTR SpiceOrder 4
PIN 0 -64 TOP 8
PINATTR PinName Vcc
PINATTR SpiceOrder 5
PIN 0 64 BOTTOM 8
PINATTR PinName Gnd
PINATTR SpiceOrder 6
PIN 32 -64 TOP 8
PINATTR PinName Reset
PINATTR SpiceOrder 7
PIN 64 32 RIGHT 8
PINATTR PinName CV
PINATTR SpiceOrder 8
`;
const TIMER_ASC = ['Version 4', 'SHEET 1 880 680', 'SYMBOL Misc\\\\MyTimer 0 0 R0', 'SYMATTR InstName U1', 'FLAG 0 -64 VCC', 'FLAG 32 -64 VCC', 'FLAG 0 64 0', 'FLAG 64 0 OUT', 'FLAG -64 -32 TRG', 'FLAG -64 0 TRG', res('R1', -200, 0), 'FLAG -200 0 TRG'].join('\n');

test('an LTspice symbol CircuitPlan does not know is named; with its .asy file it is read', () => {
  const without = importSchematic([{ name: 'timer.asc', text: TIMER_ASC }], catalog);
  // Named as in the file, with the folder LTspice keeps it in.
  assert.ok(without.left.some((n) => n.includes('symbol Misc\\MyTimer (U1)') && n.includes('together with MyTimer.asy:') && n.includes('lib\\sym\\Misc ')));
  assert.ok(!without.circuit.parts.some((p) => p.ref === 'U1'));

  const { circuit } = importSchematic([{ name: 'timer.asc', text: TIMER_ASC }, { name: 'MyTimer.asy', text: TIMER_ASY }], catalog);
  assert.equal(circuit.parts.find((p) => p.ref === 'U1')?.part, 'NE555P');
  assert.deepEqual(connectivity(circuit), ['R1 U1.THRES U1.TRIG', 'U1.RESET U1.VCC', 'U1.GND'].sort());
  assert.deepEqual(circuit.layout?.sides?.U1?.left, ['TRIG', 'THRES', 'DISCH']);
});

// --- file handling ---

test('files are read as UTF-16 or the Windows code page when that is what they are', () => {
  // Little-endian UTF-16 with its mark (FF FE) at the start, as LTspice writes it.
  const utf16 = new Uint8Array([0xff, 0xfe, ...[...'Version 4\nSYMBOL res 0 0 R0\n'].flatMap((c) => [c.charCodeAt(0), 0])]);
  assert.equal(decodeText(utf16), 'Version 4\nSYMBOL res 0 0 R0\n');
  assert.equal(decodeText(utf16.subarray(2)), 'Version 4\nSYMBOL res 0 0 R0\n');
  assert.equal(decodeText(new Uint8Array([0x31, 0x30, 0xb5])), '10µ');
  assert.equal(decodeText(new Uint8Array([0xef, 0xbb, 0xbf, 0x41, 0xc2, 0xb5])), 'Aµ');
});

test('files that are not one schematic are turned away with a reason', () => {
  const fails = (list: { name: string; text: string }[], message: RegExp) => assert.throws(() => importSchematic(list, catalog), (e: unknown) => e instanceof ImportError && message.test(e.message));
  fails([{ name: 'notes.txt', text: 'hello' }], /Open an LTspice .asc, a KiCad .kicad_sch or a SPICE netlist/);
  fails([{ name: 'x.asy', text: TIMER_ASY }], /only a symbol/);
  fails([{ name: 'a.asc', text: TIMER_ASC }, { name: 'b.asc', text: TIMER_ASC }], /one schematic at a time/);
  fails([{ name: 'a.asc', text: 'hello' }], /doesn't look like an LTspice schematic/);
  fails([{ name: 'a.kicad_sch', text: 'EESchema Schematic File Version 4' }], /KiCad 5 or older/);
  fails([{ name: 'a.sch', text: 'EESchema Schematic File Version 4' }], /KiCad 5 or older/);
  fails([{ name: 'a.kicad_sch', text: '(kicad_sch (version 1)' }], /couldn't be read/);
  fails([{ name: 'a.kicad_sch', text: '(kicad_sch (version 20231120) (lib_symbols))' }], /no parts/);
});

test('steady voltages and voltages in names', () => {
  assert.equal(dcVolts('5'), 5);
  assert.equal(dcVolts('DC 12'), 12);
  assert.equal(dcVolts('-12V'), -12);
  assert.equal(dcVolts('SINE(0 1 1k)'), undefined);
  assert.equal(dcVolts('AC 1'), undefined);
  assert.equal(voltsInName('+5V'), 5);
  assert.equal(voltsInName('+3V3'), 3.3);
  assert.equal(voltsInName('+3.3V'), 3.3);
  assert.equal(voltsInName('-12V'), -12);
  assert.equal(voltsInName('VCC'), undefined);
  assert.equal(voltsInName('GND'), undefined);
});

// --- KiCad ---

test('a KiCad 555 blinker: power symbols, junctions, a turned resistor and a mirrored LED', () => {
  const { circuit, notes } = open('ne555-blinker.kicad_sch');
  assert.equal(circuit.parts.find((p) => p.ref === 'U1')?.part, 'NE555P');
  assert.deepEqual(connectivity(circuit), ['R1 U1.RESET U1.VCC', 'R1 R2 U1.DISCH', 'C1.+ R2 U1.THRES U1.TRIG', 'C1.- C2 D1.K U1.GND', 'R3 U1.OUT', 'C2 U1.CONT', 'D1.A R3'].sort());
  assert.deepEqual(circuit.supplies, [{ net: '+5V', volts: 5 }, { net: 'GND', volts: 0 }]);
  assert.deepEqual(circuit.terminals, [{ name: 'OUT', pin: 'U1.OUT' }]);
  assert.equal(circuit.parts.find((p) => p.ref === 'D1')?.value, 'red');
  assert.deepEqual(validateCircuit(circuit, catalog), []);
  assert.deepEqual(notes, []);
});

test('a KiCad op-amp drawn with a generic symbol is matched by what its pins do', () => {
  const { circuit } = open('opamp-buffer.kicad_sch');
  assert.equal(circuit.parts.find((p) => p.ref === 'U1')?.part, 'TL071CP');
  assert.deepEqual(connectivity(circuit), ['', 'R1 U1.IN+', 'U1.IN- U1.OUT', 'U1.VCC+', 'U1.VCC-'].sort());
  // V1 is 10 in its Value, V2 dc=10 in its simulation parameters, upside down. Only the sources
  // touch ground, and it is the board's ground all the same: the middle of the two supplies.
  assert.deepEqual(circuit.supplies, [{ net: 'VDD', volts: 10 }, { net: 'VSS', volts: -10 }, { net: 'GND', volts: 0 }]);
  assert.deepEqual(supplyIssues(circuit, catalog), []);
  assert.ok(circuit.terminals?.some((t) => t.name === 'V3 sine source' && t.pin === 'R1.2'));
  const placed = placeCircuit(circuit, catalog);
  assert.deepEqual(verifyPlacement(circuit, catalog, placed), []);
});

test('a ground only sources touch stays ground, in every kind of file, and none is made up', async () => {
  const netlist = (text: string) => importSchematic([{ name: 'g.cir', text }], catalog).circuit;
  // A plus and minus supply around ground, and nothing of the circuit on ground.
  const split = netlist('* split\nV1 vp 0 12\nV2 0 vn 12\nR1 vp mid 10k\nR2 mid vn 10k\n.end\n');
  assert.deepEqual(split.supplies.find((s) => s.volts === 0), { net: 'GND', volts: 0 });
  assert.deepEqual(split.nets.find((n) => n.name === 'GND')?.pins, []);
  assert.deepEqual(supplyIssues(split, catalog), []);
  // It survives a share link.
  assert.deepEqual((await fromShareCode(await toShareCode(split), catalog)).supplies, split.supplies);
  // A circuit with a part on ground keeps its own ground, and only one.
  const own = netlist('* own\nV1 vp 0 5\nR1 vp 0 1k\n.end\n');
  assert.equal(own.supplies.filter((s) => s.volts === 0).length, 1);
  assert.ok(own.nets.find((n) => n.name === own.supplies.find((s) => s.volts === 0)!.net)!.pins.length > 0);
});

// A small KiCad file built in the test.
const kpin = (type: string, x: number, y: number, angle: number, name: string, number: string, hide = false) => `(pin ${type} line (at ${x} ${y} ${angle}) (length 2.54)${hide ? ' (hide yes)' : ''} (name "${name}") (number "${number}"))`;
const klib = (name: string, units: string[][], extra = '') => `(symbol "${name}" ${extra} ${units.map((pins, i) => `(symbol "${name.split(':')[1]}_${i + 1}_1" ${pins.join(' ')})`).join(' ')})`;
const ksym = (libId: string, ref: string, value: string, x: number, y: number, angle = 0, more = '') => `(symbol (lib_id "${libId}") (at ${x} ${y} ${angle}) ${more} (property "Reference" "${ref}") (property "Value" "${value}"))`;
const klabel = (name: string, x: number, y: number) => `(label "${name}" (at ${x} ${y} 0))`;
const kwire = (x1: number, y1: number, x2: number, y2: number) => `(wire (pts (xy ${x1} ${y1}) (xy ${x2} ${y2})))`;
const ksch = (libs: string[], body: string[]) => `(kicad_sch (version 20231120) (generator "eeschema") (lib_symbols ${libs.join(' ')}) ${body.join(' ')})`;

const DIODE = klib('demo:D', [[kpin('passive', -3.81, 0, 0, 'K', '1'), kpin('passive', 3.81, 0, 180, 'A', '2')]]);
const RES = klib('demo:R', [[kpin('passive', 0, 3.81, 270, '~', '1'), kpin('passive', 0, -3.81, 90, '~', '2')]]);
const OPAMP = klib('demo:Generic_Opamp', [[kpin('input', -7.62, 2.54, 0, '+', '1'), kpin('input', -7.62, -2.54, 0, '-', '2'), kpin('power_in', -2.54, 7.62, 270, 'V+', '3'), kpin('power_in', -2.54, -7.62, 90, 'V-', '4'), kpin('output', 7.62, 0, 180, '~', '5')]]);

test("KiCad pins land where they do in KiCad's own demo schematics", () => {
  // Placements and wire ends from KiCad's rectifier and sallen_key demos.
  const sch = ksch(
    [DIODE, RES, OPAMP],
    [
      ksym('demo:D', 'D1', '1N4148', 129.54, 93.98, 180),
      klabel('KSIDE', 133.35, 93.98),
      klabel('ASIDE', 125.73, 93.98),
      ksym('demo:R', 'R1', '1k', 162.56, 109.22, 270),
      klabel('R1_PIN1', 166.37, 109.22),
      klabel('R1_PIN2', 158.75, 109.22),
      ksym('demo:R', 'R2', '1k', 120.65, 93.98 + 100, 90),
      klabel('R2_LEFT', 116.84, 193.98),
      klabel('R2_RIGHT', 124.46, 193.98),
      ksym('demo:Generic_Opamp', 'U1', 'AD8051', 199.39, 111.76, 0),
      klabel('PLUS', 191.77, 109.22),
      klabel('MINUS', 191.77, 114.3),
      klabel('VPOS', 196.85, 104.14),
      klabel('VNEG', 196.85, 119.38),
      klabel('OUTPUT', 207.01, 111.76),
    ],
  );
  const { reading } = readKicad(sch, 'demo', catalog);
  assert.deepEqual(netNamed(reading, 'KSIDE'), ['D1.K']);
  assert.deepEqual(netNamed(reading, 'ASIDE'), ['D1.A']);
  for (const label of ['R1_PIN1', 'R1_PIN2']) assert.deepEqual(netNamed(reading, label), ['R1']);
  for (const label of ['R2_LEFT', 'R2_RIGHT']) assert.deepEqual(netNamed(reading, label), ['R2']);
  assert.deepEqual(netNamed(reading, 'PLUS'), ['U1.+']);
  assert.deepEqual(netNamed(reading, 'MINUS'), ['U1.-']);
  assert.deepEqual(netNamed(reading, 'VPOS'), ['U1.V+']);
  assert.deepEqual(netNamed(reading, 'VNEG'), ['U1.V-']);
  assert.deepEqual(netNamed(reading, 'OUTPUT'), ['U1.out']);
});

test('KiCad mirroring comes after turning', () => {
  const sch = ksch(
    [DIODE],
    [
      ksym('demo:D', 'D1', 'D', 50, 50, 0, '(mirror y)'),
      klabel('K1', 53.81, 50),
      klabel('A1', 46.19, 50),
      ksym('demo:D', 'D2', 'D', 50, 100, 90, '(mirror x)'),
      klabel('K2', 50, 96.19),
      klabel('A2', 50, 103.81),
    ],
  );
  const { reading } = readKicad(sch, 'mirror', catalog);
  assert.deepEqual(netNamed(reading, 'K1'), ['D1.K']);
  assert.deepEqual(netNamed(reading, 'A1'), ['D1.A']);
  assert.deepEqual(netNamed(reading, 'K2'), ['D2.K']);
  assert.deepEqual(netNamed(reading, 'A2'), ['D2.A']);
});

test('KiCad wires: a T joins, a crossing joins only with a dot', () => {
  const sch = ksch(
    [RES],
    [
      // R1 hangs from the middle of a wire that R2 ends on.
      ksym('demo:R', 'R1', '1k', 10, 13.81, 0),
      kwire(10, 10, 10, 0),
      kwire(0, 0, 20, 0),
      ksym('demo:R', 'R2', '1k', 20, -3.81, 0),
      // R3 and R4 cross without a dot; R5 and R6 cross with one.
      ksym('demo:R', 'R3', '1k', 50, -13.81, 0),
      kwire(50, -10, 50, 10),
      ksym('demo:R', 'R4', '1k', 60, -3.81, 0),
      kwire(40, 0, 60, 0),
      ksym('demo:R', 'R5', '1k', 90, -13.81, 0),
      kwire(90, -10, 90, 10),
      ksym('demo:R', 'R6', '1k', 100, -3.81, 0),
      kwire(80, 0, 100, 0),
      '(junction (at 90 0))',
    ],
  );
  const nets = rawNets(readKicad(sch, 'wires', catalog).reading).map((n) => n.ends.join(' '));
  assert.ok(nets.includes('R1 R2'));
  assert.ok(!nets.includes('R3 R4'));
  assert.ok(nets.includes('R5 R6'));
});

test('KiCad chips: units become one chip, hidden power pins join their nets, numbers win', () => {
  const lm358 = klib('Amplifier_Operational:LM358', [
    [kpin('output', 7.62, 0, 180, '~', '1'), kpin('input', -7.62, -2.54, 0, '-', '2'), kpin('input', -7.62, 2.54, 0, '+', '3')],
    [kpin('input', -7.62, 2.54, 0, '+', '5'), kpin('input', -7.62, -2.54, 0, '-', '6'), kpin('output', 7.62, 0, 180, '~', '7')],
    [kpin('power_in', 0, -5.08, 90, 'V-', '4'), kpin('power_in', 0, 5.08, 270, 'V+', '8')],
  ]);
  // A 555 whose supply pins are hidden: they join the nets named VCC and GND.
  const ne555 = klib('Timer:NE555', [[kpin('power_in', 0, -10.16, 90, 'GND', '1', true), kpin('input', -10.16, -2.54, 0, 'TR', '2'), kpin('output', 10.16, 2.54, 180, 'Q', '3'), kpin('power_in', 0, 10.16, 270, 'VCC', '8', true)]]);
  const vdc = klib('Simulation_SPICE:VDC', [[kpin('passive', 0, 5.08, 270, '~', '1'), kpin('passive', 0, -5.08, 90, '~', '2')]]);
  const vcc = klib('power:VCC', [[kpin('power_in', 0, 0, 90, '', '1')]], '(power)');
  const gnd = klib('power:GND', [[kpin('power_in', 0, 0, 270, '', '1')]], '(power)');
  const sch = ksch(
    [lm358, ne555, vdc, vcc, gnd],
    [
      ksym('Amplifier_Operational:LM358', 'U1', 'LM358', 50, 50, 0, '(unit 1)'),
      klabel('O1', 57.62, 50),
      klabel('O1', 42.38, 52.54),
      klabel('IN1', 42.38, 47.46),
      ksym('Amplifier_Operational:LM358', 'U1', 'LM358', 50, 80, 0, '(unit 2)'),
      klabel('IN2', 42.38, 77.46),
      ksym('Amplifier_Operational:LM358', 'U1', 'LM358', 80, 65, 0, '(unit 3)'),
      klabel('+5V', 80, 59.92),
      klabel('GND', 80, 70.08),
      ksym('Timer:NE555', 'U2', 'NE555P', 150, 50, 0),
      klabel('TRIGGER', 139.84, 52.54),
      ksym('Simulation_SPICE:VDC', 'V1', '9', 200, 100, 0),
      ksym('power:VCC', '#PWR1', 'VCC', 200, 94.92),
      ksym('power:GND', '#PWR2', 'GND', 200, 105.08),
    ],
  );
  const { circuit } = importSchematic([{ name: 'chips.kicad_sch', text: sch }], catalog);
  assert.deepEqual(circuit.parts.map((p) => `${p.ref} ${p.part}`).sort(), ['U1 LM358P', 'U2 NE555P']);
  const net = (pin: string) => circuit.nets.find((n) => n.pins.includes(pin));
  assert.deepEqual(net('U1.OUT1')?.pins.sort(), ['U1.IN1-', 'U1.OUT1']);
  assert.equal(net('U1.V+')?.name, '+5V');
  assert.equal(net('U1.V-')?.name, 'GND');
  assert.equal(net('U2.VCC')?.name, 'VCC');
  assert.ok(net('U2.GND')?.pins.includes('U1.V-'));
  assert.deepEqual(circuit.supplies.sort((a, b) => a.volts - b.volts), [{ net: 'GND', volts: 0 }, { net: '+5V', volts: 5 }, { net: 'VCC', volts: 9 }]);
});

test('a KiCad transistor is read by the names of its legs, not the numbers of its symbol', () => {
  // Numbered 1 B, 2 C, 3 E here; a 2N3904's legs are numbered otherwise.
  const q = klib('Transistor_BJT:2N3904', [[kpin('input', -5.08, 0, 0, 'B', '1'), kpin('passive', 2.54, 5.08, 270, 'C', '2'), kpin('passive', 2.54, -5.08, 90, 'E', '3')]]);
  const sch = ksch([q, RES], [ksym('Transistor_BJT:2N3904', 'Q1', '2N3904', 50, 50), klabel('BASE', 44.92, 50), klabel('COLL', 52.54, 44.92), klabel('EMIT', 52.54, 55.08), ksym('demo:R', 'R1', '1k', 30, 53.81), klabel('BASE', 30, 50), ksym('demo:R', 'R2', '1k', 70, 41.11), klabel('COLL', 70, 44.92), ksym('demo:R', 'R3', '1k', 70, 58.89), klabel('EMIT', 70, 55.08)]);
  const { circuit } = importSchematic([{ name: 'q.kicad_sch', text: sch }], catalog);
  assert.equal(circuit.parts.find((p) => p.ref === 'Q1')?.part, '2N3904');
  const net = (name: string) => circuit.nets.find((n) => n.name === name)?.pins.map((p) => (p.startsWith('R') ? p.split('.')[0] : p)).sort();
  assert.deepEqual(net('BASE'), ['Q1.B', 'R1']);
  assert.deepEqual(net('COLL'), ['Q1.C', 'R2']);
  assert.deepEqual(net('EMIT'), ['Q1.E', 'R3']);
});

// A MOSFET from a library made like KiCad's own (the AKL ones from KiCad's plugin manager),
// with its description and keywords. Gate 1, source 2, drain 3; the source on top for a P-MOSFET.
const pcmFet = (lib: string, name: string, about: string, keywords: string, top: 'S' | 'D') =>
  klib(`${lib}:${name}`, [[kpin('input', -5.08, 0, 0, 'G', '1'), kpin('passive', 2.54, top === 'S' ? 5.08 : -5.08, 270, 'S', '2'), kpin('passive', 2.54, top === 'S' ? -5.08 : 5.08, 90, 'D', '3')]], `(property "Reference" "Q") (property "Value" "${name}") (property "Description" "${about}") (property "ki_keywords" "${keywords}")`);

test('a KiCad MOSFET from another transistor library is read as the MOSFET its description says', () => {
  const lib = 'PCM_Transistor_MOSFET_AKL';
  const sch = ksch(
    [
      pcmFet(lib, 'BSS84', 'SOT-23 P-MOSFET enchancement mode transistor, 50V, 130mA, 360mW, Alternate KiCAD Library', 'enchancement mosfet pmosfet p-mosfet pmos p-mos emos emosfet BSS84', 'S'),
      pcmFet(lib, '2N7002', 'SOT-23 N-MOSFET enchancement mode transistor, 60V, 115mA, 200mW, Alternate KiCAD Library', 'enchancement mosfet nmosfet n-mosfet nmos n-mos emos emosfet 2N7002', 'D'),
      RES,
    ],
    [
      // An inverter: the BSS84 from +5V to OUT, the 2N7002 from OUT to ground, both gates on IN.
      ksym(`${lib}:BSS84`, 'Q1', 'BSS84', 50, 50), klabel('+5V', 52.54, 44.92), klabel('OUT', 52.54, 55.08), klabel('IN', 44.92, 50),
      ksym(`${lib}:2N7002`, 'Q2', '2N7002', 50, 80), klabel('OUT', 52.54, 74.92), klabel('GND', 52.54, 85.08), klabel('IN', 44.92, 80),
      ksym('demo:R', 'R1', '10k', 30, 53.81), klabel('IN', 30, 50), klabel('+5V', 30, 57.62),
      ksym('demo:R', 'R2', '10k', 70, 60), klabel('OUT', 70, 56.19), klabel('GND', 70, 63.81),
    ],
  );
  const { circuit } = importSchematic([{ name: 'cmos.kicad_sch', text: sch }], catalog);
  assert.deepEqual(circuit.layout?.symbols, { Q1: 'pmos', Q2: 'nmos' });
  const missing = missingChips(circuit, catalog);
  const offered = Object.fromEntries(missing.map((m) => [m.part, m.choices.map((e) => e.id)]));
  assert.ok(offered.BSS84?.includes('BS250P'), JSON.stringify(offered));
  assert.ok(offered['2N7002']?.includes('2N7000'), JSON.stringify(offered));
  let built = circuit;
  for (const m of missingChips(circuit, catalog)) built = buildWith(built, catalog, m, m.part === 'BSS84' ? 'BS250P' : '2N7000');
  assert.deepEqual(validateCircuit(built, catalog), []);
  assert.deepEqual(verifyPlacement(built, catalog, placeCircuit(built, catalog)), []);
});

test('a symbol from another transistor library needs a description that says N or P', () => {
  const kind = (lib: string, name: string, about: string) => {
    const sch = ksch([pcmFet(lib, name, about, '', 'D')], [ksym(`${lib}:${name}`, 'Q1', name, 50, 50), klabel('A', 52.54, 44.92), klabel('B', 52.54, 55.08), klabel('C', 44.92, 50)]);
    const q = readKicad(sch, 'q', catalog).reading.parts.find((p) => p.ref === 'Q1');
    return `${q?.kind} ${q?.polarity ?? ''}`.trim();
  };
  assert.equal(kind('PCM_Transistor_BJT_AKL', 'MMBT3906', 'SOT-23 PNP transistor, 40V, 200mA'), 'transistor pnp');
  assert.equal(kind('Transistor_FET_Maker', 'XYZ1', '30V N-Channel MOSFET'), 'mosfet n');
  // Nothing in the file says which: it stays a chip, as before.
  assert.equal(kind('PCM_Transistor_MOSFET_AKL', 'XYZ2', 'SOT-23 transistor'), 'ic');
  // A complementary pair says both.
  assert.equal(kind('PCM_Transistor_MOSFET_AKL', 'XYZ3', 'Dual N and P channel MOSFET'), 'ic');
  // Another library's transistor-like description doesn't count.
  assert.equal(kind('MyParts', 'XYZ4', 'N-Channel MOSFET'), 'ic');
});

// KiCad's own Transistor_FET library names its JFETs by part number (J310, 2N5457, BF245A), so
// only the description and keywords say JFET.
test('a JFET from KiCad\'s own FET library is read as the JFET its description says', () => {
  const lib = 'Transistor_FET';
  const kind = (name: string, about: string, keywords = '') => {
    const sch = ksch([pcmFet(lib, name, about, keywords, 'D')], [ksym(`${lib}:${name}`, 'Q1', name, 50, 50), klabel('A', 52.54, 44.92), klabel('B', 52.54, 55.08), klabel('C', 44.92, 50)]);
    const q = readKicad(sch, 'q', catalog).reading.parts.find((p) => p.ref === 'Q1');
    return `${q?.kind} ${q?.polarity ?? ''}`.trim();
  };
  assert.equal(kind('J310', '-25V Vgs, 60mA Id, N-Channel JFET, TO-92', 'N-Channel JFET'), 'jfet n');
  assert.equal(kind('J175', 'P-Channel JFET, TO-92', 'P-Channel JFET'), 'jfet p');
  assert.equal(kind('XYZ5', 'N-JFET transistor', 'n-jfet'), 'jfet n');
  assert.equal(kind('XYZ6', 'P-JFET transistor', 'p-jfet'), 'jfet p');
  // A MOSFET from the same library stays a MOSFET, and one that says nothing stays as before.
  assert.equal(kind('XYZ7', '0.2A Id, 60V Vds, N-Channel MOSFET, TO-92', 'N-Channel MOSFET'), 'mosfet n');
  assert.equal(kind('XYZ8', ''), 'mosfet');
  // A part the catalog knows keeps the catalog's word.
  assert.equal(kind('J113', 'N-Channel MOSFET'), 'jfet n');
  assert.equal(kind('J111', ''), 'jfet n');

  // A source follower: the J310 isn't in the catalog, so JFETs are offered for it.
  const sch = ksch(
    [pcmFet(lib, 'J310', '-25V Vgs, 60mA Id, N-Channel JFET, TO-92', 'N-Channel JFET', 'D'), RES],
    [
      ksym(`${lib}:J310`, 'Q1', 'J310', 50, 50), klabel('+5V', 52.54, 44.92), klabel('OUT', 52.54, 55.08), klabel('IN', 44.92, 50),
      ksym('demo:R', 'R1', '1M', 30, 53.81), klabel('IN', 30, 50), klabel('GND', 30, 57.62),
      ksym('demo:R', 'R2', '1k', 70, 60), klabel('OUT', 70, 56.19), klabel('GND', 70, 63.81),
    ],
  );
  const { circuit } = importSchematic([{ name: 'follower.kicad_sch', text: sch }], catalog);
  assert.deepEqual(circuit.layout?.symbols, { Q1: 'njf' });
  const missing = missingChips(circuit, catalog);
  const offered = missing.find((m) => m.part === 'J310')?.choices.map((e) => e.id) ?? [];
  assert.ok(offered.includes('2N5457'), JSON.stringify(offered));
  assert.ok(offered.every((id) => catalog.entry(id)?.family === 'jfet'), JSON.stringify(offered));
  let built = circuit;
  for (const m of missing) built = buildWith(built, catalog, m, '2N5457');
  assert.deepEqual(validateCircuit(built, catalog), []);
  assert.deepEqual(verifyPlacement(built, catalog, placeCircuit(built, catalog)), []);
});

test('KiCad light sensors and a microphone are read by the names of their legs', () => {
  const pt = klib('Device:Q_Photo_NPN', [[kpin('passive', 2.54, 5.08, 270, 'C', '1'), kpin('passive', 2.54, -5.08, 90, 'E', '2')]]);
  const pd = klib('Device:D_Photo', [[kpin('passive', -3.81, 0, 0, 'K', '1'), kpin('passive', 3.81, 0, 180, 'A', '2')]]);
  const mk = klib('Device:Microphone_Condenser', [[kpin('passive', 0, 5.08, 270, '+', '1'), kpin('passive', 0, -5.08, 90, '-', '2')]]);
  const sch = ksch([pt, pd, mk], [
    ksym('Device:Q_Photo_NPN', 'Q1', 'BPW96', 50, 50), klabel('N1', 52.54, 44.92), klabel('N2', 52.54, 55.08),
    ksym('Device:D_Photo', 'D1', 'BPV10', 30, 30), klabel('N1', 26.19, 30), klabel('N3', 33.81, 30),
    ksym('Device:Microphone_Condenser', 'MK1', 'MIC', 70, 70), klabel('N3', 70, 64.92), klabel('N2', 70, 75.08),
  ]);
  const { circuit } = importSchematic([{ name: 'light.kicad_sch', text: sch }], catalog);
  assert.deepEqual(Object.fromEntries(circuit.parts.map((p) => [p.ref, p.kind])), { Q1: 'phototransistor', D1: 'photodiode', MK1: 'microphone' });
  const net = (name: string) => circuit.nets.find((n) => n.name === name)?.pins.sort();
  assert.deepEqual(net('N1'), ['D1.K', 'Q1.C']);
  assert.deepEqual(net('N2'), ['MK1.-', 'Q1.E']);
  assert.deepEqual(net('N3'), ['D1.A', 'MK1.+']);
});

test('a KiCad battery and lamp are parts, and the battery powers the rails without a ground symbol', () => {
  const bt = klib('Device:Battery_Cell', [[kpin('passive', 0, 5.08, 270, '+', '1'), kpin('passive', 0, -5.08, 90, '-', '2')]]);
  const la = klib('Device:Lamp', [[kpin('passive', 0, 5.08, 270, '~', '1'), kpin('passive', 0, -5.08, 90, '~', '2')]]);
  const sch = ksch([bt, la], [
    ksym('Device:Battery_Cell', 'BT1', '4.5V', 30, 30), klabel('TOP', 30, 24.92), klabel('BOTTOM', 30, 35.08),
    ksym('Device:Lamp', 'LA1', 'Lamp', 60, 30), klabel('TOP', 60, 24.92), klabel('BOTTOM', 60, 35.08),
  ]);
  const { circuit } = importSchematic([{ name: 'torch.kicad_sch', text: sch }], catalog);
  assert.deepEqual(circuit.parts.map(({ ref, kind, value }) => ({ ref, kind, value })), [
    { ref: 'BT1', kind: 'battery', value: '4.5V' },
    { ref: 'LA1', kind: 'lamp', value: undefined },
  ]);
  assert.deepEqual(circuit.supplies, []);
  assert.deepEqual(circuit.nets.find((n) => n.name === 'TOP')?.pins.sort(), ['BT1.+', 'LA1.1']);
  assert.deepEqual(validateCircuit(circuit, catalog), []);
  assert.deepEqual(placeCircuit(circuit, catalog).supplies.map((s) => s.volts), [4.5, 0]);
});

test("KiCad's DIP switch of four is the 206-4, pin by pin", () => {
  const left = [1, 2, 3, 4].map((n) => kpin('passive', -7.62, 3.81 - (n - 1) * 2.54, 0, '~', String(n)));
  const right = [5, 6, 7, 8].map((n) => kpin('passive', 7.62, -3.81 + (n - 5) * 2.54, 180, '~', String(n)));
  const sw = klib('Switch:SW_DIP_x04', [[...left, ...right]]);
  const sch = ksch([sw, RES], [ksym('Switch:SW_DIP_x04', 'SW1', 'SW_DIP_x04', 50, 50), klabel('A', 42.38, 46.19), klabel('B', 57.62, 46.19), ksym('demo:R', 'R1', '10k', 30, 50), klabel('A', 30, 46.19), klabel('B', 30, 53.81)]);
  const { circuit } = importSchematic([{ name: 'dip.kicad_sch', text: sch }], catalog);
  assert.equal(circuit.parts.find((p) => p.ref === 'SW1')?.part, '206-4');
  const net = (name: string) => circuit.nets.find((n) => n.name === name)?.pins.filter((p) => p.startsWith('SW1')).sort();
  assert.deepEqual(net('A'), ['SW1.1']);
  assert.deepEqual(net('B'), ['SW1.8']);
});

test('KiCad odds and ends: no annotation, a missing symbol, sub-sheets, escaped text', () => {
  const sch = ksch([RES], [ksym('demo:R', 'R?', '1k', 0, 0), ksym('demo:R', 'R?', '2k', 20, 0), ksym('demo:Gone', 'U1', 'X', 40, 0), '(sheet (at 0 0) (size 10 10) (property "Sheetname" "Power"))']);
  const read = readKicad(sch, 'odds', catalog);
  assert.deepEqual(read.reading.parts.map((p) => p.ref), ['R1', 'R2']);
  assert.ok(read.notes.some((n) => n.includes("isn't annotated")));
  assert.ok(read.left?.some((f) => f.includes('demo:Gone')));
  assert.ok(read.flags.some((f) => f.includes('sub-sheet') && f.includes('Power')));
  assert.deepEqual(parseSexpr('(a "b \\"c\\"" d)'), ['a', 'b "c"', 'd']);
  // A mark at the start of the file, as some editors save it.
  assert.equal(readKicad(`﻿${sch}`, 'odds', catalog).reading.parts.length, 2);
});

// --- what real files taught (KiCad's demos, LTspice course and hobby files) ---

const two = (name: string, extra = '') => klib(name, [[kpin('passive', 0, 3.81, 270, '~', '1'), kpin('passive', 0, -3.81, 90, '~', '2')]], extra);
const power = (name: string) => klib(`power:${name}`, [[kpin('power_in', 0, 0, 90, '', '1')]], '(power)');

test('KiCad 6 and 7 keep names and values in the top sheet; a sheet opened alone says so', () => {
  const libs = [two('demo:R', '(property "Reference" "R")'), two('demo:C', '(property "Reference" "C")')];
  // On a sheet of a bigger project KiCad 7 writes a bare "U" and no value.
  const body = [ksym('demo:R', 'U', '', 0, 0, 0, '(uuid "a1")'), ksym('demo:C', 'U', '', 20, 0, 0, '(uuid "b2")'), kwire(0, -3.81, 20, -3.81), kwire(0, 3.81, 20, 3.81)];
  const top = ksch(libs, [...body, '(sheet_instances (path "/" (page "1")))', '(symbol_instances (path "/a1" (reference "R7") (unit 1) (value "4k7")) (path "/b2" (reference "C3") (unit 1) (value "100n")))']);
  assert.deepEqual(readKicad(top, 'top', catalog).reading.parts.map((p) => [p.ref, p.value]), [['R7', '4k7'], ['C3', '100n']]);

  const alone = readKicad(ksch(libs, body), 'sheet', catalog);
  assert.deepEqual(alone.reading.parts.map((p) => p.ref), ['R1', 'C1'], 'numbered by what they are, not as U');
  assert.ok(alone.flags.some((f) => f.includes('one sheet of a bigger schematic')));

  // Two parts with one reference that can't be units of one chip.
  const dup = readKicad(ksch([RES], [ksym('demo:R', 'R1', '1k', 0, 0), ksym('demo:R', 'R1', '2k', 20, 0)]), 'dup', catalog);
  assert.deepEqual(dup.reading.parts.map((p) => [p.ref, p.value]), [['R1', '1k'], ['R2', '2k']]);
  assert.ok(dup.notes.some((n) => n.includes('share a reference')));
});

test('KiCad simulation libraries: rescued names, pspice parts, ${SIM.PARAMS} and SPICE values', () => {
  const qnpn = klib('proj:QNPN', [[kpin('passive', 2.54, 5.08, 270, 'C', '1'), kpin('input', -5.08, 0, 0, 'B', '2'), kpin('passive', 2.54, -5.08, 90, 'E', '3')]]);
  const opamp = klib('Simulation_SPICE:OPAMP', [[kpin('input', -7.62, 2.54, 0, '+', '1'), kpin('input', -7.62, -2.54, 0, '-', '2'), kpin('power_in', -2.54, 7.62, 270, 'V+', '3'), kpin('power_in', -2.54, -7.62, 90, 'V-', '4'), kpin('output', 7.62, 0, 180, '~', '5')]]);
  const sch = ksch(
    [two('proj:R-Device'), two('proj:CAP'), two('proj:INDUCTOR'), qnpn, opamp, two('proj:VSIN-Simulation_SPICE')],
    [
      ksym('proj:R-Device', 'R1', '${SIM.PARAMS}', 0, 0, 0, '(property "Sim.Params" "r=4.7k")'),
      ksym('proj:CAP', 'C1', '1UF', 20, 0),
      ksym('proj:INDUCTOR', 'L1', '10mH', 40, 0),
      ksym('proj:QNPN', 'Q1', 'Q2N2222', 60, 0),
      ksym('Simulation_SPICE:OPAMP', 'U1', '${SIM.PARAMS}', 100, 0, 0, '(property "Sim.Params" "POLE=30 GAIN=100k")'),
      ksym('proj:VSIN-Simulation_SPICE', 'V1', 'VSIN', 140, 0, 0, '(property "Sim.Params" "dc=0 ampl=1 f=1k")'),
      kwire(0, 3.81, 140, 3.81),
    ],
  );
  const read = readKicad(sch, 'sim', catalog);
  const part = (ref: string) => read.reading.parts.find((p) => p.ref === ref);
  assert.deepEqual([part('R1')?.kind, part('R1')?.value], ['resistor', '4.7k']);
  assert.deepEqual([part('C1')?.kind, part('C1')?.value], ['capacitor', '1u']);
  assert.deepEqual([part('L1')?.kind, part('L1')?.value], ['inductor', '10mH']);
  assert.deepEqual([part('Q1')?.kind, part('Q1')?.polarity, part('Q1')?.partNumber], ['transistor', 'npn', '2N2222']);
  assert.ok(read.notes.some((n) => n.includes('Q2N2222 as 2N2222')));
  // A generic op-amp with simulation parameters for a value has no part number to show.
  assert.deepEqual([part('U1')?.kind, part('U1')?.gate, part('U1')?.partNumber], ['gate', 'opamp', undefined]);
  assert.equal(part('V1'), undefined, 'the sine source is an open end, not a part');

  const { circuit, notes } = importSchematic([{ name: 'sim.kicad_sch', text: sch }], catalog);
  assert.equal(circuit.parts.find((p) => p.ref === 'Q1')?.part, 'PN2222A');
  assert.ok(notes.some((n) => n.startsWith('U1 is an op-amp with no part number')));
  assert.ok(validateCircuit(circuit, catalog).some((i) => i.message === 'U1 has no part number.'));
});

test('KiCad 6 sources: polarity from the node order, voltage from Spice_Model', () => {
  const vsource = klib('sallen_key_schlib:VSOURCE', [[kpin('input', 0, 5.08, 270, '~', '1'), kpin('input', 0, -5.08, 90, '~', '2')]]);
  const sch = ksch(
    [vsource, power('GND'), RES],
    [
      // Node order "2 1": pin 2, drawn on top, is +.
      ksym('sallen_key_schlib:VSOURCE', 'V1', 'DC 10', 0, 0, 0, '(property "Spice_Primitive" "V") (property "Spice_Node_Sequence" "2 1")'),
      ksym('power:GND', '#PWR1', 'GND', 0, -5.08),
      klabel('TOP', 0, 5.08),
      // No order given: pin 1 is +, as the simulator netlists it.
      ksym('sallen_key_schlib:VSOURCE', 'V2', 'VDC', 20, 0, 0, '(property "Spice_Model" "dc 2.345")'),
      ksym('power:GND', '#PWR2', 'GND', 20, 5.08),
      klabel('MID', 20, -5.08),
      ksym('demo:R', 'R1', '1k', 40, 0),
      klabel('TOP', 40, -3.81),
      klabel('MID', 40, 3.81),
    ],
  );
  const read = readKicad(sch, 'sources', catalog);
  assert.deepEqual(read.reading.supplies, [{ label: 'TOP', volts: 10 }, { label: 'MID', volts: 2.345 }]);
  assert.deepEqual(read.flags, []);
});

test('KiCad: an amplifier with a gain input is no op-amp, and a VSS of unknown voltage is not ground', () => {
  const vca = klib('demo:VCA', [[kpin('input', -7.62, 2.54, 0, '+', '1'), kpin('input', -7.62, -2.54, 0, '-', '2'), kpin('power_in', -2.54, 7.62, 270, 'V+', '3'), kpin('power_in', -2.54, -7.62, 90, 'V-', '4'), kpin('output', 7.62, 0, 180, '~', '5'), kpin('input', 2.54, -7.62, 90, 'VC', '6')]]);
  const wired = readKicad(ksch([vca, RES], [ksym('demo:VCA', 'U1', 'VCA810', 0, 0), klabel('GAIN', 2.54, 7.62), ksym('demo:R', 'R1', '1k', 30, 0), klabel('GAIN', 30, -3.81)]), 'vca', catalog);
  assert.deepEqual([wired.reading.parts[0].kind, wired.reading.parts[0].partNumber], ['ic', 'VCA810']);
  assert.deepEqual(netNamed(wired.reading, 'GAIN'), ['R1', 'U1.VC']);
  // With nothing on that pin, it is drawn as the op-amp it looks like.
  const loose = readKicad(ksch([vca], [ksym('demo:VCA', 'U1', 'VCA810', 0, 0)]), 'vca', catalog);
  assert.equal(loose.reading.parts[0].kind, 'gate');

  const sch = ksch(
    [OPAMP, RES, power('VCC'), power('VSS'), power('GND')],
    [
      ksym('demo:Generic_Opamp', 'U1', 'LM741', 0, 0),
      ksym('power:VCC', '#PWR1', '+9V', -2.54, -7.62),
      ksym('power:VSS', '#PWR2', 'VSS', -2.54, 7.62),
      klabel('IN', -7.62, -2.54),
      klabel('OUT', -7.62, 2.54),
      klabel('OUT', 7.62, 0),
      ksym('demo:R', 'R1', '10k', 30, 0),
      klabel('IN', 30, -3.81),
      ksym('power:GND', '#PWR3', 'GND', 30, 3.81),
    ],
  );
  const read = readKicad(sch, 'vss', catalog);
  assert.ok(read.flags.some((f) => f.includes("doesn't say what voltage VSS")));
  assert.equal(netNamed(read.reading, 'VSS').length, 0, 'no wire is named VSS any more');
  const { circuit } = importSchematic([{ name: 'vss.kicad_sch', text: sch }], catalog);
  assert.ok(!circuit.supplies.some((s) => s.net === 'VSS'));
  assert.ok(circuit.terminals?.some((t) => t.name === 'VSS'), 'VSS is an open end to connect');
});

test('names KiCad and SPICE write: rescued libraries, SPICE values, model names', () => {
  assert.equal(libraryId('v_i_sources:R-Device'), 'Device:R');
  assert.equal(libraryId('v_i_sources:VSIN-Simulation_SPICE'), 'Simulation_SPICE:VSIN');
  assert.equal(libraryId('Device:D_Bridge_+-AA'), 'Device:D_Bridge_+-AA');
  assert.equal(libraryId('Regulator_Linear:LM317_TO-220'), 'Regulator_Linear:LM317_TO-220');
  assert.deepEqual(['1UF', '10NF', '100pF', '1MEG', '1Meg', '1g', '1M', '4k7', '2.2u'].map(spiceValue), ['1u', '10n', '100p', '1M', '1M', '1G', '1M', '4k7', '2.2u']);
  assert.deepEqual(['Q2N2222', 'QBC547', 'LM317_TO-220', 'LM7805_TO220', 'QUAD', 'BC547', '2N3904'].map(partOf), ['2N2222', 'BC547', 'LM317', 'LM7805', 'QUAD', 'BC547', '2N3904']);
  // KiCad 5 rescued symbols of any library, someone's own too.
  assert.equal(libraryId('GluecksraD-rescue:R-!Goody'), '!Goody:R');
  assert.equal(libraryId('GluecksraD-rescue:SW_Push_Dual-!Goody'), '!Goody:SW_Push_Dual');
  assert.equal(libraryId('GluecksraD-rescue:Conn_01x01_Female-Connector'), 'Connector:Conn_01x01_Female');
});

// --- what more real files taught (GitHub hobby projects, KiCad 6 to 10) ---

test('a KiCad relay whose pins carry only numbers is read from its drawing', () => {
  // As KiCad's G5LE-1 and SANYOU_SRD: the coil on the left, the contact that moves (1) at the
  // bottom, the one it rests on drawn filled (4), the one it is pulled to (3). Pin 6 is on the same
  // place as pin 1, as in the G5V-1.
  const relay = klib('Relay:G5LE-1', [
    [
      kpin('passive', 5.08, -7.62, 90, '', '1'),
      kpin('passive', 5.08, -7.62, 90, '', '6'),
      kpin('passive', -5.08, -7.62, 90, '', '2'),
      kpin('passive', 7.62, 7.62, 270, '', '3'),
      kpin('passive', 2.54, 7.62, 270, '', '4'),
      kpin('passive', -5.08, 7.62, 270, '', '5'),
      '(polyline (pts (xy 2.54 5.08) (xy 2.54 2.54) (xy 3.175 3.175) (xy 2.54 3.81)) (stroke (width 0) (type default)) (fill (type outline)))',
      '(polyline (pts (xy 5.08 -2.54) (xy 3.175 3.81)) (stroke (width 0.508) (type default)) (fill (type none)))',
    ],
  ]);
  const loads = ([['R1', 'DRIVE', 30], ['R2', 'LAMP', 50], ['R3', 'IDLE', 70]] as const).flatMap(([ref, net, x]) => [ksym('demo:R', ref, '1k', x, 53.81), klabel(net, x, 50), klabel('GND', x, 57.62)]);
  const sch = ksch([relay, RES], [ksym('Relay:G5LE-1', 'K1', 'G5LE-1', 100, 100), klabel('+5V', 94.92, 92.38), klabel('DRIVE', 94.92, 107.62), klabel('+5V', 105.08, 107.62), klabel('LAMP', 107.62, 92.38), klabel('IDLE', 102.54, 92.38), ...loads]);
  const { reading } = readKicad(sch, 'relay', catalog);
  assert.deepEqual(netNamed(reading, '+5V'), ['K1.COIL', 'K1.COM1']);
  assert.deepEqual(netNamed(reading, 'DRIVE'), ['K1.COIL', 'R1']);
  assert.deepEqual(netNamed(reading, 'LAMP'), ['K1.NO1', 'R2']);
  assert.deepEqual(netNamed(reading, 'IDLE'), ['K1.NC1', 'R3']);
  // Built with the relay from the parts list, every wire is there.
  const { circuit, notes } = importSchematic([{ name: 'relay.kicad_sch', text: sch }], catalog);
  const net = (name: string) => circuit.nets.find((n) => n.name === name)?.pins.filter((p) => p.startsWith('K1')).sort();
  assert.deepEqual(net('+5V'), ['K1.COIL1', 'K1.COM1']);
  assert.deepEqual(net('DRIVE'), ['K1.COIL2']);
  assert.deepEqual(net('LAMP'), ['K1.NO1']);
  assert.deepEqual(net('IDLE'), ['K1.NC1']);
  assert.ok(!notes.some((n) => /end of the relay|two COM/.test(n)), notes.join(' | '));
});

test("KiCad symbols from someone's own library, and a chip drawn as an op-amp that the parts list doesn't have", () => {
  const sch = ksch(
    [two('GluecksraD-rescue:R-!Goody', '(property "Reference" "R")'), two('!Goody:ELKO', '(property "Reference" "C")'), two('own:T491C226K006AT', '(property "Reference" "C")'), klib('Amplifier_Audio:TDA2030', [[kpin('input', -7.62, 2.54, 0, '+', '1'), kpin('input', -7.62, -2.54, 0, '-', '2'), kpin('power_in', -2.54, -7.62, 90, 'V-', '3'), kpin('output', 7.62, 0, 180, '~', '4'), kpin('power_in', -2.54, 7.62, 270, 'V+', '5')]])],
    [ksym('GluecksraD-rescue:R-!Goody', 'R1', '1,2k', 0, 0), ksym('!Goody:ELKO', 'C1', '47uF', 20, 0), ksym('own:T491C226K006AT', 'C2', 'T491C226K006AT', 40, 0), ksym('Amplifier_Audio:TDA2030', 'U1', 'TDA2030', 80, 0), kwire(0, 3.81, 80, 3.81)],
  );
  const read = readKicad(sch, 'own', catalog);
  const part = (ref: string) => read.reading.parts.find((p) => p.ref === ref);
  // The references' letters say what the plain ones are; ELKO is German for an electrolytic.
  assert.deepEqual([part('R1')?.kind, part('C1')?.kind, part('C1')?.value], ['resistor', 'capacitor-polarized', '47u']);
  // A symbol named for one part is that part, whatever its letter.
  assert.deepEqual([part('C2')?.kind, part('C2')?.partNumber], ['ic', 'T491C226K006AT']);
  assert.deepEqual([part('U1')?.gate, part('U1')?.partNumber], ['opamp', 'TDA2030']);
  const { notes } = importSchematic([{ name: 'own.kicad_sch', text: sch }], catalog);
  assert.ok(notes.some((n) => n.includes('(TDA2030) is not in our parts list')));
  assert.ok(!notes.some((n) => n.includes('U1 is an op-amp with no part number')));
});

test('KiCad: a chip whose value is a word, a tactile switch, and a wire named with a line over it', () => {
  // Ben Eater's clock module, as drawn by someone: the OR chip's value is "OR", its symbol the part.
  const or = klib('4x_or:CD74AC32E', [[kpin('input', 0, 0, 180, '1A', '1'), kpin('input', 0, -2.54, 180, '1B', '2'), kpin('output', 0, -5.08, 180, '1Y', '3')]]);
  const tact = klib('8BitCPU:TactileSwitch', [[kpin('passive', -5.08, 0, 0, '~', '1'), kpin('passive', 5.08, 0, 180, '~', '4')]], '(property "Reference" "S")');
  const sch = ksch(
    [or, tact, RES],
    [
      ksym('4x_or:CD74AC32E', 'U3', 'OR', 50, 50), klabel('A', 50, 50), klabel('B', 50, 52.54),
      ksym('8BitCPU:TactileSwitch', 'S1', 'TactileSwitch', 80, 50), klabel('A', 74.92, 50), klabel('clk', 85.08, 50),
      // KiCad's ~{clk} is clk with a line over it: another wire.
      ksym('demo:R', 'R1', '1k', 20, 53.81), klabel('clk', 20, 50), klabel('~{clk}', 20, 57.62),
      ksym('demo:R', 'R2', '1k', 30, 53.81), klabel('~{clk}', 30, 50), klabel('B', 30, 57.62),
    ],
  );
  const read = readKicad(sch, 'clock', catalog);
  const part = (ref: string) => read.reading.parts.find((p) => p.ref === ref);
  assert.equal(part('U3')?.partNumber, 'CD74AC32E');
  assert.equal(part('S1')?.kind, 'button');
  assert.deepEqual(netNamed(read.reading, 'clk'), ['R1', 'S1.4']);
  assert.deepEqual(netNamed(read.reading, 'clk_BAR'), ['R1', 'R2']);
});

test("KiCad's SW_SPDT: the contact that moves is B, drawn alone, not C", () => {
  const spdt = klib('Switch:SW_SPDT', [[kpin('passive', 5.08, 2.54, 180, 'A', '1'), kpin('passive', -5.08, 0, 0, 'B', '2'), kpin('passive', 5.08, -2.54, 180, 'C', '3')]]);
  // Turned, as the debouncing switch of a clock module: its common goes to ground.
  const sch = ksch([spdt, RES, power('GND')], [ksym('Switch:SW_SPDT', 'SW1', 'SW_SPDT', 50, 50, 90), ksym('power:GND', '#PWR1', 'GND', 50, 55.08), klabel('TRIG', 47.46, 44.92), klabel('RESET', 52.54, 44.92), ksym('demo:R', 'R1', '1k', 20, 53.81), klabel('TRIG', 20, 50), klabel('RESET', 20, 57.62)]);
  const { reading } = readKicad(sch, 'spdt', catalog);
  assert.deepEqual(netNamed(reading, 'GND'), ['SW1.COM']);
  assert.deepEqual(netNamed(reading, 'TRIG'), ['R1', 'SW1.1']);
  assert.deepEqual(netNamed(reading, 'RESET'), ['R1', 'SW1.3']);
  const { circuit } = importSchematic([{ name: 'spdt.kicad_sch', text: sch }], catalog);
  assert.ok(circuit.nets.find((n) => n.name === 'GND')?.pins.includes('SW1.COM'));
  // A DIP switch of one only opens and closes.
  const dip = klib('Switch:SW_DIP_x01', [[kpin('passive', -7.62, 0, 0, '~', '1'), kpin('passive', 7.62, 0, 180, '~', '2')]]);
  assert.equal(readKicad(ksch([dip], [ksym('Switch:SW_DIP_x01', 'SW1', 'SW_DIP_x01', 0, 0)]), 'dip', catalog).reading.parts[0].kind, 'switch');
});

test('KiCad values as people type them, and a part with both legs on one wire', () => {
  const bt = klib('Device:Battery_Cell', [[kpin('passive', 0, 5.08, 270, '+', '1'), kpin('passive', 0, -5.08, 90, '-', '2')]]);
  const pot = klib('Device:R_Potentiometer_US', [[kpin('passive', 0, 3.81, 270, '1', '1'), kpin('passive', 2.54, 0, 180, '2', '2'), kpin('passive', 0, -3.81, 90, '3', '3')]]);
  // A button of four legs, two of them wired to nothing.
  const sw = klib('Switch:SW_Push_Dual', [[kpin('passive', -5.08, 0, 0, '1', '1'), kpin('passive', 5.08, 0, 180, '2', '2'), kpin('passive', -5.08, -5.08, 0, '3', '3'), kpin('passive', 5.08, -5.08, 180, '4', '4')]]);
  const sch = ksch(
    [bt, pot, sw, two('Device:C'), power('GND')],
    [
      ksym('Device:Battery_Cell', 'BT1', '5V DC', 0, 0), klabel('TOP', 0, -5.08), ksym('power:GND', '#PWR1', 'GND', 0, 5.08),
      ksym('Device:R_Potentiometer_US', 'RV1', 'R_Pot', 30, 0), klabel('TOP', 30, -3.81), klabel('MID', 32.54, 0), ksym('power:GND', '#PWR2', 'GND', 30, 3.81),
      ksym('Device:C', 'C1', '225k/2.2uF', 50, 0), klabel('MID', 50, -3.81), ksym('power:GND', '#PWR3', 'GND', 50, 3.81),
      // A capacitor from ground to ground, as drawn in a real amplifier.
      ksym('Device:C', 'C2', '100n', 70, 0), ksym('power:GND', '#PWR4', 'GND', 70, -3.81), ksym('power:GND', '#PWR5', 'GND', 70, 3.81),
      ksym('Switch:SW_Push_Dual', 'SW1', 'SW_Push_Dual', 100, 0), klabel('TOP', 94.92, 0), klabel('MID', 105.08, 0),
    ],
  );
  const { circuit, notes } = importSchematic([{ name: 'values.kicad_sch', text: sch }], catalog);
  const value = (ref: string) => circuit.parts.find((p) => p.ref === ref)?.value;
  assert.deepEqual([value('BT1'), value('RV1'), value('C1')], ['5V', undefined, '2.2u']);
  assert.ok(!circuit.parts.some((p) => p.ref === 'C2'));
  assert.ok(notes.some((n) => n.includes('Both legs of C2 are on the same wire, so it does nothing. It was left out.')));
  assert.ok(!notes.some((n) => n.includes('one leg too many')), notes.join(' | '));
  assert.ok(!validateCircuit(circuit, catalog).some((i) => i.code === 'UNCONNECTED_PIN' || (i.code === 'MISSING_VALUE' && i.ref === 'BT1')));
});

test('LTspice: odd part names, simulation elements and blocks are told apart', () => {
  const BLOCK_ASY = 'Version 4\nSymbolType BLOCK\nPIN -32 0 LEFT 8\nPINATTR PinName A\nPIN 32 0 RIGHT 8\nPINATTR PinName B\n';
  const asc = [
    'Version 4',
    'SHEET 1 880 680',
    ...['R1', '/', '.'].flatMap((ref, i) => [`SYMBOL res ${i * 100 - 16} -16 R0`, `SYMATTR InstName ${ref}`, 'SYMATTR Value 1k', `FLAG ${i * 100} 0 IN`, `FLAG ${i * 100} 80 0`]),
    'SYMBOL bv 400 0 R0',
    'SYMATTR InstName B1',
    'SYMBOL sw 500 0 R0',
    'SYMATTR InstName S1',
    'SYMBOL myblock 600 0 R0',
    'SYMATTR InstName X1',
  ].join('\n');
  const read = readLtspice(asc, 'odd', { 'myblock.asy': BLOCK_ASY });
  assert.deepEqual(read.reading.parts.map((p) => p.ref), ['R1', 'R2', 'R3']);
  assert.ok(read.notes.some((n) => n.includes('"/", "."') && n.includes("can't name a pin")));
  assert.ok(read.flags.some((f) => f.startsWith('The simulation elements bv (B1), sw (S1) have no part')));
  assert.ok(read.flags.some((f) => f.startsWith('The block myblock (X1) is a schematic of its own')));
  assert.ok(!read.flags.some((f) => f.includes('bv.asy') || f.includes('sw.asy')), 'no symbol file is asked for');
  // A switch a source works is often a button.
  assert.ok(read.flags.some((f) => f.endsWith('If S1 stands for a button or a switch, add one on the next screen.')));
});

test("LTspice's NE555 is read pin by pin, and a VSS with no source is an open end", () => {
  const asc = [
    'Version 4',
    'SHEET 1 880 680',
    'SYMBOL Misc\\\\NE555 0 0 R0',
    'SYMATTR InstName U1',
    'FLAG -112 -96 0',
    'FLAG -112 -32 TRG',
    'FLAG 112 32 TRG',
    'FLAG -112 32 OUT',
    'FLAG -112 96 VCC',
    'FLAG 112 -96 VCC',
    'FLAG 112 -32 DIS',
    'FLAG 112 96 CTL',
    'SYMBOL res 284 -16 R0',
    'SYMATTR InstName R1',
    'SYMATTR Value 1k',
    'FLAG 300 0 VCC',
    'FLAG 300 80 DIS',
    'SYMBOL res 384 -16 R0',
    'SYMATTR InstName R2',
    'SYMATTR Value 10k',
    'FLAG 400 0 DIS',
    'FLAG 400 80 TRG',
    'SYMBOL cap 484 0 R0',
    'SYMATTR InstName C1',
    'SYMATTR Value 10u',
    'FLAG 500 0 TRG',
    'FLAG 500 64 0',
    'SYMBOL cap 584 0 R0',
    'SYMATTR InstName C2',
    'SYMATTR Value 10n',
    'FLAG 600 0 CTL',
    'FLAG 600 64 0',
    'SYMBOL voltage 700 0 R0',
    'SYMATTR InstName V1',
    'SYMATTR Value 9',
    'FLAG 700 16 VCC',
    'FLAG 700 96 0',
  ].join('\n');
  const { circuit, notes, unclear } = importSchematic([{ name: 'astable.asc', text: asc }], catalog);
  assert.equal(circuit.parts.find((p) => p.ref === 'U1')?.part, 'NE555P');
  // LTspice's symbol names its pins GND TRIG OUT RST CV THRS DIS Vcc: each is agreed to, so no wire is asked about.
  assert.equal(unclear, 0, notes.join('\n'));
  assert.equal(circuit.doubts, undefined, JSON.stringify(circuit.doubts));
  assert.deepEqual(connectivity(circuit), ['C1 R2 U1.THRES U1.TRIG', 'R1 R2 U1.DISCH', 'R1 U1.RESET U1.VCC', 'C2 U1.CONT', 'C1 C2 U1.GND'].sort());
  assert.ok(!notes.some((n) => n.includes("Couldn't tell which pin")), notes.join('\n'));
  assert.deepEqual(validateCircuit(circuit, catalog), []);

  const vss = ['Version 4', 'SHEET 1 880 680', 'SYMBOL OpAmps\\\\opamp2 0 0 R0', 'SYMATTR InstName U1', 'SYMATTR Value LM741', 'FLAG 0 96 VSS', 'FLAG 0 32 VCC', 'FLAG -32 80 0', 'FLAG -32 48 OUT', 'FLAG 32 64 OUT', 'SYMBOL voltage 200 0 R0', 'SYMATTR InstName V1', 'SYMATTR Value 9', 'FLAG 200 16 VCC', 'FLAG 200 96 0'].join('\n');
  const read = importSchematic([{ name: 'vss.asc', text: vss }], catalog);
  assert.ok(read.notes.some((n) => n.includes("doesn't say what voltage VSS")));
  assert.ok(!read.circuit.supplies.some((s) => s.net === 'VSS'));
  assert.ok(read.circuit.terminals?.some((t) => t.name === 'VSS'));
});

// --- SPICE netlists ---

const netlist = (text: string, name = 'lab.cir', extra: { name: string; text: string }[] = []) => readSpice([{ name, text }, ...extra], name.replace(/\..*$/, ''));
const modelFile = (name: string) => ({ name, text: readFileSync(new URL(name, files), 'utf8') });

test('a typed-out NE555 blinker with its model in the file', () => {
  const { circuit, notes } = open('ne555-astable.cir');
  assert.equal(circuit.title, 'NE555 astable LED blinker');
  assert.equal(circuit.parts.find((p) => p.ref === 'U1')?.part, 'NE555P');
  assert.equal(circuit.parts.find((p) => p.ref === 'D1')?.kind, 'led');
  assert.deepEqual(connectivity(circuit), ['C1 C2 D1.K U1.GND', 'C1 R2 U1.THRES U1.TRIG', 'R3 U1.OUT', 'R1 U1.RESET U1.VCC', 'C2 U1.CONT', 'R1 R2 U1.DISCH', 'D1.A R3'].sort());
  assert.deepEqual(circuit.supplies, [{ net: 'VCC', volts: 9 }, { net: 'GND', volts: 0 }]);
  // The model calls pin 5 CTRL: taken for CONT, and asked about.
  assert.ok(circuit.doubts?.some((d) => d.pins.includes('U1.CONT') && d.note.includes('CTRL')));
  // Every node has a name in a typed netlist; only the output is a place for a meter.
  assert.deepEqual(circuit.terminals, [{ name: 'OUT', pin: 'U1.OUT' }]);
  assert.ok(notes.some((n) => n.includes('electrolytic') && n.includes('C1')));
});

test("an LTspice netlist: a sine source is an open end, and the schematic's path is no title", () => {
  const { circuit, notes, from } = open('rc-lowpass.net');
  assert.equal(from, 'SPICE');
  assert.equal(circuit.title, 'rc-lowpass');
  assert.deepEqual(connectivity(circuit), ['C1 R1', 'C1'].sort());
  assert.ok(circuit.terminals?.some((t) => t.name === 'V1 sine source' && t.pin === 'R1.1'));
  assert.ok(circuit.terminals?.some((t) => t.name === 'out'));
  assert.equal(notes.length, 1);
});

test('a PSpice netlist: its R_R1 names, Q2N3904 and D1N4148 models and 5Vdc supply', () => {
  const { circuit } = open('transistor-switch.cir');
  assert.deepEqual(
    circuit.parts.map((p) => p.ref),
    ['R1', 'R2', 'D1', 'Q1'],
  );
  assert.equal(circuit.parts.find((p) => p.ref === 'Q1')?.part, '2N3904');
  assert.equal(circuit.parts.find((p) => p.ref === 'D1')?.value, '1N4148');
  assert.equal(circuit.parts.find((p) => p.ref === 'R1')?.value, '10k');
  assert.deepEqual(connectivity(circuit), ['Q1.B R1', 'R2', 'D1.A R2', 'D1.K Q1.C', 'Q1.E'].sort());
  assert.deepEqual(circuit.supplies, [{ net: 'VCC', volts: 5 }, { net: 'GND', volts: 0 }]);
  // "DC 0 AC 1" is the input of a frequency sweep, not a wire to ground.
  assert.deepEqual(circuit.terminals, [{ name: 'V2 signal source', pin: 'R1.1' }]);
});

test("an op-amp's legs come from the CONNECTIONS header of its model file", () => {
  const { circuit } = open('opamp-inverting.cir', [modelFile('uA741.lib')]);
  assert.equal(circuit.title, 'Inverting amplifier, gain -10');
  assert.equal(circuit.parts.find((p) => p.ref === 'U1')?.part, 'UA741CP');
  assert.deepEqual(connectivity(circuit), ['R1 R2 U1.IN-', 'R2 U1.OUT', 'U1.IN+', 'U1.VCC+', 'U1.VCC-'].sort());
  assert.deepEqual(circuit.supplies, [{ net: 'VCC', volts: 12 }, { net: 'VEE', volts: -12 }, { net: 'GND', volts: 0 }]);
  assert.ok(circuit.terminals?.some((t) => t.name === 'VIN sine source' && t.pin === 'R1.1'));
});

test('a chip whose model is not there is left out, with the nodes of its legs and where its model is', () => {
  const { circuit, notes, left, unclear } = open('opamp-inverting.cir');
  assert.ok(!circuit.parts.some((p) => p.ref === 'U1'));
  // Until the student adds it or builds without it, the Check screen holds the build.
  assert.ok(!notes.some((n) => n.startsWith('The model of U1')));
  const note = left.find((n) => n.startsWith('The model of U1'));
  assert.ok(note?.includes('uA741, on 0, inv, vcc, vee, out'), note);
  assert.ok(note?.includes('takes its models from uA741.lib'), note);
  assert.ok(unclear >= 1);
});

test('a model that numbers its legs without naming them gives no pins', () => {
  const read = netlist(['* numbered', 'V1 vcc 0 9', 'XU1 vcc 0 out 0 vcc NE555', 'R1 out 0 1k', '.subckt NE555 1 2 3 4 5', '.ends'].join('\n'));
  assert.ok(!read.reading.parts.some((p) => p.ref === 'U1'));
  assert.ok(read.left?.some((f) => f.includes('numbers its legs')));
});

test('netlist lines: continuations, comments, .param values and settings after a value', () => {
  const read = netlist(
    [
      'Divider',
      '.param top=10k',
      'V1 in 0 dc 12 ac 0 0 ; Multisim writes ac 0 0 for every source',
      'R1 in mid {top} tc=0.01',
      'R2 mid',
      '+ 0 4.7k $ the bottom resistor',
      'C1 mid 0 C=100n',
      '* a comment line',
      '.end',
      'R9 after the end 1k',
    ].join('\n'),
  );
  assert.equal(read.reading.title, 'Divider');
  assert.deepEqual(
    read.reading.parts.map((p) => `${p.ref} ${p.value}`),
    ['R1 10k', 'R2 4.7k', 'C1 100n'],
  );
  assert.deepEqual(read.reading.supplies, [{ label: 'in', volts: 12 }]);
  assert.deepEqual(read.flags, []);
});

test("node names: ground's spellings are GND, a program's numbers are no name", () => {
  const read = netlist(['.title KiCad schematic', 'V1 /VCC GND 5', 'R1 /VCC Net-(R1-Pad2) 1k', 'R2 Net-(R1-Pad2) N003 1k', 'R3 N003 /out 1k', 'R4 /out 0 1k'].join('\n'), 'divider.cir');
  assert.equal(read.reading.title, 'divider');
  assert.deepEqual(rawNets(read.reading).map((n) => n.label ?? '').sort(), ['', '', 'GND', 'VCC', 'out'].sort());
});

test('a 0 V source is a wire, behavioural and controlled sources are left out', () => {
  const read = netlist(['V1 vcc 0 5', 'R1 vcc a 1k', 'Vmeter a b 0', 'R2 b 0 1k', 'E1 c 0 a b 10', 'B1 d 0 V=V(a)*2'].join('\n'));
  assert.deepEqual(netNamed(read.reading, 'GND'), ['R2']);
  assert.ok(rawNets(read.reading).some((n) => n.ends.join(' ') === 'R1 R2'));
  assert.ok(read.notes.some((n) => n.includes('Vmeter') && n.includes('plain wire')));
  assert.ok(read.flags.some((f) => f.includes('E1') && f.includes('controlled source')));
  assert.ok(read.flags.some((f) => f.includes('B1') && f.includes('behavioural source')));
});

test("transistors: the model's type gives the polarity; a power MOSFET has three nodes", () => {
  const read = netlist(['V1 vcc 0 12', 'Q1 c b 0 MYPNP', 'M1 d g 0 0 BS170', 'M2 d2 g 0 IRF9540', 'J1 d3 g 0 J2N3819', '.model MYPNP PNP(IS=1e-14)', '.model IRF9540 VDMOS(pchan Rd=0.1)', '.model J2N3819 NJF(Beta=1m)'].join('\n'));
  const part = (ref: string) => read.reading.parts.find((p) => p.ref === ref);
  assert.equal(part('Q1')?.polarity, 'pnp');
  assert.equal(part('Q1')?.partNumber, 'MYPNP');
  assert.equal(part('M1')?.partNumber, 'BS170');
  assert.equal(part('M2')?.polarity, 'p');
  assert.equal(part('J1')?.polarity, 'n');
  // M1's body is on its source: nothing to say.
  assert.deepEqual(read.notes, []);
});

test('files that are no netlist say what they are', () => {
  assert.throws(() => netlist('(export (version "E")\n  (design (source "amp.kicad_sch")))', 'amp.net'), (e: Error) => e instanceof ImportError && e.message.includes('circuit board'));
  assert.throws(() => readSpice([modelFile('uA741.lib')], 'uA741'), (e: Error) => e instanceof ImportError && e.message.includes('Open it together with the netlist'));
  assert.throws(() => netlist('Just a title\n.tran 1m\n.end'), (e: Error) => e instanceof ImportError && e.message.includes('no parts'));
  assert.throws(() => netlist('[header]\n{ 1 2 3 }\n(r1 a b)'), ImportError);
});

test('a netlist without ground leaves the supplies to the student', () => {
  const read = netlist(['V1 a b 9', 'R1 a b 1k'].join('\n'));
  assert.deepEqual(read.reading.supplies, []);
  assert.ok(read.flags.some((f) => f.includes('no ground')));
});

test('parts of a netlist are drawn apart, each in a place of its own', () => {
  const read = netlist(readFileSync(new URL('ne555-astable.cir', files), 'utf8'), 'ne555-astable.cir');
  const spots = read.reading.parts.map((p) => `${p.x},${p.y}`);
  assert.equal(new Set(spots).size, spots.length);
  assert.ok(read.reading.parts.every((p) => p.x > 0 && p.x < 1000 && p.y > 0 && p.y < 1000));
});

test('an .asc opened with its netlist is read from the .asc', () => {
  const { from } = open('led-resistor.asc', [modelFile('rc-lowpass.net')]);
  assert.equal(from, 'LTspice');
});

// --- the whole pool ---

test('every file in the fixture pool opens and gives a circuit that validates', () => {
  const models = readdirSync(files).filter((name) => /\.lib$/.test(name)).map(modelFile);
  for (const name of readdirSync(files)) {
    if (!/\.(asc|kicad_sch|cir|net)$/.test(name)) continue;
    const { circuit } = open(name, /\.(cir|net)$/.test(name) ? models : []);
    assert.ok(circuit.parts.length > 0, name);
    assert.deepEqual(validateCircuit(circuit, catalog), [], name);
  }
});

// The Check screen hides a note that starts with the reference of a part no longer in the
// circuit (web/src/check/CheckScreen.tsx). Notes about what a file left out must not start so.
test('notes about what was left out stay on the Check screen', () => {
  const asc = [TIMER_ASC, 'SYMBOL current 600 0 R0', 'SYMATTR InstName I1', 'SYMATTR Value 1m', 'FLAG 600 80 0', res('R4', 600, 0), 'SYMBOL voltage 800 0 R0', 'SYMATTR InstName V5', 'SYMATTR Value 0', res('R5', 800, 16)].join('\n');
  const { circuit, notes } = importSchematic([{ name: 'left-out.asc', text: asc }], catalog);
  assert.ok(notes.length >= 3);
  for (const note of notes) {
    const ref = /^([A-Z]+\d+)(?=[ ,])/.exec(note)?.[1];
    assert.ok(!ref || circuit.parts.some((p) => p.ref === ref), note);
  }
});

test('a netlist: M is milli and MEG is mega, as the simulator reads them, and its .control block is no parts', () => {
  const read = netlist(
    [
      'Values',
      'V1 vcc 0 9',
      'R1 vcc a 10M',
      'R2 a b 1MEG',
      'R3 b 0 4.7kohm',
      'C1 a 0 100nF',
      'C2 b 0 1e-6',
      'C3 b 0 .1',
      '.control',
      'run',
      'let gain = v(b) / v(a)',
      'set color0=white',
      'plot v(a) v(b)',
      '.endc',
      '.end',
    ].join('\n'),
  );
  const values = Object.fromEntries(read.reading.parts.map((p) => [p.ref, p.value]));
  assert.deepEqual(values, { R1: '10m', R2: '1M', R3: '4.7k', C1: '100nF', C2: '1u', C3: '.1' });
  assert.deepEqual(read.flags, []);
});

test('a file that runs from mains, or switches it, is said to, and one that only carries a relay that could is not', () => {
  const said = (name: string, text: string) => importSchematic([{ name, text }], catalog).notes.find(isMainsNote);
  const relay = klib('Relay:G5Q-1', [[kpin('passive', 0, 3.81, 270, '~', '1'), kpin('passive', 0, -3.81, 90, '~', '2')]], '(property "Description" "Relay, 250VAC 10A")');
  const sheet = (body: string[]) => ksch([RES, relay], [ksym('demo:R', 'R1', '1k', 0, 0), ksym('demo:R', 'R2', '2k', 0, 20), ...body]);
  assert.equal(said('relay.kicad_sch', sheet([])), undefined, 'a library description is not the sheet');
  assert.match(said('lamp.kicad_sch', sheet(['(text "230V AC" (at 0 40 0))'])) ?? '', /^Mains can kill \("230V AC"\)/);
  assert.ok(said('psu.cir', '* Transfomerless power supply\nV1 a 0 5\nR1 a b 1k\nR2 b 0 1k\n.end\n'));
  assert.equal(said('plain.cir', '* divider\nV1 a 0 12\nR1 a b 1k\nR2 b 0 1k\n.end\n'), undefined);
});

// --- real LTspice files and netlists (circuitplan-tests/ltspice) ---

// A symbol of one's own for one op-amp of an LM358, as libraries for LTspice draw it: no value,
// the part in its SpiceModel, and the inputs the other way up from LTspice's opamp2.
const LM358_ASY = ['Version 4', 'SymbolType CELL', 'SYMATTR Prefix X', 'SYMATTR SpiceModel LM358', 'PIN -32 80 NONE 0', 'PINATTR PinName In-', 'PIN -32 48 NONE 0', 'PINATTR PinName In+', 'PIN 32 64 NONE 0', 'PINATTR PinName OUT', 'PIN 0 32 NONE 0', 'PINATTR PinName V+', 'PIN 0 96 NONE 0', 'PINATTR PinName V-'].join('\n');

test("an LTspice op-amp drawn with a symbol of one's own is read by the names of its pins", () => {
  // A follower: the output is tied back to In-, the input comes in on In+ across R1.
  const asc = ['Version 4.1', 'SHEET 1 880 680', 'SYMBOL MyLib\\\\OpAmp\\\\LM358 0 0 R0', 'SYMATTR InstName U1', 'FLAG -32 80 OUT', 'FLAG 32 64 OUT', 'FLAG -32 48 IN', 'FLAG 0 32 VCC', 'FLAG 0 96 0', 'SYMBOL voltage 200 0 R0', 'SYMATTR InstName V1', 'SYMATTR Value 9', 'FLAG 200 16 VCC', 'FLAG 200 96 0', 'SYMBOL res 284 -16 R0', 'SYMATTR InstName R1', 'SYMATTR Value 10k', 'FLAG 300 0 IN', 'FLAG 300 80 0'].join('\n');
  const { circuit, notes } = importSchematic([{ name: 'follower.asc', text: asc }, { name: 'LM358.asy', text: LM358_ASY }], catalog);
  assert.equal(circuit.parts.find((p) => p.ref === 'U1')?.part, 'LM358P');
  assert.ok(!notes.some((n) => n.includes("Couldn't tell which pin")), notes.join('\n'));
  assert.deepEqual(connectivity(circuit), ['R1 U1.IN1+', 'U1.IN1- U1.OUT1', 'R1 U1.V-', 'U1.V+'].sort());
  assert.deepEqual(validateCircuit(circuit, catalog), []);

  // LTspice's older universal op-amp has the pins of the newer one.
  const universal = ['Version 4', 'SHEET 1 880 680', 'SYMBOL OpAmps\\\\UniversalOpAmp 0 0 R0', 'SYMATTR InstName U2', 'FLAG -32 16 P', 'FLAG -32 -16 N', 'FLAG 32 0 O', 'FLAG 0 -32 VP', 'FLAG 0 32 VN'].join('\n');
  const { reading } = readLtspice(universal, 'universal');
  assert.deepEqual(['P', 'N', 'O', 'VP', 'VN'].map((l) => netNamed(reading, l)), [['U2.+'], ['U2.-'], ['U2.out'], ['U2.V+'], ['U2.V-']]);
});

test('an LTspice source with an AC amplitude in its second value is a signal, not a wire', () => {
  // V3 is 0 V with "AC 1 0" for a frequency sweep, as LTspice writes the input of a filter.
  const asc = ['Version 4', 'SHEET 1 880 680', 'SYMBOL voltage 0 -64 R0', 'SYMATTR InstName V3', 'SYMATTR Value 0', 'SYMATTR Value2 AC 1 0', 'FLAG 0 -48 VI', 'FLAG 0 32 0', res('R1', 200, 0), 'FLAG 200 0 VI', 'FLAG 200 80 0'].join('\n');
  const read = readLtspice(asc, 'filter');
  assert.ok(!read.notes.some((n) => n.includes('0 V source')), read.notes.join('\n'));
  assert.deepEqual(read.reading.nets.find((n) => n.label === 'VI')?.marks, ['V3 signal source']);
  assert.deepEqual(netNamed(read.reading, 'GND'), ['R1']);
});

test('LTspice: .param on the sheet gives a value, a swept one does not, and an emptied value is no voltage', () => {
  const asc = [
    'Version 4',
    'SHEET 1 880 680',
    res('R1', 0, 0),
    'SYMATTR Value {res}',
    'SYMBOL cap 184 0 R0',
    'SYMATTR InstName C1',
    'SYMATTR Value {cap}',
    'SYMBOL voltage 400 0 R0',
    'SYMATTR InstName V1',
    'SYMATTR Value {vcc}',
    'FLAG 400 16 VCC',
    'FLAG 400 96 0',
    'SYMBOL voltage 600 0 R0',
    'SYMATTR InstName V2',
    'SYMATTR Value ""',
    'TEXT 0 300 Left 2 !.param res=4.7k cap=1n\\n.param vcc=5V',
    'TEXT 0 340 Left 2 !.step dec param cap 1p 10u 1',
    'TEXT 0 380 Left 2 ;.param res=1k is a comment',
  ].join('\n');
  const read = readLtspice(asc, 'params');
  assert.equal(read.reading.parts.find((p) => p.ref === 'R1')?.value, '4.7k');
  assert.equal(read.reading.parts.find((p) => p.ref === 'C1')?.value, undefined);
  assert.ok(read.flags.some((f) => f.startsWith('The value of C1 ({cap}) is a parameter')));
  assert.deepEqual(read.reading.supplies, [{ label: 'VCC', volts: 5 }]);
  assert.ok(read.flags.some((f) => f.startsWith('The source V2 has no voltage in the file')));
});

test('LTspice: a symbol whose folder has spaces is named with them; a big plain capacitor may be electrolytic; _Q is Q with a line over it', () => {
  const spaced = ['Version 4.1', 'SHEET 1 880 680', 'SYMBOL My\\ parts\\ \\ lib\\\\timer 0 0 R0', 'SYMATTR InstName X1', res('R1', 200, 0), 'FLAG 200 0 A', 'FLAG 200 80 0'].join('\n');
  const { left } = importSchematic([{ name: 'spaced.asc', text: spaced }], catalog);
  assert.ok(left.some((n) => n.includes('symbol My parts  lib\\timer (X1)') && n.includes('lib\\sym\\My parts  lib ')), left.join('\n'));

  const caps = ['Version 4', 'SHEET 1 880 680', 'SYMBOL cap 0 0 R0', 'SYMATTR InstName C1', 'SYMATTR Value 470µ', 'SYMBOL cap 100 0 R0', 'SYMATTR InstName C2', 'SYMATTR Value 100n', 'SYMBOL polcap 200 0 R0', 'SYMATTR InstName C3', 'SYMATTR Value 10µ'].join('\n');
  const read = readLtspice(caps, 'caps');
  assert.deepEqual(read.notes.filter((n) => n.includes('electrolytic')), ['C1 is drawn as a plain capacitor. Capacitors this big are usually electrolytic: if it is, make it one on the next screen and check which leg is +.']);

  // A D flip-flop of a CD4013B wired to divide by two: D to _Q.
  const FLOP = ['Version 4', 'SymbolType CELL', 'SYMATTR Value CD4013B', 'SYMATTR Prefix X', 'SYMATTR Description D-type flip-flop with set and reset', 'PIN 0 0 TOP 34', 'PINATTR PinName PRE', 'PIN -96 112 NONE 50', 'PINATTR PinName CP', 'PIN -96 80 LEFT 40', 'PINATTR PinName D', 'PIN 0 224 BOTTOM 32', 'PINATTR PinName CLR', 'PIN 96 80 RIGHT 38', 'PINATTR PinName Q', 'PIN 96 144 RIGHT 38', 'PINATTR PinName _Q'].join('\n');
  const flop = ['Version 4', 'SHEET 1 880 680', 'SYMBOL CD4013B 0 0 R0', 'SYMATTR InstName U1', 'FLAG 0 0 0', 'FLAG 0 224 0', 'FLAG -96 80 FB', 'FLAG 96 144 FB', 'FLAG 96 80 OUT', 'FLAG -96 112 CLK', res('R1', 300, 0), 'FLAG 300 0 CLK', 'FLAG 300 80 0', res('R2', 400, 0), 'FLAG 400 0 OUT', 'FLAG 400 80 0'].join('\n');
  const { circuit } = importSchematic([{ name: 'divider.asc', text: flop }, { name: 'CD4013B.asy', text: FLOP }], catalog);
  assert.equal(circuit.parts.find((p) => p.ref === 'U1')?.part, 'CD4013BE');
  assert.deepEqual(circuit.nets.find((n) => n.pins.includes('U1.D1'))?.pins.sort(), ['U1.D1', "U1.Q1'"]);
  assert.ok(!circuit.doubts?.length, JSON.stringify(circuit.doubts));
});

test('a source at the voltage of the wall socket is mains, once, in an LTspice file and in a netlist', () => {
  const said = (name: string, text: string) => importSchematic([{ name, text }], catalog).notes.filter(isMainsNote);
  // An indicator light on the 220 V line, drawn as LTspice draws mains: a 310 V sine at 50 Hz.
  const lamp = (value: string, text = '') => ['Version 4.1', 'SHEET 1 880 680', 'SYMBOL voltage 0 0 R0', 'SYMATTR InstName V1', `SYMATTR Value ${value}`, 'FLAG 0 16 L1', 'FLAG 0 96 0', res('R1', 200, 0), 'FLAG 200 0 L1', 'FLAG 200 80 A', res('R2', 300, 0), 'FLAG 300 0 A', 'FLAG 300 80 0', text].join('\n');
  assert.match(said('lamp.asc', lamp('SINE(0 310 50)'))[0] ?? '', /^Mains can kill \("SINE\(0 310 50\)"\)/);
  assert.equal(said('lamp.asc', lamp('SINE(0 310 50)', 'TEXT 0 300 Left 2 ;230V AC')).length, 1);
  assert.deepEqual(said('signal.asc', lamp('SINE(0 1 1k)')), []);
  assert.deepEqual(said('ripple.asc', lamp('SINE(9 1.5 100)')), []);
  // A transformer on 120 V, as a textbook netlist sweeps it, and a parameter for the peak.
  assert.equal(said('trafo.cir', 'transformer\nv1 1 0 ac 120 sin\nr1 1 2 1k\nr2 2 0 1k\n.end\n').length, 1);
  assert.equal(said('psu.cir', '* supply\n.param peak=325\nV1 a 0 SIN(0 {peak} 50)\nR1 a b 1k\nR2 b 0 1k\n.end\n').length, 1);
});

test('a netlist from LTspice 24 and newer: X§U1 is U1, and the names it writes after the line give the legs', () => {
  const read = netlist(
    [
      '* C:\\Users\\student\\amp.asc',
      '* Generated by LTspice 26.1.1 for Windows.',
      'V1 +V 0 15',
      'V2 -V 0 -15',
      'V3 IN 0 SINE(0 1 1k)',
      'R1 N001 0 10K',
      'R2 OUT N001 10K',
      'X§U1 IN N001 +V -V OUT AD820 ;§pnba In+)In-)V+)V-)OUT',
      'D§LED1 OUT N002 QTLP690C',
      'R3 N002 0 1k',
      '.include ad820.lib',
      '.backanno',
      '.end',
    ].join('\n'),
    'amp.net',
  );
  assert.deepEqual(read.left, []);
  assert.deepEqual(read.flags, []);
  const u1 = read.reading.parts.find((p) => p.ref === 'U1');
  assert.deepEqual([u1?.kind, u1?.gate, u1?.partNumber], ['gate', 'opamp', 'AD820']);
  assert.ok(read.reading.parts.some((p) => p.ref === 'LED1'));
  assert.deepEqual(rawNets(read.reading).find((n) => n.ends.includes('U1.out'))?.ends, ['LED1.A', 'R2', 'U1.out']);
});

test("netlist models: a plain .model is no part number, ngspice's thermal MOSFETs, and leg names in a comment by the .subckt", () => {
  const read = netlist(
    [
      'Amplifier',
      'Vcc vcc 0 12V',
      'Rsense emit 0 R47',
      'S1 a 0 vcc 0 swmod',
      'Q1 coll base emit generic',
      'J1 d g 0 mod1',
      'D1 a 0 rect',
      'D2 a 0 1N4148',
      'M1 vcc g2 s Tj Tc IRFP240 thermal',
      'XOP 1 2 3 vcc 0 OPAMP1',
      '.model generic npn',
      '.model mod1 njf',
      '.model rect d',
      '.model 1N4148 D(Is=2.52n Rs=.568 N=1.752)',
      '* OPAMP MACRO MODEL, SINGLE-POLE',
      '*                IN+ IN- OUT VCC VEE',
      '.SUBCKT OPAMP1   1   2   6   101 102',
      'RIN 1 2 10MEG',
      '.ENDS',
      '.end',
    ].join('\n'),
  );
  const part = (ref: string) => read.reading.parts.find((p) => p.ref === ref);
  assert.deepEqual([part('Q1')?.polarity, part('Q1')?.partNumber], ['npn', undefined]);
  assert.deepEqual([part('J1')?.polarity, part('J1')?.partNumber], ['n', undefined]);
  assert.deepEqual([part('D1')?.value, part('D2')?.value], [undefined, '1N4148']);
  assert.equal(part('M1')?.partNumber, 'IRFP240');
  assert.equal(part('Rsense')?.value, '0.47');
  assert.ok(read.flags.some((f) => f.startsWith('The switch model S1 has no part') && f.endsWith('If S1 stands for a button or a switch, add one on the next screen.')), read.flags.join('\n'));
  assert.ok(!read.notes.some((n) => n.includes('body')), read.notes.join('\n'));
  assert.deepEqual([part('OP')?.kind, part('OP')?.gate], ['gate', 'opamp']);
  assert.deepEqual(netNamed(read.reading, 'GND').filter((e) => e.startsWith('OP')), ['OP.V-']);

  // National's models name their legs on a PINOUT ORDER line.
  const lib = { name: 'LMV981.MOD', text: '* PINOUT ORDER +IN -IN +V -V OUT NSD\n* PINOUT ORDER  1   3   6  2  4   5\n.SUBCKT LMV981 1 3 6 2 4 5\nR1 1 3 1MEG\n.ENDS\n' };
  const national = netlist('* test\nV1 vcc 0 5\nXU1 in out vcc 0 out vcc LMV981\nR1 in 0 1k\n.end\n', 'lab.cir', [lib]);
  assert.deepEqual(national.left, []);
  assert.deepEqual(rawNets(national.reading).find((n) => n.ends.includes('U1.+IN'))?.ends, ['R1', 'U1.+IN']);
});

test('a netlist file that holds only models says so', () => {
  assert.throws(() => netlist('* AD820 model\n.subckt AD820 1 2 3 4 5\nR1 1 2 1MEG\n.ends AD820\n', 'ad820.net'), (e: Error) => e instanceof ImportError && e.message.startsWith('This file holds only models'));
});

test('a source whose AC amplitude is a parameter is a signal, even at 0 V DC', () => {
  const read = netlist(['* Param-example', '.param amplitude= 1 phase=0 dcvoltage=0', 'V1 input 0 DC {dcvoltage} AC {amplitude} {phase}', 'R1 input out 1k', 'C1 out 0 1n', '.end'].join('\n'));
  assert.ok(!read.notes.some((n) => n.includes('0 V source')), read.notes.join('\n'));
  assert.deepEqual(read.reading.nets.find((n) => n.pins.some((p) => p.ref === 'R1') && n.marks)?.marks, ['V1 signal source']);
});

test("LTspice: one gate of a logic chip drawn with a symbol of one's own is that chip's gate", () => {
  // As libraries for LTspice draw one NAND of a CD4093B, and one inverter of a CD40106B.
  const NAND = ['Version 4', 'SymbolType CELL', 'SYMATTR SpiceModel CD4093B', 'SYMATTR Prefix X', 'SYMATTR Description 2-input NAND SCHMITT trigger', 'PIN -32 48 NONE 0', 'PINATTR PinName A', 'PIN -32 80 NONE 0', 'PINATTR PinName B', 'PIN 32 80 NONE 0', 'PINATTR PinName Y', 'PIN -16 32 NONE 0', 'PINATTR PinName VDD', 'PIN -16 96 NONE 0', 'PINATTR PinName GND'].join('\n');
  const NOT = ['Version 4', 'SymbolType CELL', 'SYMATTR SpiceModel CD40106B', 'SYMATTR Prefix X', 'SYMATTR Description Inverting buffer with Schmitt trigger input', 'PIN 0 32 NONE 0', 'PINATTR PinName in', 'PIN 64 32 NONE 0', 'PINATTR PinName out', 'PIN 0 16 NONE 0', 'PINATTR PinName VDD', 'PIN 0 48 NONE 0', 'PINATTR PinName GND'].join('\n');
  // U1's output drives U2's input; R1 pulls U1's inputs up, R2 loads U2's output.
  const asc = [
    'Version 4.1',
    'SHEET 1 880 680',
    'SYMBOL MyLib\\\\Digital\\\\CD4093B 0 0 R0',
    'SYMATTR InstName U1',
    'FLAG -32 48 IN',
    'FLAG -32 80 IN',
    'FLAG 32 80 MID',
    'FLAG -16 32 VDD',
    'FLAG -16 96 0',
    'SYMBOL MyLib\\\\Digital\\\\CD40106B 200 0 R0',
    'SYMATTR InstName U2',
    'FLAG 200 32 MID',
    'FLAG 264 32 OUT',
    'FLAG 200 16 VDD',
    'FLAG 200 48 0',
    'SYMBOL voltage 400 0 R0',
    'SYMATTR InstName V1',
    'SYMATTR Value 5',
    'FLAG 400 16 VDD',
    'FLAG 400 96 0',
    res('R1', 500, 0),
    'SYMATTR Value 10k',
    'FLAG 500 0 VDD',
    'FLAG 500 80 IN',
    res('R2', 600, 0),
    'SYMATTR Value 10k',
    'FLAG 600 0 OUT',
    'FLAG 600 80 0',
  ].join('\n');
  const { circuit, notes } = importSchematic([{ name: 'gates.asc', text: asc }, { name: 'CD4093B.asy', text: NAND }, { name: 'CD40106B.asy', text: NOT }], catalog);
  assert.deepEqual([circuit.parts.find((p) => p.ref === 'U1')?.part, circuit.parts.find((p) => p.ref === 'U2')?.part], ['CD4093BE', 'CD40106BE']);
  assert.ok(!notes.some((n) => n.includes("Couldn't tell which pin")), notes.join('\n'));
  // Pin 3 (J) is the CD4093B's first output, pin 2 (G) the CD40106B's.
  assert.deepEqual(connectivity(circuit), ['R1 U1.A U1.B', 'R1 U1.VDD U2.VDD', 'U1.J U2.A', 'R2 U2.G', 'R2 U1.VSS U2.VSS'].sort());
  assert.deepEqual(validateCircuit(circuit, catalog), []);
});

test('a KiCad potentiometer of ones own library, named Poti, has its wiper where it is drawn, whatever its number', () => {
  // As in a soldering course's library: pin 3 is the wiper, drawn from the side.
  const poti = klib('Kurs:Mini-Poti', [[kpin('passive', 0, 3.81, 270, '1', '1'), kpin('passive', 0, -3.81, 90, '2', '2'), kpin('passive', -3.81, 0, 0, '3', '3')]], '(property "Reference" "P")');
  const sheet = ksch(
    [RES, poti],
    [ksym('Kurs:Mini-Poti', 'P1', '10k', 0, 0), ksym('demo:R', 'R1', '1k', 20, 0), ksym('demo:R', 'R2', '2k', 40, 0), klabel('TOP', 0, -3.81), klabel('TOP', 20, -3.81), klabel('MID', -3.81, 0), klabel('MID', 40, -3.81), klabel('LOW', 20, 3.81), klabel('LOW', 40, 3.81)],
  );
  const read = readKicad(sheet, 'poti', catalog);
  const pot = read.reading.parts.find((p) => p.ref === 'P1');
  assert.equal(pot?.kind, 'potentiometer');
  assert.equal(pot?.value, '10k');
  const withPin = (label: string) => read.reading.nets.find((n) => n.pins.some((x) => x.ref === 'P1' && x.label === label))?.pins.map((x) => `${x.ref}.${x.label ?? ''}`) ?? [];
  assert.ok(withPin('W').includes('R2.'), `wiper: ${withPin('W')}`);
  assert.ok(withPin('1').includes('R1.'), `end: ${withPin('1')}`);
  assert.deepEqual(withPin('3'), ['P1.3'], 'the other end is free');
});
