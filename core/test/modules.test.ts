// Modules, the little boards of starter kits. Clones of one name differ in the order of their pins,
// so a module lies beside the breadboard with a wire from each pin, and everything said about a pin
// is what is printed at it: never a number, never where it is.
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { test } from 'node:test';
import { ANY_ORDER, asInCatalog, askLabels, CANT_WIRE, giveLabels, LABELS_ASKED, setsOf } from '../src/ask-labels.ts';
import { twoWires } from '../src/boards.ts';
import { boxOf, layModules, outlineOf } from '../src/beside.ts';
import { PINS_IN } from '../src/module-board.ts';
import type { ModuleToLay } from '../src/beside.ts';
import { BOARD_EDGE, boardEnds, FULL_830, railY, rowY } from '../src/board.ts';
import type { Point } from '../src/board.ts';
import { asksLabels, CatalogError, checkEntry, createCatalog, labelOn } from '../src/catalog.ts';
import type { CatalogEntry } from '../src/catalog.ts';
import { electricalChecks } from '../src/checks.ts';
import type { Circuit } from '../src/circuit.ts';
import { askPower } from '../src/ask-power.ts';
import { pinsInWords } from '../src/describe.ts';
import { stillToDo } from '../src/draw.ts';
import { changePart, duplicatePart } from '../src/edit.ts';
import { LONGEST_CHECK } from '../src/faults.ts';
import { leadEnds } from '../src/leads.ts';
import type { BesidePack } from '../src/packages.ts';
import { placeCircuit, PlacementError } from '../src/place.ts';
import type { Placement } from '../src/place.ts';
import { labelAgrees } from '../src/naming.ts';
import { checkReading } from '../src/reading.ts';
import { fromShareCode, toShareCode } from '../src/share.ts';
import { buildSteps } from '../src/steps.ts';
import { supplyIssues, validateCircuit } from '../src/validate.ts';
import { verifyPlacement } from '../src/verify.ts';
import { loadCatalogEntries, loadFixture, loadWaiting } from './helpers.ts';

const files = loadCatalogEntries() as CatalogEntry[];
const catalog = createCatalog(files, { minReviews: 2 });
// With those that wait for their second reading: the app does not use them yet.
const early = createCatalog(files, { minReviews: 1 });
const own = (): CatalogEntry => structuredClone(files.find((e) => e.id === 'HC-SR04')!);
// Those with screw terminals, wires of their own or a plug are in robots.test.ts.
const modules = files.filter((e) => e.module && !e.pins.some((p) => p.end));
// The fixtures with a module in them, and those with one that waits, each with the catalog it needs.
const namesIn = (dir: string) => readdirSync(new URL(`../../fixtures/${dir}/`, import.meta.url)).map((f) => f.replace('.json', ''));
const waiting = namesIn('waiting');
const load = (name: string): Circuit => (waiting.includes(name) ? loadWaiting(name) : loadFixture(name));
const catalogFor = (name: string) => (waiting.includes(name) ? early : catalog);
const moduleIds = files.filter((e) => e.module).map((e) => e.id);
const used = namesIn('circuits').filter((name) => {
  const parts = loadFixture(name).parts.map((p) => p.part ?? '');
  return parts.some((id) => moduleIds.includes(id)) && parts.every((id) => !moduleIds.includes(id) || modules.some((e) => e.id === id));
});
const fixtures = [...used, ...waiting];

// --- the catalog ---

test('a module in the catalog has labels and no numbers, no order, and no datasheet of a maker', () => {
  assert.ok(modules.length >= 1);
  for (const e of modules) {
    for (const p of e.pins) assert.equal(p.number, undefined, `${e.id} ${p.name}`);
    assert.equal(e.family, 'module');
    assert.doesNotMatch(JSON.stringify(e), /left to right|from the left|from the right/i, e.id);
    assert.doesNotMatch(e.source.document, /datasheet/i, e.id);
    assert.ok(e.module!.does.length <= 80 && (e.note ?? '').length <= 80, e.id);
  }
});

test('the HC-SR04: its labels, the boards they were seen on, its voltages, and that Echo goes up to its supply', () => {
  const e = catalog.entry('HC-SR04')!;
  assert.deepEqual(e.pins.map((p) => [p.name, p.type, p.labels]), [
    ['VCC', 'supply', ['VCC']],
    ['Trig', 'input', ['Trig']],
    ['Echo', 'output', ['Echo']],
    ['GND', 'ground', ['GND']],
  ]);
  assert.equal(e.pins[2].drive, 'supply');
  assert.equal(e.module!.facts, 'seller-guide');
  assert.deepEqual(e.module!.sets.map((s) => s.seen.map((x) => x.by)), [['Elecfreaks', 'Cytron Technologies', 'Adafruit']]);
  // 5 V is what all three allow. Cytron alone goes from 4.5 to 5.5 V.
  assert.deepEqual(e.limits, { supplyVolts: { min: 5, max: 5 }, absoluteMaxSupplyVolts: 5.5 });
  assert.deepEqual(e.reviews.map((r) => r.date), ['2026-12-21', '2026-12-24']);
  assert.equal(labelOn(e, 'Trig'), 'Trig');
});

test('a module is used once it was read twice, like any other part', () => {
  const used = (change: (e: CatalogEntry) => void) => {
    const e = own();
    change(e);
    return createCatalog([e], { minReviews: 2 }).entry('HC-SR04') !== undefined;
  };
  assert.ok(used((e) => (e.reviews = e.reviews.slice(0, 2))));
  // However many publishers show its labels.
  assert.ok(!used((e) => (e.reviews = e.reviews.slice(0, 1))));
  assert.ok(!used((e) => (e.reviews = [])));
  assert.deepEqual(modules.filter((e) => !catalog.entry(e.id)).map((e) => e.id), ['SOIL-MOISTURE']);
  // Whoever asks the app for a circuit with one is told it does not know the part.
  for (const name of waiting) assert.ok(validateCircuit(loadWaiting(name), catalog).length > 0, name);
});

// Each of the others: its pins with what is printed at them, its supply where all its guides agree on
// one, and who showed its boards.
// `most`: the most any of its guides allows, where that is more than all of them do.
const OTHERS: Record<string, { pins: string[]; supply?: { min?: number; max: number }; most?: number; by: string[]; also?: { labels: string[]; by: string[] } }> = {
  'KY-023': { pins: ['GND ground', '+5V supply', 'VRx output by its supply', 'VRy output by its supply', 'SW output pull-up'], supply: { max: 5 }, by: ['SunFounder', 'ProtoSupplies', 'Components101', 'Robocraze'] },
  'HC-SR501': { pins: ['VCC supply', 'OUT output 3.3 V', 'GND ground'], supply: { min: 5, max: 12 }, by: ['ProtoSupplies', 'Components101', 'Last Minute Engineers'] },
  'FC-51': { pins: ['VCC supply', 'GND ground', 'OUT output by its supply'], supply: { min: 3.3, max: 5 }, by: ['SunFounder', 'Microcontrollers Lab', 'ShillehTek'] },
  'WATER-LEVEL': { pins: ['S output by its supply', '+ supply', '- ground'], supply: { max: 5 }, by: ['Last Minute Engineers', 'Keyestudio', 'SunFounder'] },
  'KY-040': { pins: ['CLK output by its supply', 'DT output by its supply', 'SW output by its supply pull-up', '+ supply', 'GND ground'], supply: { max: 5 }, by: ['SunFounder', 'ProtoSupplies', 'Envistia', 'ShillehTek', 'Elegoo'] },
  'KY-037': { pins: ['AO output by its supply', 'G ground', '+ supply', 'DO output by its supply'], supply: { max: 5 }, by: ['Joy-IT', 'Envistia', 'SunFounder', 'ShillehTek', 'Elegoo'] },
  'KY-026': {
    pins: ['AO output by its supply', 'G ground', '+ supply', 'DO output by its supply'],
    supply: { min: 3.3, max: 5 },
    by: ['ProtoSupplies', 'Joy-IT', 'arduinomodules.info', 'ShillehTek', 'Elegoo'],
    also: { labels: ['AO', 'GND', 'VCC', 'DO'], by: ['SunFounder', 'Robocraze'] },
  },
  // The board that prints only S and -, and nothing at its middle pin, is not one of its sets: not every page
  // agrees on what that pin is.
  'DHT11': { pins: ['+ supply', 'out input-output by its supply', '- ground'], supply: { max: 5 }, by: ['Last Minute Engineers', 'SunFounder', 'Components101'], also: { labels: ['VCC', 'DATA', 'GND'], by: ['ProtoSupplies', 'City Tech OpenLab'] } },
  'SOIL-MOISTURE': { pins: ['VCC supply', 'GND ground', 'DO output by its supply', 'AO output by its supply'], supply: { min: 3.3, max: 5 }, by: ['Random Nerd Tutorials', 'Last Minute Engineers', 'ProtoSupplies', 'ShillehTek'] },
  'MQ-2': { pins: ['VCC supply', 'GND ground', 'DO output by its supply', 'AO output by its supply'], supply: { min: 5, max: 5 }, by: ['Last Minute Engineers', 'Components101', 'ShillehTek', 'Circuit Digest'] },
  'LCD1602-I2C': { pins: ['GND ground', 'VCC supply', 'SDA input-output data by its supply', 'SCL input clock by its supply'], supply: { max: 5 }, by: ['ProtoSupplies', 'ShillehTek', 'Robocraze', 'Random Nerd Tutorials'] },
  // The board that prints VDD and SCK, seen from one publisher, is no set of it.
  'OLED-SSD1306': { pins: ['VCC supply', 'GND ground', 'SCL input clock by its supply', 'SDA input-output data by its supply'], supply: { min: 3.3, max: 5 }, by: ['ProtoSupplies', 'ShillehTek', 'Last Minute Engineers', 'SunFounder', 'Random Nerd Tutorials'] },
  'TM1637': { pins: ['CLK input 5 V at most', 'DIO input-output by its supply', 'VCC supply', 'GND ground'], supply: { max: 5 }, by: ['ShillehTek', 'Robocraze', 'Last Minute Engineers', 'Random Nerd Tutorials'] },
  // All but one guide of the first allow 5 V too, and none forbids it for the second.
  'DS3231': {
    supply: { min: 3.3, max: 5 },
    most: 5.5,
    pins: ['32K output by its supply may stay open', 'SQW output by its supply may stay open', 'SCL input clock by its supply', 'SDA input-output data by its supply', 'VCC supply', 'GND ground'],
    by: ['ProtoSupplies', 'ShillehTek', 'Envistia', 'Robocraze', 'OpenELAB', 'Last Minute Engineers', 'Random Nerd Tutorials', 'Components101'],
  },
  'MPU-6050': {
    supply: { min: 3.3, max: 5 },
    most: 5,
    pins: ['VCC supply', 'GND ground', 'SCL input clock by its supply', 'SDA input-output data by its supply', 'XDA input-output unsaid may stay open', 'XCL output unsaid may stay open', 'AD0 input 3.3 V at most may stay open', 'INT output unsaid may stay open'],
    by: ['ShillehTek', 'Robocraze', 'OpenELAB', 'SunFounder', 'Random Nerd Tutorials', 'Last Minute Engineers', 'Keyestudio'],
  },
  'TTP223': { pins: ['GND ground', 'I/O output by its supply', 'VCC supply'], supply: { min: 3.3, max: 5 }, by: ['Robocraze', 'OpenELAB'] },
  'LINE-SENSOR': {
    pins: ['VCC supply', 'GND ground', 'DO output by its supply', 'AO output by its supply'],
    supply: { max: 5 },
    by: ['ShillehTek', 'Robocraze'],
    also: { labels: ['V+', 'G', 'S', 'AO'], by: ['SunFounder', 'Pimoroni', 'Keyestudio'] },
  },
  // The board that prints RX, TX and +5V had one publisher in the first reading, so it is no set.
  'HC-05': { pins: ['STATE output unsaid may stay open', 'RXD input 3.3 V at most', 'TXD output 3.3 V', 'GND ground', 'VCC supply', 'EN input 3.3 V at most may stay open'], supply: { min: 4, max: 6 }, by: ['ProtoSupplies', 'ShillehTek', 'QuartzComponents', 'Robocraze'] },
  'HC-06': { pins: ['RXD input 3.3 V at most', 'TXD output 3.3 V', 'GND ground', 'VCC supply'], supply: { min: 3.6, max: 5 }, by: ['The Pi Hut', 'QuartzComponents', 'Robocraze'] },
  // Boards marked VCC, GND and OUT had one publisher in the second reading, and those with D0 and A0 may share
  // one photo.
  'SPEED-SENSOR': { pins: ['5V supply', 'GND ground', 'OUT output unsaid'], supply: { min: 4.75, max: 5.25 }, by: ['ProtoSupplies', 'KitsGuru', 'Motorobit'] },
  // Boards sold as active and as passive print the same, so nothing goes by that.
  'BUZZER-MODULE': { pins: ['GND ground', 'I/O input 5 V at most', 'VCC supply'], supply: { max: 5 }, by: ['ProtoSupplies', 'QuartzComponents', 'Robocraze', 'SunFounder', 'OpenELAB'] },
  'RC522': {
    pins: ['SDA input 3.3 V at most', 'SCK input 3.3 V at most', 'MOSI input 3.3 V at most', 'MISO output by its supply', 'IRQ output by its supply may stay open', 'GND ground', 'RST input 3.3 V at most', '3.3V supply'],
    supply: { min: 3.3, max: 3.3 },
    most: 3.6,
    by: ['QuartzComponents', 'OpenELAB', 'ShillehTek', 'Last Minute Engineers', 'ProtoSupplies'],
  },
  'MAX7219-MATRIX': { pins: ['VCC supply', 'GND ground', 'DIN input 5 V at most', 'CS input 5 V at most', 'CLK input 5 V at most'], supply: { min: 5, max: 5 }, most: 5.3, by: ['ProtoSupplies', 'QuartzComponents', 'Last Minute Engineers', 'Robocraze', 'ShillehTek', 'SunFounder'] },
  // G is green here. It has no supply pin.
  'RGB-LED': { pins: ['- ground', 'R input 5 V at most', 'G input 5 V at most', 'B input 5 V at most'], by: ['Joy-IT', 'SunFounder', 'ProtoSupplies', 'arduinomodules.info', 'Robocraze'] },
  'SW-420': { pins: ['VCC supply', 'ground symbol ground', 'DO output by its supply'], supply: { min: 3.3, max: 5 }, by: ['SunFounder', 'ShillehTek', 'Robocraze'] },
  'DS1302': { pins: ['VCC supply', 'GND ground', 'CLK input 5 V at most', 'DAT input-output unsaid', 'RST input 5 V at most'], supply: { min: 3.3, max: 5 }, by: ['SunFounder', 'PiShop'] },
  'IR-RECEIVER': { pins: ['S output by its supply', 'no label supply', '- ground'], supply: { min: 3.3, max: 5 }, by: ['Joy-IT', 'Robocraze', 'QuartzComponents', 'arduinomodules.info', 'ShillehTek'] },
  'KY-020': { pins: ['S output by its supply', 'no label supply', '- ground'], supply: { min: 3.3, max: 5 }, by: ['Joy-IT', 'ProtoSupplies', 'QuartzComponents', 'arduinomodules.info'] },
  'KY-004': { pins: ['S output by its supply', 'no label supply', '- ground'], supply: { min: 3.3, max: 5 }, by: ['Joy-IT', 'arduinomodules.info', 'ProtoSupplies', 'SunFounder'] },
  'KY-010': { pins: ['S output by its supply', 'no label supply', '- ground'], supply: { min: 3.3, max: 5 }, by: ['Joy-IT', 'ProtoSupplies', 'The Geek Pub'] },
  'KY-018': { pins: ['S output by its supply', 'no label supply', '- ground'], supply: { min: 3.3, max: 5 }, by: ['Joy-IT', 'ProtoSupplies', 'arduinomodules.info'] },
  'KY-021': { pins: ['S output by its supply', 'no label supply', '- ground'], supply: { min: 3.3, max: 5 }, by: ['Joy-IT', 'ProtoSupplies', 'arduinomodules.info'] },
  'KY-024': { pins: ['AO output by its supply', 'G ground', '+ supply', 'DO output by its supply'], supply: { min: 3.3, max: 5 }, by: ['Joy-IT', 'ProtoSupplies', 'QuartzComponents'] },
  // Its AO has two levels only.
  'KY-025': { pins: ['AO output by its supply may stay open', 'G ground', '+ supply', 'DO output by its supply'], supply: { min: 3.3, max: 5 }, by: ['Joy-IT', 'ProtoSupplies', 'arduinomodules.info'] },
  'KY-028': { pins: ['AO output by its supply', 'G ground', '+ supply', 'DO output by its supply'], supply: { min: 3.3, max: 5 }, by: ['Joy-IT', 'ProtoSupplies', 'arduinomodules.info'] },
  // Its guides do not agree on the least.
  'KY-036': { pins: ['AO output by its supply', 'G ground', '+ supply', 'DO output by its supply'], supply: { max: 5 }, by: ['Joy-IT', 'QuartzComponents', 'arduinomodules.info'] },
  'DS18B20': { pins: ['S input-output by its supply', 'no label supply', '- ground'], supply: { min: 3, max: 5.5 }, by: ['Joy-IT', 'QuartzComponents', 'arduinomodules.info'] },
  // The two rows of holes on one board.
  'DS1307': {
    pins: ['SQ output by its supply may stay open', 'DS input-output unsaid may stay open', 'SCL input clock by its supply', 'SDA input-output data by its supply', 'VCC supply', 'GND ground', 'BAT terminal may stay open'],
    supply: { min: 4.5, max: 5.5 },
    by: ['QuartzComponents', 'Robocraze', 'Microcontrollers Lab', 'Electropeak', 'Random Nerd Tutorials'],
    also: { labels: ['SQ', 'DS', 'SCL', 'SDA', 'VCC', 'GND', 'BAT'], by: ['QuartzComponents', 'Robocraze', 'Microcontrollers Lab', 'Electropeak', 'Random Nerd Tutorials'] },
  },
};
for (const [id, is] of Object.entries(OTHERS)) {
  test(`the ${id}: its labels, the boards they were seen on, and its supply`, () => {
    const e = early.entry(id)!;
    assert.deepEqual(e.pins.map((p) => `${labelOn(e, p.name)} ${p.type}${p.i2c ? ` ${p.i2c}` : ''}${p.drive === 'supply' ? ' by its supply' : p.drive ? ' unsaid' : p.gives ? ` ${p.gives} V` : ''}${p.maxVolts ? ` ${p.maxVolts} V at most` : ''}${p.pullUp ? ' pull-up' : ''}${p.optional ? ' may stay open' : ''}`), is.pins);
    assert.deepEqual(e.limits, is.supply && { supplyVolts: is.supply, ...(is.most ? { absoluteMaxSupplyVolts: is.most } : {}) });
    assert.deepEqual(e.module!.sets.map((s) => s.seen.map((x) => x.by)), [is.by, ...(is.also ? [is.also.by] : [])]);
    if (is.also) assert.deepEqual(e.pins.map((p) => labelOn(e, p.name, e.module!.sets[1].id)), is.also.labels);
    // Sources disagree on what DO does, so nothing is said of it.
    assert.doesNotMatch([e.note, e.module!.does, ...(e.module!.tell ?? [])].join(' '), /\bDO\b/);
    // A web page has no pages to name.
    assert.equal(e.source.pinoutPage, undefined);
  });
}
test('every module in the catalog is one of these', () => {
  assert.deepEqual(modules.map((e) => e.id).sort(), ['HC-SR04', ...Object.keys(OTHERS)].sort());
  for (const e of modules) for (const l of [e.module!.does, ...(e.module!.tell ?? []), ...e.module!.sets.flatMap((s) => s.tell ?? []), e.note ?? '']) assert.ok(l.length <= 80 && !/—|–|!/.test(l), l);
});

test('an entry that was checked already is taken again: a worker gets it so', () => {
  assert.deepEqual(checkEntry(structuredClone(catalog.entry('HC-SR04'))), catalog.entry('HC-SR04'));
});

test('a module lies with its pins at the edge towards the breadboard, and its wires start there', () => {
  const p = placeCircuit(loadWaiting('fourteen-modules-arduino'), early);
  for (const b of p.beside.filter((x) => x.package.type === 'MODULE')) {
    const { deep } = b.package.board!;
    const box = boxOf(b.package, b.lies);
    const above = b.lies.side === 'above';
    // How far its board stays clear of the breadboard, for the ends of the wires there not to hide its labels.
    assert.ok(Math.abs((above ? BOARD_EDGE.top - box.maxZ : box.minZ - BOARD_EDGE.bottom) - 1.5 - 6 / 2.54) < 1e-9, b.part);
    const edge = b.lies.top + (above ? deep / 2.54 : 0);
    for (const { socket } of b.pins) {
      assert.ok(socket.kind === 'socket');
      const out = above ? socket.y - edge : edge - socket.y;
      assert.ok(Math.abs(out + PINS_IN / 2.54) < 1e-9, `${b.part} ${socket.mark}`);
    }
  }
  // None has pins that stick out to a side.
  for (const e of modules) assert.equal(e.package.board!.header, e.pins.some((p) => !p.end) ? 'upright' : 'none', e.id);
});

test('a module is refused when a label could mean two pins, or was seen on no board', () => {
  const refused = (change: (e: CatalogEntry) => void, why: RegExp) => {
    const e = own();
    change(e);
    assert.throws(() => checkEntry(e), (x: unknown) => x instanceof CatalogError && why.test(x.message), String(why));
  };
  // The same label at two pins, however it is written.
  refused((e) => e.pins[2].labels!.push('trig'), /label trig could mean Trig or Echo/);
  refused((e) => e.pins[3].labels!.push('V CC'), /could mean VCC or GND/);
  refused((e) => e.pins[1].labels!.push('TRIG'), /lists the label TRIG twice/);
  refused((e) => (e.pins[0].labels = []), /VCC has no printed label/);
  refused((e) => (e.pins[0].labels = ['+']), /not named by its first label/);
  refused((e) => e.pins[0].labels!.push('+'), /label \+ was seen on no board/);
  // The sets of labels.
  refused((e) => (e.module!.sets = []), /labels seen on a real board/);
  refused((e) => (e.module!.sets[0].seen = []), /a board it was seen on/);
  refused((e) => (e.module!.sets[0].seen[0].url = 'http://example.com'), /https address/);
  refused((e) => delete e.module!.sets[0].labels.Echo, /one for each pin/);
  refused((e) => (e.module!.sets[0].labels.Echo = 'Trig'), /Trig is not a label of pin Echo/);
  refused((e) => (e.module!.sets = ['a', 'b'].map((id) => ({ ...e.module!.sets[0], id }))), /listed twice/);
  refused((e) => (e.module!.sets[0].seen = e.module!.sets[0].seen.slice(0, 1)), /two publishers/);
  refused((e) => (e.module!.sets[0].seen = [0, 0].map(() => e.module!.sets[0].seen[0])), /two publishers/);
  // A second kind of board: a circuit keeps which one the student's is, so each has an id.
  const second = (ids: (string | undefined)[]) => (e: CatalogEntry) => {
    e.pins[0].labels!.push('+');
    e.module!.sets.push({ labels: { ...e.module!.sets[0].labels, VCC: '+' }, seen: e.module!.sets[0].seen });
    e.module!.sets.forEach((s, i) => (s.id = ids[i]));
  };
  for (const ids of [[undefined, undefined], ['a', undefined], ['a', 'a'], ['a', 'other'], ['a', 'B c']]) refused(second(ids), /an id of its own/);
  const two = own();
  second(['a', 'b'])(two);
  assert.equal(labelOn(checkEntry(two), 'VCC', 'b'), '+');
  // One set, and other boards are known: asked about too, so the set has an id.
  refused((e) => (e.module!.others = true), /an id of its own/);
  refused((e) => {
    e.module!.sets[0].id = 'a';
    (e.module as { others?: unknown }).others = false;
  }, /others is true or left out/);
  const one = own();
  one.module!.others = true;
  one.module!.sets[0].id = 'a';
  assert.deepEqual(setsOf(checkEntry(one)), [{ id: 'a', labels: 'VCC Trig Echo GND' }]);
  // The same label at two pins on two kinds of board: whoever has it could not be told which it is.
  refused((e) => {
    e.pins[1].labels!.push('Echo');
    e.pins[2].labels!.push('Trig');
    e.module!.sets.push({ id: 'b', labels: { ...e.module!.sets[0].labels, Trig: 'Echo', Echo: 'Trig' }, seen: e.module!.sets[0].seen });
    e.module!.sets[0].id = 'a';
  }, /label Echo could mean Trig or Echo/);
  // A letter O and a digit 0 look the same on a board.
  refused((e) => {
    e.pins[1].labels!.push('EO');
    e.pins[2].labels!.push('E0');
  }, /label E0 could mean Trig or Echo/);
  refused((e) => {
    e.pins[1].also = ['ECH0'];
    e.source.alsoReference = 'x';
  }, /another name of pin Trig could mean Echo/);
  refused((e) => (e.limits = { supplyVolts: { min: 6, max: 5 } }), /from a least to a most/);
  // Its shape.
  refused((e) => (e.pins[0].number = 4), /labels, not numbers/);
  refused((e) => ((e.module as { facts: string }).facts = 'maker-datasheet'), /unknown kind of source/);
  refused((e) => delete e.package.board, /its board's size/);
  refused((e) => (e.package.board!.across = 8), /wider than its board/);
  refused((e) => (e.package.board!.holds![0].x = 60), /off it/);
  refused((e) => (e.package.board!.holds![0].shape = 'box'), /a shape and its size/);
  refused((e) => ((e.package.board!.holds![0] as { shape: string }).shape = 'toString'), /a shape and its size/);
  refused((e) => ((e.package.board as { header: string }).header = 'round'), /how its pins come out/);
  refused((e) => (e.package.board!.holes![0].y = 30), /a hole in its board/);
  refused((e) => ((e.package.board!.print![0] as { size: number }).size = 0), /printed on its board/);
  refused((e) => (e.package.board!.outline = [[0, 0], [45, 0], [45, 90]]), /corners of a module's board/);
  refused((e) => ((e.package.board!.holds![0] as { tone: string }).tone = 'pink'), /unknown tone/);
  refused((e) => ((e.package.board as { colour: string }).colour = 'pink'), /unknown colour/);
  refused((e) => (e.module!.tell = []), /tell must be a list of lines/);
  refused((e) => (e.pins[1].pullUp = true), /needs a pull-up/);
  // Its data and clock pins, and the pins that may stay open.
  refused((e) => (e.pins[1].i2c = 'data'), /one pin for data and one for the clock/);
  refused((e) => (e.pins[1].i2c = e.pins[2].i2c = 'clock'), /one pin for data and one for the clock/);
  refused((e) => (e.pins[2].optional = true), /openPinsReference/);
  // A display.
  refused((e) => Object.assign(e.package.board!.holds![0], { shape: 'lcd', deep: 20 }), /a shape and its size/);
  refused((e) => Object.assign(e.package.board!.holds![0], { shape: 'digits', deep: 20 }), /a shape and its size/);
  refused((e) => ((e.package.board as { header: string }).header = 'angled'), /how its pins come out/);
  refused((e) => Object.assign(e.package.board!.holds![0], { shape: 'power', deep: 5 }), /a shape and its size/);
  refused((e) => e.package.board!.print!.push({ draw: 'waves', x: 5, y: 5, across: 5, count: 0 }), /printed on its board/);
  refused((e) => Object.assign(e.package.board!.holds![0], { shape: 'holder', deep: 20, count: 2, block: true }), /how many cells it has/);
  refused((e) => (e.source.pinoutPage = 0), /pinout page number/);
  refused((e) => delete e.module, /the labels of one/);
  refused((e) => (e.pins[1].drive = 'supply'), /drives to its supply/);
  const chip = structuredClone(files.find((e) => e.id === 'NE555P')!);
  chip.pins[0].labels = ['GND'];
  assert.throws(() => checkEntry(chip), /only a module's pins have labels/);
  const open = structuredClone(files.find((e) => e.id === 'NE555P')!);
  delete open.limits!.supplyVolts!.min;
  assert.throws(() => checkEntry(open), /only a module may have the most alone/);
});

// --- circuits with modules ---

const pointY = (p: Point): number => (p.kind === 'hole' ? rowY(p.row) : p.kind === 'rail' ? railY(p.rail) : p.y);

// Any number of HC-SR04s on a board, a bench supply or nothing else, with an LED on some Echos.
function sonars(count: number, on: 'ARDUINO-UNO' | 'ARDUINO-NANO' | 'RPI-PICO' | 'bench', leds = 0): Circuit {
  const vcc = { name: 'VCC', pins: on === 'bench' ? [] : [`U1.${on === 'RPI-PICO' ? 'VBUS' : '5V'}`] };
  const gnd = { name: 'GND', pins: on === 'bench' ? [] : ['U1.GND'] };
  const nets: Circuit['nets'] = [];
  const parts: Circuit['parts'] = on === 'bench' ? [] : [{ ref: 'U1', kind: 'ic', part: on }];
  for (let i = 0; i < count; i++) {
    const ref = `U${i + 2}`;
    parts.push({ ref, kind: 'ic', part: 'HC-SR04' });
    vcc.pins.push(`${ref}.VCC`);
    gnd.pins.push(`${ref}.GND`);
    const pin = (n: number) => (on === 'RPI-PICO' ? `U1.GP${n}` : `U1.D${n}`);
    const free = on === 'bench' ? [] : [pin(2 + 2 * i), pin(3 + 2 * i)];
    if (free.length) nets.push({ name: `T${i}`, pins: [`${ref}.Trig`, free[0]] });
    const echo = [`${ref}.Echo`, ...free.slice(1)];
    if (i < leds) {
      parts.push({ ref: `R${i + 1}`, kind: 'resistor', value: '330' }, { ref: `D${i + 1}`, kind: 'led', value: 'red' });
      echo.push(`R${i + 1}.1`);
      nets.push({ name: `L${i}`, pins: [`R${i + 1}.2`, `D${i + 1}.A`] });
      gnd.pins.push(`D${i + 1}.K`);
    }
    if (echo.length > 1) nets.push({ name: `E${i}`, pins: echo });
  }
  return { format: 'circuitplan/circuit@0', title: `${count} HC-SR04 on ${on}`, supplies: on === 'bench' ? [{ net: 'VCC', volts: 5 }, { net: 'GND', volts: 0 }] : [], parts, nets: [vcc, gnd, ...nets] };
}
const sides = (p: Placement) => p.beside.filter((b) => b.package.type === 'MODULE').map((b) => b.lies.side);
const mark = (p: Placement, id: string) => {
  const { from } = p.jumpers.find((j) => j.id === id)!;
  return from.kind === 'socket' ? from.mark : '';
};

test('one module lies above the breadboard, a wire from each of its pins, short and straight', () => {
  const c = loadFixture('hcsr04-arduino');
  assert.deepEqual([...validateCircuit(c, catalog), ...supplyIssues(c, catalog), ...electricalChecks(c, catalog)], []);
  const p = placeCircuit(c, catalog);
  assert.deepEqual(verifyPlacement(c, catalog, p), []);
  assert.deepEqual(p.beside.map((b) => [b.ref, b.lies.side]), [['U1', 'left'], ['U2', 'above']]);
  assert.ok(p.ics.length === 0, 'nothing of it is in the breadboard');
  const mine = p.jumpers.filter((j) => j.from.kind === 'socket' && j.from.ref === 'U2');
  assert.equal(mine.length, 4);
  for (const j of mine) {
    assert.equal(j.from.col, j.to.col, `${j.id} is straight`);
    assert.ok(j.to.kind === 'rail' ? j.to.rail.startsWith('top') : j.to.kind === 'hole' && j.to.row === 'a', `${j.id} is short`);
  }
});

test('the row above fills up first, then the row below, and nothing lies on anything', () => {
  for (const [count, above] of [[1, 1], [3, 3], [5, 3], [6, 3]]) {
    for (const on of ['ARDUINO-UNO', 'bench'] as const) {
      const c = sonars(count, on, on === 'bench' ? count : 0);
      const p = placeCircuit(c, catalog);
      assert.deepEqual(verifyPlacement(c, catalog, p), [], c.title);
      assert.equal(sides(p).filter((s) => s === 'above').length, above, c.title);
      assert.equal(sides(p).filter((s) => s === 'below').length, count - above, c.title);
      for (const b of p.beside.filter((x) => x.lies.side === 'below')) for (const pin of b.pins) assert.ok(pin.socket.y > BOARD_EDGE.bottom && pin.socket.y < BOARD_EDGE.bottom + 5, 'its pins are towards the breadboard');
    }
  }
  assert.throws(() => placeCircuit(sonars(7, 'bench', 7), catalog), (e: unknown) => e instanceof PlacementError && e.code === 'NO_ROOM' && /^There is no room left beside the breadboard for U8\./.test(e.message));
});

test('modules go with a Nano or a Pico on the breadboard, a bench supply, parts and flat wires', () => {
  for (const c of [sonars(1, 'ARDUINO-NANO'), sonars(4, 'ARDUINO-NANO', 2), sonars(2, 'RPI-PICO', 1), sonars(2, 'ARDUINO-UNO', 2), sonars(4, 'bench', 4)]) {
    for (const wires of ['jumper', 'flat'] as const) assert.deepEqual(verifyPlacement(c, catalog, placeCircuit(c, catalog, undefined, { wires })), [], `${c.title}, ${wires}`);
  }
});

test('modules of any size keep clear of each other, each as near its columns as they allow', () => {
  const module = (ref: string, across: number, pins: number, want?: number): ModuleToLay => ({ ref, pack: { type: 'MODULE', pins, board: { across, deep: 20 } } as BesidePack, ...(want === undefined ? {} : { cost: (c: number) => Math.abs(c - want) }) });
  const row = [module('U1', 45, 4, 40), module('U2', 15, 3, 40), module('U3', 30, 5), module('U4', 15, 3, 60)];
  const lies = layModules(FULL_830, row);
  assert.equal(lies.size, 4);
  const spans = row.map((m) => ({ ref: m.ref, from: lies.get(m.ref)!.left, to: lies.get(m.ref)!.left + m.pack.board!.across / 2.54 })).sort((a, b) => a.from - b.from);
  spans.forEach((s, i) => assert.ok(s.from >= (i ? spans[i - 1].to + 1 : boardEnds(FULL_830).left) - 1e-9, `${s.ref} is clear`));
  assert.ok(spans.at(-1)!.to <= boardEnds(FULL_830).right + 1e-9);
  assert.deepEqual([...lies.values()].map((l) => l.side), ['above', 'above', 'above', 'above']);
  // By itself, right over them.
  assert.equal(layModules(FULL_830, [module('U1', 15, 3, 40)]).get('U1')!.left + (15 / 2.54 - 2) / 2, 40);
});

test('the second check finds a module that lies on something, or a pin with another label', () => {
  const c = sonars(2, 'bench', 2);
  const good = placeCircuit(c, catalog);
  const codes = (change: (p: Placement) => void) => {
    const p = structuredClone(good);
    change(p);
    return new Set(verifyPlacement(c, catalog, p).map((i) => i.code));
  };
  assert.ok(codes((p) => (p.beside[1].lies = p.beside[0].lies)).has('BODIES_COLLIDE'));
  assert.ok(codes((p) => (p.beside[0].lies = { side: 'above', left: 5, top: 2 })).has('BODIES_COLLIDE'));
  assert.ok(codes((p) => (p.beside[0].pins[1].socket.mark = 'Echo')).has('WRONG_PINS'));
  assert.ok(codes((p) => (p.beside[0].pins[1].socket.col += 1)).has('IC_PIN_MISPLACED'));
});

test('the second check finds modules that overlap a little, and one on the microcontroller board', () => {
  const c = loadFixture('six-modules-arduino');
  const good = placeCircuit(c, catalog);
  assert.deepEqual(verifyPlacement(c, catalog, good), []);
  const said = (change: (p: Placement) => void) => {
    const p = structuredClone(good);
    change(p);
    return verifyPlacement(c, catalog, p).filter((i) => i.code === 'BODIES_COLLIDE').map((i) => i.message);
  };
  const row = (p: Placement) => p.beside.filter((b) => b.lies.side === 'above').sort((a, b) => a.lies.left - b.lies.left);
  // The second one from the left, moved half a hole into the first.
  const [first, second] = row(good);
  const into = boxOf(first.package, first.lies).maxX - 0.5;
  const pair = [first, second].map((b) => b.ref).sort();
  assert.deepEqual(said((p) => (row(p)[1].lies.left = into)), [`${pair[1]} would lie on ${pair[0]}.`]);
  // Any of them off the breadboard's end, over the Uno, above it or below.
  for (const side of ['above', 'below'] as const) {
    for (const b of good.beside.slice(1)) {
      const top = side === 'above' ? BOARD_EDGE.top - outlineOf(b.package).width : BOARD_EDGE.bottom;
      assert.ok(said((p) => (p.beside.find((x) => x.ref === b.ref)!.lies = { side, left: -28, top })).includes(`${b.ref} would lie on U1.`), `${b.ref} ${side}`);
    }
  }
});

test('six modules on one Uno: five above, one below, and every wire of a module short', () => {
  const c = loadFixture('six-modules-arduino');
  for (const wires of ['jumper', 'flat'] as const) {
    const p = placeCircuit(c, catalog, undefined, { wires });
    assert.deepEqual(verifyPlacement(c, catalog, p), []);
    assert.deepEqual(sides(p), ['above', 'above', 'above', 'above', 'above', 'below']);
    for (const j of p.jumpers) if (j.from.kind === 'socket' && j.from.ref !== 'U1') assert.ok(Math.hypot(j.from.col - j.to.col, j.from.y - pointY(j.to)) < 10, j.id);
    // The Uno gives both supplies: the other rails are joined to the ones its wires go to.
    const rail = (net: string) => p.jumpers.flatMap((j) => (j.net === net && j.from.kind === 'socket' && j.from.ref === 'U1' && j.to.kind === 'rail' ? [j.to.rail] : []))[0];
    assert.deepEqual(p.supplies.map((s) => s.rail), p.supplies.map((s) => rail(s.net)));
    for (const j of p.jumpers.filter((x) => x.purpose === 'rail-bridge')) assert.ok(j.from.kind === 'rail' && j.from.rail === rail(j.net), j.id);
  }
});

test("a board's power wire does not come up under a module's wire", () => {
  for (const name of fixtures) {
    const p = placeCircuit(load(name), catalogFor(name));
    const refs = p.beside.filter((b) => b.package.type === 'MODULE').map((b) => b.ref);
    const from = (mine: boolean) => p.jumpers.filter((j) => j.from.kind === 'socket' && refs.includes(j.from.ref) === mine);
    for (const j of from(false).filter((x) => x.to.kind === 'rail')) {
      for (const m of from(true)) {
        const [y, a, b] = [pointY(j.to), pointY(m.from), pointY(m.to)];
        const over = y > Math.min(a, b) && y < Math.max(a, b) && Math.abs(m.from.col + ((m.to.col - m.from.col) * (y - a)) / (b - a) - j.to.col) < 0.5;
        assert.ok(!over, `${name}: ${j.id} under ${m.id}`);
      }
    }
  }
});

test('more modules than fit are told on the Check screen, in one line, just when they do not fit', () => {
  const c = sonars(6, 'bench');
  assert.deepEqual(supplyIssues(c, catalog), []);
  const said = (n: number) => supplyIssues(sonars(n, 'bench'), catalog).map((i) => `${i.code}: ${i.message}`);
  assert.deepEqual(said(7), ['TOO_MANY_MODULES: There is no room beside the breadboard for U8. Remove a module.']);
  assert.deepEqual(said(8), ['TOO_MANY_MODULES: There is no room beside the breadboard for U8 and U9. Remove 2 modules.']);
  assert.ok(said(20)[0].length <= 90 + 'TOO_MANY_MODULES: '.length, said(20)[0]);
});

test("the supply's leads go into the rails where no module is in their way", () => {
  const c = sonars(1, 'bench', 1);
  const p = placeCircuit(c, catalog);
  const box = p.beside[0];
  for (const l of leadEnds(p, p.supplies)) assert.ok(l.at.rail.startsWith('bottom') || l.at.col > box.lies.left + 45 / 2.54, `${l.label} by column ${l.at.col}`);
});

// --- the steps ---

test('the steps of the HC-SR04 on an Arduino, word for word', () => {
  const c = loadFixture('hcsr04-arduino');
  const steps = buildSteps(c, catalog, placeCircuit(c, catalog));
  const place = steps.find((s) => s.item?.id === 'U2')!;
  assert.deepEqual([place.title, place.at, place.notes], [
    'Place U2 (HC-SR04)',
    ['Above the breadboard'],
    ['Lay it flat, pins towards the breadboard.', 'Go by the labels, not by the order of the pins.'],
  ]);
  const wires = steps.filter((s) => /^Wire U2/.test(s.title));
  // Its power goes in last, plus after ground.
  assert.deepEqual(wires.map((s) => s.title), ['Wire U2 pin Trig', 'Wire U2 pin Echo', 'Wire U2 pin GND', 'Wire U2 pin VCC']);
  assert.deepEqual(wires.map((s) => s.at[0]), ['U2 Trig', 'U2 Echo', 'U2 GND', 'U2 VCC']);
  // How one goes on is said once.
  assert.deepEqual(wires.map((s) => s.notes), [['Push the female end onto the pin.'], [], [], []]);
  assert.ok(wires.every((s) => s.need?.label === 'Female-to-male jumper wire'));
  assert.equal(steps.findLast((s) => s.group === 'Wires'), wires.at(-1));
  assert.ok(steps[0].kit!.some((k) => k.kind === 'module' && k.label === 'HC-SR04'));
  assert.equal(steps[0].kit!.filter((k) => k.label === 'Female-to-male jumper wire').reduce((n, k) => n + k.count, 0), 4);
  const before = steps.find((s) => s.checklist)!;
  assert.ok(before.checklist!.includes('On U2, VCC goes to + and GND to -.'));
  // It has no datasheet to compare it with; the Arduino has.
  assert.deepEqual(before.compare?.sheets.map((s) => s.refs), [['U1']]);
  assert.deepEqual(steps.find((s) => s.power)!.power!.usb, ['U1']);
});

test('a kind of board with fewer pins is one of a module, with its own looks and supply', () => {
  const line = () => structuredClone(files.find((e) => e.id === 'LINE-SENSOR')!);
  const refused = (change: (e: CatalogEntry) => void, why: RegExp) => {
    const e = line();
    change(e);
    assert.throws(() => checkEntry(e), (x: unknown) => x instanceof CatalogError && why.test(x.message), String(why));
  };
  // The first kind has every pin, and one with fewer its power pins and a board.
  refused((e) => e.module!.sets.reverse(), /one for each pin/);
  refused((e) => delete e.module!.sets[1].labels.GND, /still has its power pins/);
  refused((e) => delete e.module!.sets[1].board, /its board's size/);
  refused((e) => (e.module!.sets[1].labels.X = 'X'), /one for each pin/);
  refused((e) => (e.module!.sets[1].limits = { supplyVolts: { min: 6, max: 5 } }), /from a least to a most/);
  refused((e) => (e.module!.sets[1].tell = []), /tell must be a list of lines/);
  const [four, three] = ['vcc-gnd-do-ao', 's-vplus-g'].map((id) => early.entry('LINE-SENSOR', id)!);
  assert.deepEqual([four.pins.length, four.package.pins, four.limits, four.module!.tell], [4, 4, { supplyVolts: { max: 5 } }, ['The labels are on the side with the sensor.']]);
  assert.deepEqual([three.pins.map((p) => [p.number, p.name]), three.package.pins, three.limits, three.module!.tell], [[[1, 'VCC'], [2, 'GND'], [3, 'DO']], 3, { supplyVolts: { max: 5 } }, undefined]);
  assert.equal(early.entry('LINE-SENSOR', 's-vplus-g'), three);
  // One with a supply of its own has that.
  const apart = line();
  apart.module!.sets[1].limits = { supplyVolts: { min: 3, max: 4 } };
  const other = createCatalog([apart], { minReviews: 1 });
  assert.deepEqual([other.entry('LINE-SENSOR')!.limits, other.entry('LINE-SENSOR', 's-vplus-g')!.limits], [{ supplyVolts: { max: 5 } }, { supplyVolts: { min: 3, max: 4 } }]);
  // Any other module is itself, whatever was picked, and so is this one until something was.
  assert.equal(early.entry('KY-026', 'vcc-gnd-do-ao'), early.entry('KY-026'));
  for (const said of [undefined, 'other', 'a-new-set']) assert.equal(early.entry('LINE-SENSOR', said), early.entry('LINE-SENSOR'));
});

test('a wire on a pin the picked kind does not have stops the build, said once, and its link still opens', async () => {
  const c = giveLabels(loadFixture('line-arduino'), 'U2', 's-vplus-g');
  const message = 'U2 has no AO pin with those labels. Take its wire off.';
  assert.deepEqual(supplyIssues(c, early), [{ code: 'PIN_NOT_ON_BOARD', ref: 'U2', pin: 'AO', message }]);
  assert.deepEqual(stillToDo(c, early).map((t) => [t.text, t.wrong]), [[message, true]]);
  assert.throws(() => placeCircuit(c, early), (e: unknown) => e instanceof PlacementError && e.message === message);
  assert.deepEqual((await fromShareCode(await toShareCode(c), early)).parts, c.parts);
  assert.deepEqual(supplyIssues(loadFixture('line-arduino'), early), []);
});

// The lines of the step that lays each of the others down, and of one of its wires.
const VCC_GND = 'On U2, VCC goes to + and GND to -.';
const LAID: Record<string, { place: string; at: string[]; notes: string[]; wire: string; wires?: number; power: string; fault: string }> = {
  'joystick-arduino': { place: 'Joystick', notes: ['Go by the labels, not by the order of the pins.', 'Turn on the pull-up for SW in your code.'], at: ['Above the breadboard'], wire: 'VRx', power: 'On U2, +5V goes to + and GND to -.', fault: 'U2: +5V wire on +, GND wire on -.' },
  'pir-arduino': { place: 'HC-SR501', notes: ['Go by the labels, not by the order of the pins.', 'Lift the white dome to read the labels.'], at: ['Above the breadboard'], wire: 'OUT', power: 'On U2, VCC goes to + and GND to -.', fault: 'U2: VCC wire on +, GND wire on -.' },
  'ir-obstacle-arduino': { place: 'IR obstacle sensor', notes: ['Lay it flat, pins towards the breadboard.', 'Go by the labels, not by the order of the pins.'], at: ['Above the breadboard'], wire: 'OUT', power: 'On U2, VCC goes to + and GND to -.', fault: 'U2: VCC wire on +, GND wire on -.' },
  // Printed signs are told apart from the rails.
  'water-level-arduino': { place: 'Water level sensor', notes: ['Go by the labels, not by the order of the pins.', 'Only its bare metal traces may get wet.'], at: ['Above the breadboard'], wire: 'S', power: 'On U2, pin + goes to rail + and pin - to rail -.', fault: 'U2: pin + on rail +, pin - on rail -.' },
  'sound-arduino': { place: 'Sound sensor', notes: ['Lay it flat, pins towards the breadboard.', 'Go by the labels, not by the order of the pins.'], at: ['Above the breadboard'], wire: 'AO', power: 'On U2, pin + goes to rail + and pin G to rail -.', fault: 'U2: pin + on rail +, pin G on rail -.' },
  'flame-arduino': { place: 'Flame sensor', notes: ['Go by the labels, not by the order of the pins.', 'Keep it back from the flame.'], at: ['Above the breadboard'], wire: 'G', power: 'On U2, pin + goes to rail + and pin G to rail -.', fault: 'U2: pin + on rail +, pin G on rail -.' },
  'flame-esp32': { place: 'Flame sensor', notes: ['Go by the labels, not by the order of the pins.', 'Keep it back from the flame.'], at: ['Above the breadboard'], wire: 'GND', power: 'On U2, VCC goes to + and GND to -.', fault: 'U2: VCC wire on +, GND wire on -.' },
  'gas-arduino': { place: 'MQ-2', notes: ['Do not touch the metal can, as it gets hot.', 'The labels are on the underside.'], at: ['Above the breadboard'], wire: 'AO', power: 'On U2, VCC goes to + and GND to -.', fault: 'U2: VCC wire on +, GND wire on -.' },
  'dht11-arduino': { place: 'DHT11', notes: ['Lay it flat, pins towards the breadboard.', 'Go by the labels, not by the order of the pins.'], at: ['Above the breadboard'], wire: 'out', power: 'On U2, pin + goes to rail + and pin - to rail -.', fault: 'U2: pin + on rail +, pin - on rail -.' },
  'dht11-vcc-arduino': { place: 'DHT11', notes: ['Lay it flat, pins towards the breadboard.', 'Go by the labels, not by the order of the pins.'], at: ['Above the breadboard'], wire: 'DATA', power: 'On U2, VCC goes to + and GND to -.', fault: 'U2: VCC wire on +, GND wire on -.' },
  'dht11-vcc-esp32': { place: 'DHT11', notes: ['Lay it flat, pins towards the breadboard.', 'Go by the labels, not by the order of the pins.'], at: ['Above the breadboard'], wire: 'DATA', power: 'On U2, VCC goes to + and GND to -.', fault: 'U2: VCC wire on +, GND wire on -.' },
  'dht11-esp32': { place: 'DHT11', notes: ['Lay it flat, pins towards the breadboard.', 'Go by the labels, not by the order of the pins.'], at: ['Above the breadboard'], wire: 'out', power: 'On U2, pin + goes to rail + and pin - to rail -.', fault: 'U2: pin + on rail +, pin - on rail -.' },
  'soil-moisture-arduino': { place: 'Soil moisture sensor', notes: ['Two wires join the fork to the other two pins, either way round.', 'The labels may be under the pins.'], at: ['Above the breadboard'], wire: 'AO', power: 'On U2, VCC goes to + and GND to -.', fault: 'U2: VCC wire on +, GND wire on -.' },
  'rotary-encoder-arduino': { place: 'Rotary encoder', notes: ['Go by the labels, not by the order of the pins.', 'Turn on the pull-up for SW in your code.'], at: ['Above the breadboard'], wire: 'CLK', power: 'On U2, pin + goes to rail + and pin GND to rail -.', fault: 'U2: pin + on rail +, pin GND on rail -.' },
  'lcd-arduino': { place: 'LCD 1602 with I2C', notes: ['Go by the labels, not by the order of the pins.', 'The labels are on the small board on its back.'], at: ['Above the breadboard'], wire: 'SDA', power: VCC_GND, fault: 'U2: VCC wire on +, GND wire on -.' },
  'oled-arduino': { place: 'OLED display', notes: ['Lay it flat, pins towards the breadboard.', 'Go by the labels, not by the order of the pins.'], at: ['Above the breadboard'], wire: 'SCL', power: VCC_GND, fault: 'U2: VCC wire on +, GND wire on -.' },
  'four-digits-arduino': { place: '4-digit display', notes: ['Go by the labels, not by the order of the pins.', 'On most boards the labels are on the back.'], at: ['Above the breadboard'], wire: 'DIO', power: VCC_GND, fault: 'U2: VCC wire on +, GND wire on -.' },
  'clock-arduino': { place: 'DS3231', notes: ['Use a rechargeable LIR2032 in it, not a CR2032.', 'Leave 32K and SQW without a wire.'], at: ['Above the breadboard'], wire: 'SDA', wires: 4, power: VCC_GND, fault: 'U2: VCC wire on +, GND wire on -.' },
  'gyro-arduino': { place: 'MPU-6050', notes: ['Go by the labels, not by the order of the pins.', 'Leave XDA, XCL, AD0 and INT without a wire.'], at: ['Above the breadboard'], wire: 'SCL', wires: 4, power: VCC_GND, fault: 'U2: VCC wire on +, GND wire on -.' },
  'line-arduino': { place: 'Line sensor', notes: ['Go by the labels, not by the order of the pins.', 'The labels are on the side with the sensor.'], at: ['Above the breadboard'], wire: 'AO', power: VCC_GND, fault: 'U2: VCC wire on +, GND wire on -.' },
  'line-three-arduino': { place: 'Line sensor', notes: ['Lay it flat, pins towards the breadboard.', 'Go by the labels, not by the order of the pins.'], at: ['Above the breadboard'], wire: 'S', wires: 3, power: 'On U2, V+ goes to + and G to -.', fault: 'U2: V+ wire on +, G wire on -.' },
  'bluetooth-arduino': { place: 'HC-05', notes: ['The labels are on the underside.', 'Leave STATE and EN without a wire.'], at: ['Above the breadboard'], wire: 'RXD', wires: 4, power: VCC_GND, fault: 'U2: VCC wire on +, GND wire on -.' },
  'bluetooth-esp32': { place: 'HC-05', notes: ['The labels are on the underside.', 'Leave STATE and EN without a wire.'], at: ['Above the breadboard'], wire: 'TXD', wires: 4, power: VCC_GND, fault: 'U2: VCC wire on +, GND wire on -.' },
  'bluetooth-hc06-arduino': { place: 'HC-06', notes: ['The labels are on the underside.', 'STATE and EN are printed there too, but have no pins.'], at: ['Above the breadboard'], wire: 'RXD', power: VCC_GND, fault: 'U2: VCC wire on +, GND wire on -.' },
  'speed-arduino': { place: 'Speed sensor', notes: ['Go by the labels, not by the order of the pins.', 'The labels may be under the pins.'], at: ['Above the breadboard'], wire: 'OUT', power: 'On U2, 5V goes to + and GND to -.', fault: 'U2: 5V wire on +, GND wire on -.' },
  'speed-esp32': { place: 'Speed sensor', notes: ['Go by the labels, not by the order of the pins.', 'The labels may be under the pins.'], at: ['Above the breadboard'], wire: 'OUT', power: 'On U2, 5V goes to + and GND to -.', fault: 'U2: 5V wire on +, GND wire on -.' },
  'button-module-arduino': { place: 'Push button module', notes: ['Go by the labels, not by the order of the pins.', 'The pin with no label is the supply.'], at: ['Above the breadboard'], wire: 'S', power: 'On U2, the pin with no label goes to rail + and pin - to rail -.', fault: 'U2: the pin with no label on rail +, pin - on rail -.' },
  'reed-arduino': { place: 'Reed switch', notes: ['Go by the labels, not by the order of the pins.', 'Leave AO without a wire.'], at: ['Above the breadboard'], wire: 'DO', wires: 3, power: 'On U2, pin + goes to rail + and pin G to rail -.', fault: 'U2: pin + on rail +, pin G on rail -.' },
  'ds1307-arduino': { place: 'DS1307', notes: ['Its two rows of holes are joined, so use only one.', 'Leave SQ, DS and BAT without a wire.'], at: ['Above the breadboard'], wire: 'SDA', wires: 4, power: VCC_GND, fault: 'U2: VCC wire on +, GND wire on -.' },
  'touch-arduino': { place: 'Touch sensor', notes: ['Go by the labels, not by the order of the pins.', 'The labels are on the side with the chip.'], at: ['Above the breadboard'], wire: 'I/O', power: VCC_GND, fault: 'U2: VCC wire on +, GND wire on -.' },
};
for (const [name, is] of Object.entries(LAID)) {
  test(`${name}: nothing wrong with it, and its steps word for word`, () => {
    const [c, catalog] = [load(name), catalogFor(name)];
    assert.deepEqual([...validateCircuit(c, catalog), ...supplyIssues(c, catalog), ...electricalChecks(c, catalog), ...stillToDo(c, catalog)], []);
    const p = placeCircuit(c, catalog);
    const steps = buildSteps(c, catalog, p);
    const place = steps.find((s) => s.item?.id === 'U2')!;
    assert.deepEqual([place.title, place.at, place.notes], [`Place U2 (${is.place})`, is.at, is.notes]);
    assert.equal(steps.find((s) => s.title === `Wire U2 pin ${is.wire}`)!.at[0], `U2 ${is.wire}`);
    const wires = is.wires ?? catalog.entry(c.parts[1].part!)!.pins.length;
    assert.equal(steps.filter((s) => s.title.startsWith('Wire U2') && s.need?.label === 'Female-to-male jumper wire').length, wires);
    assert.ok(steps.find((s) => s.checklist)!.checklist!.includes(is.power));
    assert.ok(steps.at(-1)!.finish!.checks.some((x) => x.text === is.fault));
  });
}

test('the pull-up of a switch is told only where a program reads it and no resistor does it', () => {
  const c = loadFixture('joystick-arduino');
  const told = (x: Circuit) => buildSteps(x, catalog, placeCircuit(x, catalog)).find((s) => s.item?.id === 'U2')!.notes.filter((n) => /pull-up/.test(n));
  assert.equal(told(c).length, 1);
  assert.deepEqual(told({ ...c, nets: c.nets.filter((n) => n.name !== 'PRESS') }), []);
  const nets = c.nets.map((n) => (n.name === 'PRESS' ? { ...n, pins: [...n.pins, 'R1.1'] } : n.name === '5V' ? { ...n, pins: [...n.pins, 'R1.2'] } : n));
  assert.deepEqual(told({ ...c, parts: [...c.parts, { ref: 'R1', kind: 'resistor', value: '10k' }], nets }), []);
});

test('no step ever says where a pin of a module is, and every line about one is short', () => {
  assert.ok(fixtures.length >= 12);
  for (const c of [...fixtures.map(load), sonars(5, 'bench', 5), sonars(4, 'ARDUINO-NANO', 2)]) {
    const p = placeCircuit(c, early);
    const steps = buildSteps(c, early, p);
    const refs = p.beside.filter((b) => b.package.type === 'MODULE').map((b) => b.ref);
    const about = steps.filter((s) => refs.some((r) => s.item?.id === r || s.title.startsWith(`Wire ${r} `)));
    assert.ok(about.length > refs.length);
    const look = steps.at(-1)!.finish!.look;
    for (const l of look) assert.ok(l.length <= LONGEST_CHECK, `${l.length}: ${l}`);
    // Where the other end goes may name a chip's pin by its number.
    const lines = [...about.flatMap((s) => [s.title, ...s.notes.filter((n) => !n.startsWith('Connects'))]), ...steps.flatMap((s) => s.checklist ?? []).filter((l) => refs.some((r) => l.startsWith(`On ${r},`))), ...look.filter((l) => refs.some((r) => l.includes(r)))];
    for (const l of lines) {
      assert.ok(l.length <= LONGEST_CHECK, `${l.length}: ${l}`);
      assert.doesNotMatch(l, /\bpin \d(?!V\b|\.3V\b)|\d(st|nd|rd|th)\b|from the (left|right)|left to right|—|–|!/, l);
    }
    for (const n of about.flatMap((s) => s.notes)) assert.ok(n.length <= LONGEST_CHECK, n);
    for (const s of about.filter((x) => x.title.startsWith('Wire'))) assert.equal(s.at[0], `${s.title.split(' ')[1]} ${{ 'no label': 'pin with no label', 'ground symbol': 'pin with the ground symbol' }[mark(p, s.item!.id)] ?? mark(p, s.item!.id)}`);
  }
});

test('everything said about the circuits with modules is one short line', () => {
  // On 3.3 V, on 5 V and on 12 V, whatever that does to them, and with a pin left out.
  const changed = (c: Circuit): Circuit[] => [
    c,
    ...['3V3', 'VBUS', '5V', 'VIN'].filter((n) => early.pins(c.parts[0].part!)!.includes(n)).map((n) => ({ ...c, nets: c.nets.map((x, i) => (i ? x : { ...x, pins: [`U1.${n}`, ...x.pins.slice(1)] })) })),
    { ...c, supplies: [{ net: c.nets[0].name, volts: 12 }], nets: c.nets.map((x, i) => (i ? x : { ...x, pins: x.pins.slice(1) })) },
    ...c.nets.map((n) => ({ ...c, nets: c.nets.filter((x) => x !== n) })),
  ];
  for (const c of fixtures.map(load).flatMap(changed)) {
    for (const { message } of [...supplyIssues(c, early), ...electricalChecks(c, early)]) {
      assert.ok(message.length <= 90, `${message.length}: ${message}`);
      assert.doesNotMatch(message, /—|–|!|datasheet/, message);
    }
    for (const t of stillToDo(c, early)) assert.doesNotMatch(t.text, /U[2-7].*pin \d/, t.text);
  }
});

test('with flat wires, those of a module are jumper wires all the same, after the parts', () => {
  const c = loadFixture('hcsr04-esp32');
  const steps = buildSteps(c, catalog, placeCircuit(c, catalog, undefined, { wires: 'flat' }));
  const wires = steps.filter((s) => /^Wire U2/.test(s.title));
  assert.equal(wires.length, 4);
  assert.ok(wires.every((s) => s.group === 'Jumpers'));
});

test('the last step has a line for each module, and shows both its power wires', () => {
  const c = loadFixture('hcsr04-arduino');
  const steps = buildSteps(c, catalog, placeCircuit(c, catalog));
  const line = steps.at(-1)!.finish!.checks.find((x) => x.text.startsWith('U2'))!;
  assert.equal(line.text, 'U2: VCC wire on +, GND wire on -.');
  assert.deepEqual([line.step, ...line.also!].map((i) => steps[i].title), ['Wire U2 pin VCC', 'Wire U2 pin GND']);
  // Its power wires have that line, and no other.
  assert.ok(!steps.at(-1)!.finish!.checks.some((x) => /Wire: U2 pin (VCC|GND)/.test(x.text)));
  // So many that they share one.
  const many = sonars(6, 'ARDUINO-UNO', 6);
  const checks = buildSteps(many, catalog, placeCircuit(many, catalog)).at(-1)!.finish!.checks;
  assert.ok(checks.some((x) => /^U\d.*VCC wire on|^Modules: each power wire is where its step says\.$/.test(x.text)));
});

test('a module on a supply without a rail says its volts, not a rail', () => {
  const c = loadFixture('hcsr04-arduino');
  const both: Circuit = {
    ...c,
    parts: [...c.parts, { ref: 'R1', kind: 'resistor', value: '1k' }, { ref: 'D1', kind: 'led', value: 'red' }],
    nets: [{ name: '5V', pins: ['U1.5V', 'R1.1'] }, { name: 'L', pins: ['R1.2', 'D1.A'] }, { name: '3V3', pins: ['U1.3V3', 'U2.VCC'] }, ...c.nets.slice(1, 3), { name: 'GND', pins: ['U2.GND', 'U1.GND', 'D1.K'] }],
  };
  const p = placeCircuit(both, catalog);
  assert.deepEqual(verifyPlacement(both, catalog, p), []);
  const steps = buildSteps(both, catalog, p);
  assert.ok(steps.find((s) => s.checklist)!.checklist!.includes('On U2, VCC goes to +3.3 V and GND to -.'));
  assert.deepEqual(electricalChecks(both, catalog).map((f) => f.message), ['U2 gets 3.3 V. Its guides agree on 5 V.']);
});

// --- which labels are on the student's board ---

const [PLUS, VCC] = ['ao-g-plus-do', 'vcc-gnd-do-ao'];
const flame = (labels?: string): Circuit => giveLabels(loadFixture('flame-arduino'), 'U2', labels);

test('a module whose boards print different labels is asked about, once, until it is settled', () => {
  assert.deepEqual([LABELS_ASKED, ANY_ORDER, CANT_WIRE], ['Which labels are on your board?', 'Any order is fine.', "We can't wire this board safely yet."]);
  const sets = [{ id: PLUS, labels: 'AO G + DO' }, { id: VCC, labels: 'VCC GND DO AO' }];
  assert.deepEqual(askLabels(flame(), catalog), [{ ref: 'U2', name: 'Flame sensor', sets }]);
  assert.deepEqual(askLabels(flame('other'), catalog), [{ ref: 'U2', name: 'Flame sensor', sets, other: true }]);
  // An answer this version does not know is none.
  assert.equal(askLabels(flame('a-new-set'), catalog).length, 1);
  for (const id of [PLUS, VCC]) assert.deepEqual(askLabels(flame(id), catalog), []);
  // One for each such module, and none for the others.
  const c = loadFixture('eight-modules-arduino');
  assert.deepEqual(askLabels(c, catalog), []);
  assert.deepEqual(askLabels(giveLabels(c, 'U9'), catalog).map((x) => x.ref), ['U9']);
  assert.deepEqual(askLabels({ ...c, parts: c.parts.map(({ labels: _, ...p }) => ({ ...p, part: p.ref === 'U8' ? 'KY-026' : p.part })) }, catalog).map((x) => x.ref), ['U3', 'U4', 'U5', 'U6', 'U7', 'U8', 'U9']);
  // Another part in its place is asked about anew.
  assert.equal(changePart(flame(PLUS), 'U2', 'KY-037').parts[1].labels, undefined);
  assert.deepEqual(askLabels(duplicatePart(flame(PLUS), 'U2', { x: 0, y: 0 }).circuit, catalog).map((x) => x.ref), ['U3']);
});

test('until it is, and with other labels, it is not built, said in one short line', () => {
  for (const [labels, code, message] of [
    [undefined, 'LABELS_NOT_SAID', 'Say which labels are on U2 first.'],
    ['other', 'LABELS_NOT_KNOWN', "We can't wire U2 safely yet. Its labels are not ones we know."],
  ] as const) {
    const c = flame(labels);
    assert.deepEqual(supplyIssues(c, catalog), [{ code, ref: 'U2', message }]);
    assert.ok(message.length <= 90);
    assert.deepEqual(stillToDo(c, catalog).map((t) => [t.words, t.text, !!t.wrong]), [['U2 labels', message, labels === 'other']]);
    for (const wires of ['jumper', 'flat'] as const) assert.throws(() => placeCircuit(c, catalog, undefined, { wires }), (e: unknown) => e instanceof PlacementError && e.code === 'INVALID_CIRCUIT' && e.message === message);
    // Nor does a layout made some other way pass the second check.
    assert.ok(verifyPlacement(c, catalog, placeCircuit(flame(PLUS), catalog)).some((i) => i.code === 'WRONG_PINS'));
  }
});

test('the steps, the check before power, the fault list and the drawn board all have the labels picked', () => {
  const said = (labels: string) => {
    const c = flame(labels);
    const p = placeCircuit(c, catalog);
    assert.deepEqual(verifyPlacement(c, catalog, p), []);
    const steps = buildSteps(c, catalog, p);
    return {
      marks: p.beside[1].pins.map((x) => x.socket.mark),
      wires: steps.filter((s) => /^Wire U2/.test(s.title)).flatMap((s) => [s.title, s.at[0]]),
      before: steps.find((s) => s.checklist)!.checklist!.find((l) => l.startsWith('On U2')),
      fault: steps.at(-1)!.finish!.checks.find((x) => x.text.startsWith('U2'))!.text,
    };
  };
  const wire = (l: string) => [`Wire U2 pin ${l}`, `U2 ${l}`];
  assert.deepEqual(said(PLUS), { marks: ['AO', 'G', '+', 'DO'], wires: ['AO', 'DO', 'G', '+'].flatMap(wire), before: 'On U2, pin + goes to rail + and pin G to rail -.', fault: 'U2: pin + on rail +, pin G on rail -.' });
  assert.deepEqual(said(VCC), { marks: ['AO', 'GND', 'VCC', 'DO'], wires: ['AO', 'DO', 'GND', 'VCC'].flatMap(wire), before: 'On U2, VCC goes to + and GND to -.', fault: 'U2: VCC wire on +, GND wire on -.' });
});

test('the checks and the words on the Check screen have them too', () => {
  const without = (labels: string, name: string) => ({ ...flame(labels), nets: flame(labels).nets.filter((n) => n.name !== name) });
  const found = (c: Circuit) => electricalChecks(c, catalog).map((f) => f.message).filter((m) => m.startsWith('U2'));
  assert.deepEqual(found(without(PLUS, 'GND')), ['U2 pin G has no wire. Join it to ground.']);
  assert.deepEqual(found(without(VCC, 'GND')), ['U2 pin GND has no wire. Join it to ground.']);
  const words = (labels: string) => pinsInWords(flame(labels), catalog, ['U2.G', 'U2.+', 'U1.GND']).map((p) => [p.name, p.to]);
  assert.deepEqual(words(PLUS), [['G', ['U1 GND']], ['+', ['U1 5V']], ['GND', ['U2 G']]]);
  assert.deepEqual(words(VCC), [['GND', ['U1 GND']], ['VCC', ['U1 5V']], ['GND', ['U2 GND']]]);
});

test('the answer goes along in a link, and links made before there was one still open', async () => {
  for (const labels of [PLUS, VCC, 'other']) {
    const back = await fromShareCode(await toShareCode(flame(labels)), catalog);
    assert.deepEqual(back, flame(labels));
  }
  // Without an answer there is none, and the link is packed as before.
  const none = await toShareCode(flame());
  assert.match(none, /^2/);
  assert.equal('labels' in (await fromShareCode(none, catalog)).parts[1], false);
  // Made by the site as it was before modules: packed ones, and one with what only JSON holds.
  const light = await fromShareCode('22u1zIPuYRhLKRaZVzqZonD1SEj9xOUB4dfGwmefNGwa07QfRhcQRgbmroldenw7y', catalog);
  assert.deepEqual(light, loadFixture('first-light'));
  const { doubts: _, ...blink } = loadFixture('arduino-blink');
  assert.deepEqual(await fromShareCode('23MJn3N4i2aH1WjH40MQcueLHpXklQ5yLvIi2zoQhhTx2GDzk1PMueGSA5ZmAG5A0lVEJray90z0GUoXuPBiOyu14zTZL1', catalog), blink);
  const more = await fromShareCode('1XU-xTsMwFPyV6mYr2CkM9QRqgAEEUocuKIPVuIlV17ZsB6gi_zty0kDL5Oe7e_fuBuytP4oIjp3yu15Fp4W5Oc_3FARRRS3B8aR8iAut2i6CIPTOaSUD-McAI7PBdr0GwafVMYDfJTLjz2_VH05TTeCEj9Oml3twbBgIDso04PAyqBCtzytC9_nyckmR7SZxdSHWsrnQtV5Kg3zAyLO_EUf5G80pk1FsWMFQjwEn-vWxuqZLEFSseLhSTT1mVcWKF9T5mBYn20fwYe415EJ8wDd4WVKCEzi7pQTeRvAVTdn7Hz--M58SgXXSjGFWRYmawPcmvJu8pQI4OtV2IPiyvslfRulii5R-AA', catalog);
  assert.deepEqual([more.open, more.runsOn], [['R9.2'], { is: 'high', words: '100 V' }]);
});

test('a drawing may name its pins by either set, and is asked about all the same', () => {
  const read = (part: string, labels: string[], from = catalog) => {
    const { circuit, notes } = checkReading(
      {
        schematic: true,
        title: 'Module',
        parts: [{ ref: 'U1', kind: 'ic', partNumber: 'Arduino Uno', x: 600, y: 400 }, { ref: 'U2', kind: 'ic', partNumber: part, x: 200, y: 400 }],
        nets: labels.map((label, i) => ({ name: `N${i}`, pins: [{ ref: 'U2', number: i + 1, label }, { ref: 'U1', label: ['5V', 'GND', 'A0', 'D2'][i] }] })),
        supplies: [],
      },
      from,
    );
    assert.deepEqual(notes.filter((n) => n.includes('U2')), [], labels.join());
    return { circuit, pins: ['5V', 'GND', 'A0', 'D2'].map((p) => circuit.nets.find((n) => n.pins.includes(`U1.${p}`))?.pins.find((x) => x.startsWith('U2.'))) };
  };
  const pins = ['U2.+', 'U2.G', 'U2.AO', 'U2.DO'];
  for (const labels of [['+', 'G', 'AO', 'DO'], ['VCC', 'GND', 'AO', 'DO'], ['VCC', 'G', 'A0', 'D0'], ['+', 'GND', 'AOUT', 'DOUT'], ['5V', '-', 'Ao', 'Do']]) {
    const { circuit, pins: found } = read('Flame sensor', labels);
    assert.deepEqual(found, pins, labels.join());
    assert.equal(askLabels(circuit, catalog).length, 1);
    assert.deepEqual(read('Sound sensor', labels).pins, pins);
    assert.deepEqual(read('MQ2', labels, early).pins, ['U2.VCC', 'U2.GND', 'U2.AO', 'U2.DO']);
  }
  // On a chip G can be an enable pin. On a module it is ground, and nothing else.
  assert.throws(() => read('Flame sensor', ['+', 'GND', 'AO', 'EN']), /EN/);
  // Written by hand.
  const c = flame('do ao vcc gnd');
  const hand = asInCatalog({ ...c, nets: c.nets.map((n) => ({ ...n, pins: n.pins.map((p) => ({ 'U2.G': 'U2.GND', 'U2.+': 'U2.VCC', 'U2.AO': 'U2.A0' })[p] ?? p) })) }, catalog);
  assert.deepEqual(hand, flame(VCC));
});

test('a circuit that names a pin A0 or D0, with the digit, means AO or DO', () => {
  const digits = (c: Circuit): Circuit => ({ ...c, nets: c.nets.map((n) => ({ ...n, pins: n.pins.map((p) => ({ 'U2.AO': 'U2.A0', 'U2.DO': 'U2.D0' })[p] ?? p) })) });
  for (const c of [flame(PLUS), flame(VCC), loadFixture('sound-arduino')]) {
    const named = digits(c);
    assert.ok(['U2.A0', 'U2.D0'].every((pin) => named.nets.some((n) => n.pins.includes(pin))));
    assert.deepEqual(asInCatalog(named, catalog), c);
  }
  // In the answer to which labels it has too.
  for (const [labels, id] of [['A0 G + D0', PLUS], ['vcc gnd d0 a0', VCC]]) assert.deepEqual(asInCatalog(digits(flame(labels)), catalog), flame(id));
});

test('the letter O and the digit 0 are one in every label of every module, at a pin and in the answer', () => {
  const other = (s: string) => s.replace(/[O0]/gi, (x) => (x === '0' ? 'O' : '0'));
  let tried = 0;
  for (const e of modules) {
    for (const set of e.module!.sets) {
      for (const [pin, label] of Object.entries(set.labels)) {
        if (other(label) === label) continue;
        tried++;
        assert.deepEqual(e.pins.filter((p) => labelAgrees(other(label), p)).map((p) => p.name), [pin], `${e.id} ${other(label)}`);
        const c: Circuit = { format: 'circuitplan/circuit@0', title: e.id, supplies: [], parts: [{ ref: 'U1', kind: 'ic', part: e.id, ...(asksLabels(e) ? { labels: other(Object.values(set.labels).join(' ')) } : {}) }], nets: [{ name: 'N', pins: [`U1.${other(label)}`] }] };
        const named = asInCatalog(c, early);
        assert.deepEqual([named.nets[0].pins, named.parts[0].labels], [[`U1.${pin}`], asksLabels(e) ? set.id : undefined], `${e.id} ${other(label)}`);
      }
    }
  }
  assert.ok(tried >= 15, String(tried));
});

// --- the DHT11, whose usual kit board has a pin without a label ---

const SIGNS = 'plus-out-minus';
const dht = (labels?: string): Circuit => giveLabels(loadFixture('dht11-arduino'), 'U2', labels);

// The modules that are asked about though only one set of theirs is entered.
const ONE_SET: Record<string, { fixture: string; labels: string }> = {
  'DS3231': { fixture: 'clock-arduino', labels: '32K SQW SCL SDA VCC GND' },
  'OLED-SSD1306': { fixture: 'oled-arduino', labels: 'VCC GND SCL SDA' },
  'TTP223': { fixture: 'touch-arduino', labels: 'GND I/O VCC' },
  'KY-023': { fixture: 'joystick-arduino', labels: 'GND +5V VRx VRy SW' },
  'KY-037': { fixture: 'sound-arduino', labels: 'AO G + DO' },
  'KY-040': { fixture: 'rotary-encoder-arduino', labels: 'CLK DT SW + GND' },
  'WATER-LEVEL': { fixture: 'water-level-arduino', labels: 'S + -' },
  'HC-05': { fixture: 'bluetooth-arduino', labels: 'STATE RXD TXD GND VCC EN' },
  'SPEED-SENSOR': { fixture: 'speed-arduino', labels: '5V GND OUT' },
  'FC-51': { fixture: 'ir-obstacle-arduino', labels: 'VCC GND OUT' },
  'HC-SR501': { fixture: 'pir-arduino', labels: 'VCC OUT GND' },
  'BUZZER-MODULE': { fixture: 'buzzer-arduino', labels: 'GND I/O VCC' },
  'RGB-LED': { fixture: 'rgb-led-arduino', labels: '- R G B' },
  'DS1302': { fixture: 'ds1302-arduino', labels: 'VCC GND CLK DAT RST' },
  // A pin with a symbol, or with nothing printed at it, is told as such.
  'SW-420': { fixture: 'vibration-arduino', labels: 'VCC DO and a ground symbol' },
  'IR-RECEIVER': { fixture: 'ir-receiver-arduino', labels: 'S - and one blank' },
  'KY-020': { fixture: 'tilt-arduino', labels: 'S - and one blank' },
  'KY-004': { fixture: 'button-module-arduino', labels: 'S - and one blank' },
  'KY-010': { fixture: 'photo-interrupter-arduino', labels: 'S - and one blank' },
  'KY-018': { fixture: 'photoresistor-module-arduino', labels: 'S - and one blank' },
  'KY-021': { fixture: 'mini-reed-arduino', labels: 'S - and one blank' },
  'KY-036': { fixture: 'metal-touch-arduino', labels: 'AO G + DO' },
  'DS18B20': { fixture: 'ds18b20-module-arduino', labels: 'S - and one blank' },
  'MQ-2': { fixture: 'gas-arduino', labels: 'VCC GND DO AO' },
};
// Where to look for them, said with the question.
const LOOK: Record<string, string> = {
  'HC-05': 'Look on the underside.', 'HC-SR501': 'Lift the white dome to see them.', TTP223: 'Look on the side with the chip.', DS3231: 'Look on both sides.', 'KY-010': 'Look on both sides.', 'MQ-2': 'Look on the underside.', 'SPEED-SENSOR': 'They may be under the pins.',
};

test('a module with one set is asked about where boards with other labels are known, as one with several is', () => {
  const asking = modules.filter((e) => e.module!.others);
  assert.deepEqual(asking.map((e) => e.id).sort(), [...Object.keys(ONE_SET), 'DHT11', 'DS1307', 'KY-026', 'LINE-SENSOR', 'SOIL-MOISTURE'].sort());
  // None was seen of these.
  for (const id of ['HC-SR04', 'LCD1602-I2C', 'TM1637', 'MPU-6050', 'HC-06', 'RC522', 'MAX7219-MATRIX', 'KY-024', 'KY-025', 'KY-028']) assert.deepEqual(setsOf(catalog.entry(id)), [], id);
  for (const [part, { fixture, labels }] of Object.entries(ONE_SET)) {
    const c = loadFixture(fixture);
    const { id } = catalog.entry(part)!.module!.sets[0];
    const name = catalog.entry(part)!.partNumber;
    assert.equal(c.parts[1].labels, id, part);
    assert.deepEqual(askLabels(c, catalog), [], part);
    assert.deepEqual(asInCatalog(giveLabels(c, 'U2', labels.toLowerCase()), catalog), c, part);
    assert.deepEqual(asInCatalog(giveLabels(c, 'U2', Object.values(catalog.entry(part)!.module!.sets[0].labels).join(' ')), catalog), c, part);
    for (const said of [undefined, 'other', 'a-new-set']) {
      const open = giveLabels(c, 'U2', said);
      const message = said === 'other' ? "We can't wire U2 safely yet. Its labels are not ones we know." : 'Say which labels are on U2 first.';
      assert.deepEqual(askLabels(open, catalog), [{ ref: 'U2', name, sets: [{ id, labels }], ...(said === 'other' ? { other: true } : {}), ...(LOOK[part] ? { look: LOOK[part] } : {}) }], part);
      assert.deepEqual(supplyIssues(open, catalog).map((i) => i.message), [message], part);
      assert.deepEqual(stillToDo(open, catalog).map((t) => t.text), [message], part);
      assert.throws(() => placeCircuit(open, catalog), (e: unknown) => e instanceof PlacementError && e.code === 'INVALID_CIRCUIT' && e.message === message, part);
      assert.ok(verifyPlacement(open, catalog, placeCircuit(c, catalog)).some((i) => i.code === 'WRONG_PINS'), part);
    }
  }
});

test('the DHT11 is asked about with whole lists of labels: a board that prints S and - has none of them', () => {
  const sets = [{ id: SIGNS, labels: '+ out -' }, { id: 'vcc-data-gnd', labels: 'VCC DATA GND' }];
  assert.deepEqual(askLabels(dht(), catalog), [{ ref: 'U2', name: 'DHT11', sets }]);
  assert.deepEqual(askLabels(dht('other'), catalog), [{ ref: 'U2', name: 'DHT11', sets, other: true }]);
  assert.deepEqual(askLabels(dht(SIGNS), catalog), []);
  for (const said of ['S -', '- S', 'S + -', 'S - and one blank', 'VCC DOUT GND', 'VCC OUT GND']) assert.equal(askLabels(asInCatalog(dht(said), catalog), catalog).length, 1, said);
  // Nor is it built with Other, or before it was asked.
  assert.deepEqual(supplyIssues(dht('other'), catalog).map((i) => i.message), ["We can't wire U2 safely yet. Its labels are not ones we know."]);
  assert.deepEqual(supplyIssues(dht(), catalog).map((i) => i.message), ['Say which labels are on U2 first.']);
  for (const labels of [undefined, 'other']) assert.throws(() => placeCircuit(dht(labels), catalog), PlacementError);
});

test('the DHT11 is told by the labels picked, and its data pin by any name a schematic has for it', () => {
  const wires = (labels: string) => buildSteps(dht(labels), catalog, placeCircuit(dht(labels), catalog)).filter((s) => /^Wire U2/.test(s.title)).map((s) => s.at[0]);
  const at = (l: string) => `U2 ${l}`;
  assert.deepEqual(wires(SIGNS), ['out', '-', '+'].map(at));
  assert.deepEqual(wires('vcc-data-gnd'), ['DATA', 'GND', 'VCC'].map(at));
  for (const said of ['+ out -', '- OUT +']) assert.equal(asInCatalog(dht(said), catalog).parts[1].labels, SIGNS, said);
  for (const said of ['VCC DATA GND', 'gnd data vcc', 'vcc-data-gnd']) assert.equal(asInCatalog(dht(said), catalog).parts[1].labels, 'vcc-data-gnd', said);
  for (const labels of [['+', 'out', '-'], ['VCC', 'DATA', 'GND'], ['VCC', 'DOUT', 'GND'], ['5V', 'S', 'GND'], ['VCC', 'DAT', 'GND']]) {
    const { circuit, notes } = checkReading(
      {
        schematic: true,
        title: 'Weather',
        parts: [{ ref: 'U1', kind: 'ic', partNumber: 'Arduino Uno', x: 600, y: 400 }, { ref: 'U2', kind: 'ic', partNumber: 'DHT11', x: 200, y: 400 }],
        nets: labels.map((label, i) => ({ name: `N${i}`, pins: [{ ref: 'U2', number: i + 1, label }, { ref: 'U1', label: ['5V', 'D2', 'GND'][i] }] })),
        supplies: [],
      },
      catalog,
    );
    assert.deepEqual(notes.filter((n) => n.includes('U2')), [], labels.join());
    assert.deepEqual(['5V', 'D2', 'GND'].map((p) => circuit.nets.find((n) => n.pins.includes(`U1.${p}`))?.pins.find((x) => x.startsWith('U2.'))), ['U2.+', 'U2.out', 'U2.-'], labels.join());
    assert.equal(askLabels(circuit, catalog).length, 1);
  }
});

test('the DHT11 and the soil sensor lie beside an Arduino together', () => {
  const [a, b] = [loadFixture('dht11-arduino'), loadWaiting('soil-moisture-arduino')];
  const soil = b.nets.map((n) => ({ ...n, pins: n.pins.filter((p) => p.startsWith('U2.')).map((p) => p.replace('U2', 'U3')) }));
  const both: Circuit = {
    ...a,
    parts: [...a.parts, { ...b.parts[1], ref: 'U3' }],
    nets: [{ ...a.nets[0], pins: [...a.nets[0].pins, ...soil[0].pins] }, a.nets[1], { name: 'SOIL', pins: [...soil[1].pins, 'U1.A0'] }, { ...a.nets[2], pins: [...a.nets[2].pins, ...soil[3].pins] }],
  };
  assert.deepEqual([...supplyIssues(both, early), ...electricalChecks(both, early), ...stillToDo(both, early)], []);
  for (const wires of ['jumper', 'flat'] as const) assert.deepEqual(verifyPlacement(both, early, placeCircuit(both, early, undefined, { wires })), [], wires);
});

// --- the checks ---

// The ESP32 fixture without its divider: Echo straight into a pin.
const straight = (): Circuit => {
  const c = loadFixture('hcsr04-esp32');
  return { ...c, parts: c.parts.slice(0, 2), nets: [c.nets[0], c.nets[1], { name: 'ECHO', pins: ['U2.Echo', 'U1.GPIO18'] }, { name: 'GND', pins: ['U2.GND', 'U1.GND'] }] };
};

test('Echo at 5 V straight into a 3.3 V board is a danger, with a divider to fix it', () => {
  const found = electricalChecks(straight(), catalog);
  assert.deepEqual(found, [{ severity: 'danger', code: 'BOARD_PIN_VOLTAGE', message: 'U2 Echo gives 5 V, too much for U1 pin GPIO18. Add a divider.', refs: ['U2', 'U1'] }]);
  assert.ok(found[0].message.length <= 90);
  const pico = sonars(1, 'RPI-PICO');
  assert.deepEqual(electricalChecks(pico, catalog).map((f) => f.message), ['U2 Echo gives 5 V, too much for U1 pin GP3. Add a divider.']);
});

// The circuit with its module on another pin of U1.
const fedBy = (name: string, pin: string): Circuit => {
  const c = load(name);
  return { ...c, nets: c.nets.map((n, i) => (i ? n : { ...n, pins: [`U1.${pin}`, ...n.pins.slice(1)] })) };
};
test('a module on 5 V sends a 3.3 V board too much: said once, and what to do only where its guides agree', () => {
  const said = (c: Circuit) => electricalChecks(c, early).map((f) => `${f.severity} ${f.code}: ${f.message}`);
  // Not all of their guides say they run from 3.3 V.
  const wrong = ['danger BOARD_PIN_VOLTAGE: U2 on 5 V can send U1 too much. Keep its outputs at 3.3 V or less.'];
  const sound: Circuit = { ...loadFixture('flame-esp32'), parts: [loadFixture('flame-esp32').parts[0], { ref: 'U2', kind: 'ic', part: 'KY-037', labels: 'ao-g-plus-do' }] };
  assert.deepEqual(said(sound), []);
  assert.deepEqual(said({ ...sound, nets: sound.nets.map((n, i) => (i ? n : { ...n, pins: ['U1.5V', 'U2.+'] })) }), wrong);
  // All of these do.
  const lower = ['danger BOARD_PIN_VOLTAGE: U2 is on 5 V, and U1 takes 3.3 V. Put U2 on 3.3 V.'];
  for (const name of ['flame-esp32', 'soil-moisture-esp32', 'oled-esp32', 'touch-esp32']) assert.deepEqual([said(load(name)), said(fedBy(name, '5V'))], [[], lower], name);
  for (const name of ['clock-pico', 'gyro-pico', 'ir-receiver-esp32', 'tilt-esp32', 'vibration-esp32']) assert.deepEqual([said(load(name)), said(fedBy(name, name.endsWith('pico') ? 'VBUS' : '5V'))], [[], lower], name);
  for (const name of ['four-digits-esp32', 'line-esp32']) assert.deepEqual([said(load(name)), said(fedBy(name, '5V'))], [[], wrong], name);
  // Only some LCDs work at 3.3 V.
  assert.deepEqual([said(load('lcd-esp32')), said(fedBy('lcd-esp32', '5V'))], [['warning MODULE_SUPPLY_LOW: U2 gets 3.3 V. Some of these screens stay blank at 3.3 V.'], wrong]);
  assert.deepEqual(said(fedBy('dht11-esp32', '5V')), wrong);
  assert.deepEqual(said(fedBy('joystick-esp32', '5V')), wrong);
  assert.deepEqual(said(fedBy('rotary-encoder-esp32', '5V')), wrong);
  assert.deepEqual(said(fedBy('water-level-pico', 'VBUS')), wrong);
  // Right as they are.
  for (const name of ['dht11-esp32', 'joystick-esp32', 'rotary-encoder-esp32', 'water-level-pico', 'pir-esp32']) assert.deepEqual(said(loadFixture(name)), [], name);
  // On 5 V, but only its switch is wired: that joins its pin to ground and nothing else.
  const c = fedBy('joystick-esp32', '5V');
  assert.deepEqual(said({ ...c, nets: c.nets.filter((n) => n.name !== 'X' && n.name !== 'Y') }), []);
});

test('a module that takes no more than 3.3 V is told to go there once, not twice', () => {
  assert.deepEqual(electricalChecks(fedBy('clock-pico', 'VBUS'), catalog).map((f) => f.message), ['U2 is on 5 V, and U1 takes 3.3 V. Put U2 on 3.3 V.']);
  // On a 5 V board it may have 5 V.
  for (const name of ['clock-arduino', 'gyro-arduino']) assert.deepEqual(electricalChecks(fedBy(name, '5V'), catalog), [], name);
  // Were 3.3 V all that suits every guide, that would be said.
  const lower = createCatalog(files.map((e) => (e.id === 'DS3231' ? { ...e, limits: { supplyVolts: { min: 3.3, max: 3.3 }, absoluteMaxSupplyVolts: 5.5 } } : e)), { minReviews: 2 });
  assert.deepEqual(electricalChecks(fedBy('clock-arduino', '5V'), lower).map((f) => [f.severity, f.message]), [['warning', 'U2 gets 5 V, more than some guides allow. 3.3 V suits them all.']]);
});

test('which of the two is said of each module, or that its output needs a divider, or nothing', () => {
  const kinds = Object.fromEntries(
    modules.filter((e) => e.pins.some((p) => p.type === 'supply')).map((e) => {
      const name = (type: string) => e.pins.find((p) => p.type === type)!.name;
      // Every output of it on a pin of an ESP32, and what it takes in on another.
      const signals = e.pins.filter((p) => !p.optional && p.type !== 'supply' && p.type !== 'ground');
      const c: Circuit = {
        format: 'circuitplan/circuit@0',
        title: e.id,
        supplies: [],
        parts: [{ ref: 'U1', kind: 'ic', part: 'ESP32-DEVKITC' }, { ref: 'U2', kind: 'ic', part: e.id, ...(asksLabels(e) ? { labels: e.module!.sets[0].id } : {}) }],
        nets: [{ name: '5V', pins: ['U1.5V', `U2.${name('supply')}`] }, ...signals.map((p, i) => ({ name: `S${i}`, pins: [`U2.${p.name}`, `U1.GPIO${[18, 19, 21, 22, 23][i]}`] })), { name: 'GND', pins: ['U1.GND', `U2.${name('ground')}`] }],
      };
      const found = electricalChecks(c, early).filter((f) => f.code === 'BOARD_PIN_VOLTAGE').map((f) => f.message);
      // Both outputs of an MQ-2 need a divider.
      assert.ok(found.length <= (e.id === 'MQ-2' ? 2 : 1) && found.every((m) => m.length <= 90), e.id);
      return [e.id, found[0]?.replace(/^(?!No guide).*?(?=Put|Keep|Add)/, '')];
    }),
  );
  const [lower, keep, divide] = ['Put U2 on 3.3 V.', 'Keep its outputs at 3.3 V or less.', 'Add a divider.'];
  // No guide says how high its output goes.
  const unsaid = 'No guide says how high U2 OUT goes. Keep it at 3.3 V or less for U1.';
  assert.deepEqual(kinds, {
    'HC-SR04': divide, 'MQ-2': divide,
    DHT11: keep, 'KY-023': keep, 'KY-037': keep, 'KY-040': keep, 'WATER-LEVEL': keep,
    'KY-026': lower, 'SOIL-MOISTURE': lower,
    'LCD1602-I2C': keep, TM1637: keep, 'LINE-SENSOR': keep, DS3231: lower, 'MPU-6050': lower,
    'OLED-SSD1306': lower, TTP223: lower, 'SW-420': lower, 'IR-RECEIVER': lower, 'KY-020': lower, RC522: lower,
    'KY-004': lower, 'KY-010': lower, 'KY-018': lower, 'KY-021': lower, 'KY-024': lower, 'KY-025': lower, 'KY-028': lower, DS18B20: lower,
    // Not all of its guides say that it runs from 3.3 V, and the other never does.
    'KY-036': keep, DS1307: keep,
    // No guide says how high it goes, so it is taken to go by the supply.
    'FC-51': lower,
    // This one is at 3.3 V by its guides.
    'HC-SR501': undefined,
    // They send nothing back.
    'BUZZER-MODULE': undefined, 'MAX7219-MATRIX': undefined,
    DS1302: 'No guide says how high U2 DAT goes. Keep it at 3.3 V or less for U1.',
    // These work at 3.3 V whatever their supply.
    'HC-05': undefined, 'HC-06': undefined,
    'SPEED-SENSOR': unsaid,
  });
});

// Modules with a data and a clock wire on a board: each pin of U1 with what is on it, or on two such
// modules.
const onBoard = (board: string, volts: string, nets: Record<string, string[]>, parts = ['OLED-SSD1306', 'DS3231']): Circuit => {
  const used = parts.map((part, i) => ({ ref: `U${i + 2}`, kind: 'ic' as const, part, ...(asksLabels(early.entry(part)) ? { labels: early.entry(part)!.module!.sets[0].id } : {}) })).filter((p) => Object.values(nets).flat().some((x) => x.startsWith(p.ref)));
  return {
    format: 'circuitplan/circuit@0',
    title: board,
    supplies: [],
    parts: [{ ref: 'U1', kind: 'ic', part: board }, ...used],
    nets: [{ name: volts, pins: [`U1.${volts}`, ...used.map((p) => `${p.ref}.VCC`)] }, ...Object.entries(nets).map(([pin, pins], i) => ({ name: `N${i}`, pins: [...pins, ...(pin.startsWith('-') ? [] : [`U1.${pin}`])] })), { name: 'GND', pins: ['U1.GND', ...used.map((p) => `${p.ref}.GND`)] }],
  };
};
const wired = (board: string, data: string, clock: string): string[] => {
  const c = onBoard(board, '3V3', { [data]: ['U2.SDA'], [clock]: ['U2.SCL'] });
  const found = electricalChecks(c, early);
  for (const f of found) assert.ok(f.message.length <= 90 && f.severity === 'warning' && /^SDA_SCL/.test(f.code), f.message);
  return found.map((f) => f.message);
};

test('SDA and SCL go to A4 and A5 of an Uno, or to the sockets with their names', () => {
  assert.deepEqual([wired('ARDUINO-UNO', 'A4', 'A5'), wired('ARDUINO-UNO', 'SDA', 'SCL'), wired('ARDUINO-UNO', 'A4', 'SCL')], [[], [], []]);
  assert.deepEqual(wired('ARDUINO-UNO', 'D7', 'A5'), ['U2 SDA is on U1 pin D7. Move it to SDA (A4).']);
  assert.deepEqual(wired('ARDUINO-UNO', 'A4', 'D8'), ['U2 SCL is on U1 pin D8. Move it to SCL (A5).']);
  assert.deepEqual(wired('ARDUINO-UNO', 'D10', 'D11'), ['U2 SDA and SCL are on U1 pins D10 and D11. Move them to SDA (A4) and SCL (A5).']);
  for (const [d, k] of [['A5', 'A4'], ['SCL', 'SDA']]) assert.deepEqual(wired('ARDUINO-UNO', d, k), ['U2 SDA and SCL are swapped. Put SDA on A4 and SCL on A5.']);
});

test("a board's SDA and SCL are named only where its own entry in the catalog says which they are", () => {
  const boards = files.filter((e) => e.family === 'controller');
  assert.deepEqual(boards.filter((e) => twoWires(e)).map((e) => e.id), ['ARDUINO-UNO']);
  const uno = catalog.entry('ARDUINO-UNO')!;
  assert.deepEqual(twoWires(uno), { data: ['A4', 'SDA'], clock: ['A5', 'SCL'] });
  assert.match(uno.source.pinoutReference!, /A4\/SDA, A5\/SCL/);
  // On the others nothing is said of any two pins the board can send on.
  for (const e of boards.filter((x) => x.id !== 'ARDUINO-UNO')) {
    const pins = e.pins.filter((p) => p.type === 'input-output' && !p.reserved).map((p) => p.name);
    pins.forEach((d, i) => {
      const k = pins[(i + 1) % pins.length];
      for (const [a, b] of [[d, k], [k, d]]) assert.deepEqual(wired(e.id, a, b), [], `${e.id} ${a} ${b}`);
    });
  }
});

test('SDA or SCL on a pin the catalog lists as an input only is wrong on any board', () => {
  for (const board of ['ESP32-DEVKITC', 'ESP32-DEVKIT-V1']) {
    assert.deepEqual(wired(board, 'GPIO34', 'GPIO22'), ['U2 SDA is on U1 pin GPIO34, an input only. Move it to another pin.']);
    assert.deepEqual(wired(board, 'GPIO21', 'GPIO39'), ['U2 SCL is on U1 pin GPIO39, an input only. Move it to another pin.']);
    assert.deepEqual(wired(board, 'GPIO34', 'GPIO36'), ['U2 SDA and SCL are on U1 pins GPIO34 and GPIO36, inputs only. Move them to other pins.']);
  }
  assert.deepEqual(wired('ARDUINO-NANO', 'A6', 'A5'), ['U2 SDA is on U1 pin A6, an input only. Move it to another pin.']);
});

test('modules that share the two wires are right, or wrong once for all of them', () => {
  assert.deepEqual(electricalChecks(loadFixture('oled-clock-arduino'), early), []);
  for (const [board, d, k] of [['ARDUINO-UNO', 'A4', 'A5'], ['ESP32-DEVKITC', 'GPIO21', 'GPIO22'], ['RPI-PICO', 'GP4', 'GP5']]) {
    const c = onBoard(board, '3V3', { [d]: ['U2.SDA', 'U3.SDA'], [k]: ['U2.SCL', 'U3.SCL'] });
    assert.deepEqual([...supplyIssues(c, early), ...electricalChecks(c, early), ...stillToDo(c, early)], [], board);
    assert.deepEqual(verifyPlacement(c, early, placeCircuit(c, early)), [], board);
  }
  const wrong = electricalChecks(onBoard('ARDUINO-UNO', '3V3', { D7: ['U2.SDA', 'U3.SDA'], D8: ['U2.SCL', 'U3.SCL'] }), early);
  assert.deepEqual(wrong.map((f) => [f.message, f.refs]), [['U2 SDA and SCL are on U1 pins D7 and D8. Move them to SDA (A4) and SCL (A5).', ['U2', 'U1', 'U3']]]);
  // One of them the other way round.
  assert.deepEqual(electricalChecks(onBoard('ARDUINO-UNO', '3V3', { A4: ['U2.SDA', 'U3.SCL'], A5: ['U2.SCL', 'U3.SDA'] }), early).map((f) => f.message), ['U3 SDA and SCL are swapped. Put SDA on A4 and SCL on A5.']);
  // Told without a board that says which wire is which too.
  const crossed = ['U2 SDA and U3 SCL are on one wire. Join SDA to SDA, SCL to SCL.'];
  assert.deepEqual(electricalChecks(onBoard('ESP32-DEVKITC', '3V3', { GPIO25: ['U2.SDA', 'U3.SCL'], GPIO26: ['U2.SCL', 'U3.SDA'] }), early).map((f) => f.message), crossed);
  assert.deepEqual(electricalChecks(onBoard('ESP32-DEVKITC', '3V3', { GPIO21: ['U2.SDA', 'U2.SCL'] }), early).map((f) => f.message), ['U2 SDA and SCL are on one wire. Give each a wire of its own.']);
});

test('a data or clock pin with no wire is told where to go', () => {
  const said = (c: Circuit) => electricalChecks(c, early).map((f) => f.message);
  assert.deepEqual(said(onBoard('ARDUINO-UNO', '3V3', { A4: ['U2.SDA'] })), ['U2 pin SCL has no wire. Join it to SCL (A5) on U1.']);
  assert.deepEqual(said(onBoard('RPI-PICO', '3V3', { GP5: ['U2.SCL'] })), ["U2 pin SDA has no wire. Join it to your board's SDA pin."]);
  const digits = loadFixture('four-digits-arduino');
  const open = { ...digits, nets: digits.nets.filter((n) => n.name !== 'DIO') };
  assert.deepEqual(said(open), ['U2 pin DIO has no wire. Join it to a pin of your board.']);
  assert.deepEqual(stillToDo(open, early).map((t) => t.text), ['U2 has a leg without a wire.']);
});

test('the pins a clock and a gyroscope can do without stay open and nothing is said of them', () => {
  for (const [name, pin, to] of [['clock-arduino', 'U2.SQW', 'U1.D2'], ['gyro-arduino', 'U2.INT', 'U1.D2']]) {
    const c = loadFixture(name);
    for (const x of [c, { ...c, nets: [...c.nets, { name: 'MORE', pins: [pin, to] }] }]) assert.deepEqual([...supplyIssues(x, early), ...electricalChecks(x, early), ...stillToDo(x, early)], [], name);
  }
  // Wired, it is not among those to leave open.
  const c = loadFixture('clock-arduino');
  const more = { ...c, nets: [...c.nets, { name: 'TICK', pins: ['U2.SQW', 'U1.D2'] }] };
  assert.ok(buildSteps(more, early, placeCircuit(more, early)).find((s) => s.item?.id === 'U2')!.notes.includes('Leave 32K without a wire.'));
  // The four it needs are still asked for.
  assert.deepEqual(stillToDo({ ...c, nets: c.nets.filter((n) => n.name !== 'SDA') }, early).map((t) => t.text), ['U2 has a leg without a wire.']);
});

test('AD0 is the same pin with the letter O, and XDA is never taken for SDA', () => {
  const read = (labels: string[]) => {
    const to = ['3V3', 'GND', 'A5', 'A4', 'D2'];
    const { circuit, notes } = checkReading(
      {
        schematic: true,
        title: 'Gyro',
        parts: [{ ref: 'U1', kind: 'ic', partNumber: 'Arduino Uno', x: 600, y: 400 }, { ref: 'U2', kind: 'ic', partNumber: 'GY-521', x: 200, y: 400 }],
        nets: labels.map((label, i) => ({ name: `N${i}`, pins: [{ ref: 'U2', number: i + 1, label }, { ref: 'U1', label: to[i] }] })),
        supplies: [],
      },
      early,
    );
    assert.deepEqual(notes.filter((n) => /U2 pin|Couldn't/.test(n)), [], labels.join());
    return circuit.nets.flatMap((n) => n.pins.filter((p) => p.startsWith('U2.'))).sort();
  };
  for (const ad0 of ['AD0', 'ADO']) assert.deepEqual(read(['VCC', 'GND', 'SCL', 'SDA', ad0]), ['U2.AD0', 'U2.GND', 'U2.SCL', 'U2.SDA', 'U2.VCC'], ad0);
  assert.deepEqual(read(['VCC', 'GND', 'XCL', 'XDA']), ['U2.GND', 'U2.VCC', 'U2.XCL', 'U2.XDA']);
  const c = loadFixture('gyro-arduino');
  const named = (pin: string) => ({ ...c, nets: c.nets.map((n) => (n.name === 'GND' ? { ...n, pins: [...n.pins, pin] } : n)) });
  assert.deepEqual(asInCatalog(named('U2.ADO'), early), named('U2.AD0'));
});

test('an HC-SR501 on 3.3 V gets too little, and on more than all its guides allow too much', () => {
  assert.deepEqual(electricalChecks(fedBy('pir-esp32', '3V3'), catalog).map((f) => f.message), ['U2 gets 3.3 V. Its guides agree on 5 V or more.']);
  const c = loadFixture('pir-arduino');
  const on = (volts: number): Circuit => ({ ...c, supplies: [{ net: 'V', volts }], nets: [{ name: 'V', pins: ['U2.VCC'] }, c.nets[1], c.nets[2]] });
  assert.deepEqual(electricalChecks(on(12), catalog), []);
  assert.deepEqual(electricalChecks(on(15), catalog).map((f) => f.message), ['U2 gets 15 V. Give it 5 to 12 V.']);
});

test('more than any guide allows is found on every module, and less where they agree on the least', () => {
  const on = (name: string, volts: number): string[] => {
    const c = load(name);
    const [supply, ground] = [c.nets[0], c.nets.at(-1)!].map((n) => n.pins.find((p) => p.startsWith('U2.'))!);
    const others = c.nets.slice(1, -1);
    return electricalChecks({ ...c, supplies: [{ net: 'V', volts }, { net: 'G', volts: 0 }], nets: [{ name: 'V', pins: [supply] }, ...others, { name: 'G', pins: [ground, 'U1.GND'] }] }, catalogFor(name)).map((f) => f.message);
  };
  for (const name of ['joystick-arduino', 'water-level-arduino', 'rotary-encoder-arduino', 'sound-arduino', 'dht11-arduino']) {
    assert.deepEqual(on(name, 9), ['U2 gets 9 V. Give it 5 V or less.'], name);
    for (const volts of [3.3, 5]) assert.deepEqual(on(name, volts), [], name);
  }
  for (const name of ['flame-arduino', 'soil-moisture-arduino']) assert.deepEqual([on(name, 9), on(name, 3.3), on(name, 5)], [['U2 gets 9 V. Give it 3.3 to 5 V.'], [], []], name);
  // These run from both, and no guide allows 9 V.
  for (const name of ['clock-arduino', 'gyro-arduino']) assert.deepEqual([on(name, 9), on(name, 5), on(name, 3.3)], [['U2 gets 9 V, more than any guide allows. Give it 3.3 to 5 V.'], [], []], name);
  assert.deepEqual([on('hcsr04-arduino', 4.5), on('hcsr04-arduino', 5), on('hcsr04-arduino', 9)], [['U2 gets 4.5 V. Its guides agree on 5 V.'], [], ['U2 gets 9 V, more than any guide allows. Give it 5 V.']]);
  for (const name of ['lcd-arduino', 'four-digits-arduino', 'line-arduino', 'line-three-arduino']) assert.deepEqual([on(name, 9), on(name, 5)], [['U2 gets 9 V. Give it 5 V or less.'], []], name);
  assert.deepEqual([on('gas-arduino', 9), on('gas-arduino', 3.3), on('gas-arduino', 5)], [['U2 gets 9 V. Give it 5 V.'], ['U2 gets 3.3 V. Its guides agree on 5 V.'], []]);
});

test('AO of an MQ-2 can reach 5 V: a divider into a 3.3 V board; a flame sensor goes to 3.3 V instead', () => {
  const c = loadFixture('gas-esp32');
  assert.deepEqual(electricalChecks(c, early), []);
  const into: Circuit = { ...c, parts: c.parts.slice(0, 2), nets: [c.nets[0], { name: 'GAS', pins: ['U2.AO', 'U1.GPIO34'] }, { name: 'GND', pins: ['U2.GND', 'U1.GND'] }] };
  assert.deepEqual(electricalChecks(into, early).map((f) => [f.severity, f.message]), [['danger', 'U2 AO gives 5 V, too much for U1 pin GPIO34. Add a divider.']]);
  assert.deepEqual(electricalChecks(fedBy('gas-esp32', '3V3'), early).map((f) => f.message), ['U2 gets 3.3 V. Its guides agree on 5 V.']);
  // So can its DO.
  const digital: Circuit = { ...into, nets: into.nets.map((n) => (n.name === 'GAS' ? { ...n, pins: ['U2.DO', 'U1.GPIO18'] } : n)) };
  assert.deepEqual(electricalChecks(digital, early).map((f) => f.message), ['U2 DO gives 5 V, too much for U1 pin GPIO18. Add a divider.']);
  assert.deepEqual(electricalChecks(loadFixture('flame-esp32'), catalog), []);
  assert.deepEqual(electricalChecks(fedBy('flame-esp32', '5V'), catalog).map((f) => f.message), ['U2 is on 5 V, and U1 takes 3.3 V. Put U2 on 3.3 V.']);
});

test('one of several outputs is enough: the switch of a joystick may stay free', () => {
  const c = loadFixture('joystick-arduino');
  const without = (...names: string[]): Circuit => ({ ...c, nets: c.nets.filter((n) => !names.includes(n.name)) });
  assert.deepEqual(stillToDo(without('PRESS', 'Y'), catalog), []);
  assert.deepEqual(electricalChecks(without('PRESS', 'Y'), catalog), []);
  assert.deepEqual(stillToDo(without('PRESS', 'X', 'Y'), catalog).map((t) => t.text), ['U2 has a leg without a wire.']);
});

test('through a divider, or into a 5 V board, nothing is said of Echo', () => {
  assert.deepEqual(electricalChecks(loadFixture('hcsr04-esp32'), catalog), []);
  assert.deepEqual(electricalChecks(loadFixture('hcsr04-arduino'), catalog), []);
  assert.deepEqual(electricalChecks(sonars(1, 'ARDUINO-NANO'), catalog), []);
});

test('what is wrong with a module is said by its labels', () => {
  const c = loadFixture('hcsr04-arduino');
  const without = (...names: string[]): Circuit => ({ ...c, nets: c.nets.filter((n) => !names.includes(n.name)) });
  const said = (x: Circuit) => electricalChecks(x, catalog).map((f) => f.message);
  assert.deepEqual(said(without('GND')).filter((m) => m.startsWith('U2')), ['U2 pin GND has no wire. Join it to ground.']);
  assert.deepEqual(said(without('TRIG')), ['U2 pin Trig has no wire. Join it to a pin of your board.']);
  const swapped: Circuit = { ...c, nets: [{ name: '5V', pins: ['U1.5V', 'U2.GND'] }, c.nets[1], c.nets[2], { name: 'GND', pins: ['U2.VCC', 'U1.GND'] }] };
  assert.deepEqual(said(swapped), ['U2 pin VCC is on 0 V and pin GND on +5 V. Swap them.']);
  for (const x of [without('GND'), without('TRIG'), without('5V'), swapped, straight()]) for (const m of said(x)) assert.ok(m.length <= 90 && !/U2 pin \d/.test(m), m);
  // Drawn with no wire to its power yet: asked for, and still to do.
  assert.deepEqual(askPower(without('5V'), catalog)?.pins, [{ pin: 'U2.VCC', to: 'plus' }]);
  assert.ok(stillToDo(without('ECHO'), catalog).some((t) => t.ref === 'U2'));
});

// --- how it comes in ---

test('a schematic that numbers the pins its own way is matched by the names', () => {
  const at = (number: number, label: string, other: { ref: string; label: string }, name = label) => ({ name, pins: [{ ref: 'U2', number, label }, other] });
  const { circuit, notes } = checkReading(
    {
      schematic: true,
      title: 'Sonar',
      parts: [{ ref: 'U1', kind: 'ic', partNumber: 'Arduino Uno', x: 600, y: 400 }, { ref: 'U2', kind: 'ic', partNumber: 'HC-SR04', x: 200, y: 400 }],
      nets: [at(4, 'VCC', { ref: 'U1', label: '5V' }), at(3, 'TRIG', { ref: 'U1', label: 'D9' }), at(2, 'ECHO', { ref: 'U1', label: 'D10' }), at(1, 'Gnd', { ref: 'U1', label: 'GND' })],
      supplies: [],
    },
    catalog,
  );
  const joined = (pin: string) => circuit.nets.find((n) => n.pins.includes(pin))?.pins.filter((p) => p !== pin);
  assert.deepEqual(['VCC', 'Trig', 'Echo', 'GND'].map((l) => joined(`U2.${l}`)), [['U1.5V'], ['U1.D9'], ['U1.D10'], ['U1.GND']]);
  assert.deepEqual(notes.filter((n) => n.includes('U2')), []);
});

test('a module drawn with other names at its power pins is matched all the same, and signs are its labels', () => {
  const read = (part: string, labels: string[]) => {
    const { circuit, notes } = checkReading(
      {
        schematic: true,
        title: 'Module',
        parts: [{ ref: 'U1', kind: 'ic', partNumber: 'Arduino Uno', x: 600, y: 400 }, { ref: 'U2', kind: 'ic', partNumber: part, x: 200, y: 400 }],
        nets: labels.map((label, i) => ({ name: `N${i}`, pins: [{ ref: 'U2', number: i + 1, label }, { ref: 'U1', label: ['5V', 'GND', 'D2', 'D3', 'D4'][i] }] })),
        supplies: [],
      },
      catalog,
    );
    assert.deepEqual(notes.filter((n) => n.includes('U2')), []);
    return ['5V', 'GND', 'D2', 'D3', 'D4'].slice(0, labels.length).map((p) => circuit.nets.find((n) => n.pins.includes(`U1.${p}`))?.pins.find((x) => x.startsWith('U2.')));
  };
  const encoder = ['U2.+', 'U2.GND', 'U2.CLK', 'U2.DT', 'U2.SW'];
  assert.deepEqual(read('KY-040', ['+', 'GND', 'CLK', 'DT', 'SW']), encoder);
  assert.deepEqual(read('Rotary encoder', ['VCC', '-', 'CLK', 'DT', 'SW']), encoder);
  assert.deepEqual(read('KY-023', ['5V', 'GND', 'VRX', 'VRY', 'SW']), ['U2.+5V', 'U2.GND', 'U2.VRx', 'U2.VRy', 'U2.SW']);
  // Boards print these with other capitals: one label, shown in one spelling.
  assert.deepEqual(read('KY-023', ['+5V', 'GND', 'VRx', 'VRy', 'SW']), ['U2.+5V', 'U2.GND', 'U2.VRx', 'U2.VRy', 'U2.SW']);
  for (const [vcc, gnd] of [['VCC', 'GND'], ['Vcc', 'Gnd']]) assert.deepEqual(read('HC-SR04', [vcc, gnd, 'Trig', 'Echo']), ['U2.VCC', 'U2.GND', 'U2.Trig', 'U2.Echo']);
  assert.deepEqual(read('Water level sensor', ['+', '-', 'S']), ['U2.+', 'U2.-', 'U2.S']);
  assert.deepEqual(read('HC-SR501', ['VCC', 'GND', 'OUT']), ['U2.VCC', 'U2.GND', 'U2.OUT']);
});

test('a pin it does not have is refused by its labels', () => {
  const c = loadFixture('hcsr04-arduino');
  const issues = validateCircuit({ ...c, nets: c.nets.map((n) => (n.name === 'TRIG' ? { ...n, pins: ['U2.2', 'U1.D9'] } : n)) }, catalog);
  assert.deepEqual(issues.map((i) => i.message), ['U2 has no pin "2". Its pins are VCC, Trig, Echo, GND.']);
});

for (const name of fixtures) {
  test(`${name}: its link gives the same circuit`, async () => {
    const c = load(name);
    const back = await fromShareCode(await toShareCode(c), catalogFor(name));
    assert.deepEqual([back.parts, back.nets, back.supplies], [c.parts, c.nets, c.supplies]);
  });
}

test('one small part has one size on every module', () => {
  const every = files.filter((e) => e.module);
  const things = every.flatMap((e) => [e.package.board!, ...e.module!.sets.flatMap((s) => s.board ?? [])].flatMap((b) => b.holds ?? []));
  const sizes = (of: typeof things) => [...new Set(of.map((t) => [Math.max(t.across, t.deep ?? 0), Math.min(t.across, t.deep ?? t.across)].join(' x ')))].sort();
  // Resistors, small capacitors and lamps come in two sizes. The diodes of a motor driver and the big capacitor of
  // a gyroscope are larger.
  assert.deepEqual(sizes(things.filter((t) => t.shape === 'smd')), ['1.6 x 0.8', '2 x 1.25', '3.4 x 1.8', '4.4 x 2.4']);
  assert.deepEqual(sizes(things.filter((t) => t.shape === 'trimmer' && !t.aside && !t.screw)), ['6.6 x 6.6']);
  assert.deepEqual(sizes(things.filter((t) => t.screw)), ['9.5 x 4.8']);
  assert.deepEqual(sizes(things.filter((t) => t.text === 'LM393')), ['4.9 x 3.9']);
  // A name of a board is printed in one size, a word on it in another, and what is at the pads of a strip in a
  // smaller one, for those are close together.
  const print = every.flatMap((e) => e.package.board!.print ?? []);
  assert.deepEqual([...new Set(print.flatMap((p) => (p.draw === 'text' ? [p.size] : [])))].sort(), [0.76, 1.1, 1.6]);
});
