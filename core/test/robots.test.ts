// The robotics parts of the catalog: motors, a servo, their drivers, a stepper with its board, and the
// circuits with them. Every label, colour and limit here is as two readings of real boards and their guides
// gave it.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { askJumpers, giveJumper } from '../src/ask-jumpers.ts';
import { askLabels, asInCatalog, besidesAsked, giveLabels, labelsAsked, setsOf } from '../src/ask-labels.ts';
import { jumperPlaces } from '../src/boards.ts';
import { boxOf } from '../src/beside.ts';
import { asksLabels, createCatalog, labelOn } from '../src/catalog.ts';
import type { CatalogEntry } from '../src/catalog.ts';
import { electricalChecks } from '../src/checks.ts';
import type { Circuit, Part } from '../src/circuit.ts';
import { directJoins } from '../src/direct.ts';
import { stillToDo } from '../src/draw.ts';
import { isLoose } from '../src/module-board.ts';
import type { BesidePack } from '../src/packages.ts';
import { LONGEST_CHECK } from '../src/faults.ts';
import { joinPins } from '../src/join.ts';
import { placeCircuit, PlacementError } from '../src/place.ts';
import type { Placement } from '../src/place.ts';
import { checkReading } from '../src/reading.ts';
import { fromShareCode, toShareCode } from '../src/share.ts';
import { buildSteps } from '../src/steps.ts';
import { supplyIssues, validateCircuit } from '../src/validate.ts';
import { verifyPlacement } from '../src/verify.ts';
import { loadCatalogEntries, loadFixture } from './helpers.ts';

const files = loadCatalogEntries() as CatalogEntry[];
const catalog = createCatalog(files, { minReviews: 2 });
const robots = files.filter((e) => e.module && e.pins.some((p) => p.end));
const circuits = new URL('../../fixtures/circuits/', import.meta.url);
const used = readdirSync(circuits).map((f) => f.replace('.json', '')).filter((n) => loadFixture(n).parts.some((p) => robots.some((e) => e.id === p.part)));
const fourAA: Circuit = JSON.parse(readFileSync(new URL('../../fixtures/mistakes/motors-l298n-four-aa.json', import.meta.url), 'utf8'));

const issues = (c: Circuit) => [...validateCircuit(c, catalog), ...supplyIssues(c, catalog)].map((i) => i.message);
const found = (c: Circuit) => electricalChecks(c, catalog).map((x) => x.message);
const stepsOf = (c: Circuit) => buildSteps(c, catalog, placeCircuit(c, catalog));
const notes = (c: Circuit, title: string) => stepsOf(c).find((s) => s.title === title)!.notes;
const drop = (c: Circuit, ...pins: string[]): Circuit => ({ ...c, nets: c.nets.map((n) => ({ ...n, pins: n.pins.filter((p) => !pins.includes(p)) })).filter((n) => n.pins.length) });
const add = (c: Circuit, net: string, ...pins: string[]): Circuit => ({ ...c, nets: c.nets.some((n) => n.name === net) ? c.nets.map((n) => (n.name === net ? { ...n, pins: [...n.pins, ...pins] } : n)) : [...c.nets, { name: net, pins }] });
const more = (c: Circuit, ...parts: Part[]): Circuit => ({ ...c, parts: [...c.parts, ...parts] });
const volts = (c: Circuit, value: string): Circuit => ({ ...c, parts: c.parts.map((p) => (p.kind === 'battery' ? { ...p, value } : p)) });
const servo = (ref: string): Part => ({ ref, kind: 'ic', part: 'SG90', labels: 'brown-red-orange' });

// --- the entries ---

// Their pins by what is printed there, or the colour of the wire, and who showed them.
const PARTS: Record<string, { pins: string; by: string[][]; asks?: string[]; read?: string }> = {
  SG90: { pins: 'brown ground, red supply, orange input', by: [['Robocraze', 'QuartzComponents', 'ProtoSupplies', 'ShillehTek']], asks: ['brown red orange'] },
  'TT-MOTOR': { pins: 'wire terminal, wire terminal', by: [['Envistia Mall', 'Robocraze', 'QuartzComponents', 'Joy-IT']] },
  L298N: {
    pins: 'OUT1 output, OUT2 output, +12V supply, GND ground, +5V supply, ENA terminal, IN1 input, IN2 input, IN3 input, IN4 input, ENB terminal, OUT3 output, OUT4 output',
    by: [['Envistia Mall', 'QuartzComponents']],
    asks: ['+12V GND +5V'],
  },
  L9110S: {
    pins: 'B-1A input, B-1B input, GND ground, VCC supply, A-1A input, A-1B input, MOTOR A output, MOTOR A output, MOTOR B output, MOTOR B output',
    by: [['SunFounder', 'Robocraze'], ['QuartzComponents', 'Robojax']],
    asks: ['B-1A B-1B GND VCC A-1A A-1B', 'B-1A B-2A GND VCC A-1A A-1B'],
  },
  'ULN2003-BOARD': { pins: 'IN1 input, IN2 input, IN3 input, IN4 input, - ground, + supply', by: [['ShillehTek', 'QuartzComponents', 'Last Minute Engineers', 'Robocraze']], asks: ['IN1 IN2 IN3 IN4 - +'] },
  '28BYJ-48': { pins: 'blue terminal, pink terminal, yellow terminal, orange terminal, red terminal', by: [['ProtoSupplies', 'Last Minute Engineers', 'ShillehTek']] },
  PCA9685: {
    pins: `GND ground, OE input, SCL input, SDA input-output, VCC supply, V+ terminal, V+ supply, GND ground, ${Array.from({ length: 16 }, (_, i) => `${i} output`).join(', ')}`,
    by: [['Adafruit', 'ProtoSupplies']],
    asks: ['GND OE SCL SDA VCC V+'],
  },
  // Not of a robot, but with screw terminals, or wires of its own.
  'RELAY-MODULE': { pins: 'NO terminal, COM terminal, NC terminal, IN input, GND ground, VCC supply', by: [['QuartzComponents', 'ProtoSupplies']], asks: ['IN GND VCC NO COM NC'], read: '2026-12-25' },
  'WS2812-STRIP': { pins: '+5V supply, DIN input, GND ground', by: [['Last Minute Engineers', 'QuartzComponents', 'Adafruit', 'ProtoSupplies', 'ShillehTek']], asks: ['+5V DIN GND'], read: '2026-12-25' },
};
test('the robotics parts: what is at each pin, who showed it, and what the student is asked', () => {
  assert.deepEqual(robots.map((e) => e.id).sort(), Object.keys(PARTS).sort());
  for (const [id, is] of Object.entries(PARTS)) {
    const e = catalog.entry(id)!;
    assert.equal(e.pins.filter((p) => p.end !== 'socket').map((p) => `${labelOn(e, p.name, e.module!.sets[0].id)} ${p.type}`).join(', '), is.pins, id);
    assert.deepEqual(e.module!.sets.map((s) => s.seen.map((x) => x.by)), is.by, id);
    assert.deepEqual(setsOf(e).map((s) => s.labels), is.asks ?? [], id);
    assert.deepEqual(e.reviews.map((r) => r.date), [is.read ?? '2026-12-24', '2026-12-25'], id);
  }
});

test('their limits are what every guide allows, and nothing where they allow nothing in common', () => {
  const limits = (id: string) => catalog.entry(id)!.limits;
  assert.deepEqual([limits('SG90'), limits('TT-MOTOR'), limits('L298N'), limits('L9110S'), limits('ULN2003-BOARD'), limits('28BYJ-48'), limits('PCA9685')], [
    { mostGuides: { min: 4.8, max: 6 }, absoluteMaxSupplyVolts: 7.2 },
    { supplyVolts: { min: 3, max: 6 }, stallMilliamps: 1500 },
    // The Pi Hut gives 1 A all the time, the others 2 A.
    { outputMilliamps: 1000 },
    { supplyVolts: { min: 2.5, max: 12 }, outputMilliamps: 800 },
    // Marked 5 to 12 V, but its motor takes 5 V.
    { supplyVolts: { min: 5, max: 5 } },
    { supplyVolts: { min: 5, max: 5 } },
    undefined,
  ]);
  const takes = (id: string) => Object.fromEntries(catalog.entry(id)!.pins.flatMap((p) => (p.takes ? [[p.name, p.takes]] : [])));
  assert.deepEqual(takes('PCA9685'), { VCC: { min: 3.3, max: 5 }, 'V+': { min: 5, max: 6 } });
  assert.deepEqual(catalog.entry('L298N')!.module!.jumpers![0].places.map((x) => [x.id, x.pins]), [
    ['on', { '+12V': { takes: { min: 7, max: 12 } }, '+5V': { type: 'output', volts: 5 } }],
    ['off', { '+12V': { takes: { min: 7, max: 30 } }, '+5V': { type: 'supply', takes: { min: 5, max: 5 } } }],
  ]);
});

test('every line of theirs is one short sentence', () => {
  for (const e of [...robots, ...['HC-05', 'HC-06', 'SPEED-SENSOR'].map((id) => files.find((x) => x.id === id)!)]) {
    for (const l of [e.module!.does, e.note!, e.module!.look ?? '', ...(e.module!.tell ?? [])]) {
      assert.ok(l.length <= 80, `${l.length}: ${l}`);
      assert.doesNotMatch(l, /—|–|!/, l);
    }
  }
});

// --- the circuits ---

test('every circuit with one is laid out and passes the second check, with jumper wires and flat ones', () => {
  assert.deepEqual(used, ['led-strip-arduino', 'motors-l298n-arduino', 'motors-l9110s-arduino', 'relay-arduino', 'robot-car-arduino', 'servo-arduino', 'servos-pca9685-arduino', 'stepper-arduino']);
  for (const c of [...used.map(loadFixture), fourAA]) {
    assert.deepEqual([issues(c), stillToDo(c, catalog)], [[], []], c.title);
    for (const wires of ['jumper', 'flat'] as const) assert.deepEqual(verifyPlacement(c, catalog, placeCircuit(c, catalog, undefined, { wires })), [], `${c.title}, ${wires}`);
  }
});

const STALL = 'If M1 or M2 is blocked, it can draw 1.5 A. A channel of U2 gives 0.8 A.';
const STALL_298 = 'If M1 or M2 is blocked, it can draw 1.5 A. A channel of U2 gives 1 A.';
const one5V = (ref: string) => `Some guides want a supply of its own for ${ref}, not the 5 V pin of U1.`;
test('what is found in them: what a driver can not give a blocked motor, a servo on the 5 V of a board, and what an L298N needs', () => {
  const said = Object.fromEntries(used.map((n) => [n, found(loadFixture(n))]).filter(([, x]) => x.length));
  assert.deepEqual(said, { 'motors-l298n-arduino': [STALL_298], 'motors-l9110s-arduino': [STALL], 'robot-car-arduino': [STALL, one5V('M3')], 'servo-arduino': [one5V('M1')] });
  assert.deepEqual(found(fourAA), [STALL_298, 'U2 gets 6 V at +12V. Its guides agree on 7 V or more.']);
});

test('every line about them is short and plain, and says nothing of where a pin is', () => {
  for (const c of [...used.map(loadFixture), fourAA]) {
    const steps = stepsOf(c);
    const own = c.parts.filter((p) => robots.some((e) => e.id === p.part) || p.kind === 'battery').map((p) => p.ref);
    const about = steps.filter((s) => own.some((r) => new RegExp(`\\b${r}\\b`).test(s.title)));
    assert.ok(about.length > own.length);
    const lines = [...about.flatMap((s) => [s.title, ...s.notes]), ...steps.flatMap((s) => s.checklist ?? []).filter((l) => !/U1/.test(l)), ...steps.at(-1)!.finish!.checks.map((x) => x.text)];
    for (const l of lines) {
      assert.ok(l.length <= LONGEST_CHECK, `${l.length}: ${l}`);
      assert.doesNotMatch(l, /—|–|!|undefined|from the (left|right)|\b(1st|2nd|3rd)\b/, l);
    }
  }
});

test('an L298N, step by step: where its labels are, the jumpers that stay, and two wires in one terminal', () => {
  const c = loadFixture('motors-l298n-arduino');
  assert.deepEqual(notes(c, 'Place U2 (L298N)'), [
    'Lay it flat above the breadboard.',
    'Its power labels are on the underside.',
    'The 5 V jumper is not the one on ENA or ENB.',
    'Its metal fins can get hot.',
    'Your pins may be in another order: go by the labels.',
    'Keep the 5 V jumper in place.',
    'Keep the jumpers on ENA and ENB in place.',
  ]);
  assert.deepEqual(notes(c, 'Place M1 (DC motor)').slice(1), ['Solder a wire to each of its two metal tabs if it has none.']);
  assert.equal(notes(c, 'Wire M1, one wire')[0], 'Push one wire of M1 into the terminal marked OUT1 on U2 and tighten it.');
  assert.deepEqual(notes(c, 'Wire U2 terminal GND'), ['Push one end into the terminal marked GND on U2, its screw still loose.', 'The other end goes into the top blue rail (ground).', 'The black wire of BT1 goes in there too, in a later step.']);
  assert.deepEqual(notes(c, 'Wire BT1 black'), ['Push the black wire of BT1 into the terminal marked GND on U2 and tighten it.', 'The jumper wire is in there too: pull each one gently.']);
  const wires = stepsOf(c).filter((s) => s.group === 'Wires').map((s) => s.title);
  assert.deepEqual(wires.slice(-7), ['Wire M1, one wire', 'Wire M1, the other wire', 'Wire M2, one wire', 'Wire M2, the other wire', 'Wire U2 terminal GND', 'Wire BT1 black', 'Wire BT1 red']);
  assert.deepEqual(stepsOf(c).find((s) => s.title === 'Power on')!.at, ['U1 to your computer over USB', 'Batteries into BT1']);
  // The motors' current goes by no rail: only one wire from the driver's ground does.
  const p = placeCircuit(c, catalog);
  assert.deepEqual(p.jumpers.filter((j) => j.from.kind === 'socket' && ['U2', 'BT1'].includes(j.from.ref) && j.net === 'GND').length, 1);
});

test('two in one terminal is right only where it holds two: a jumper wire and the wire of a battery', () => {
  const c = loadFixture('motors-l298n-arduino');
  const codes = (change: (p: Placement) => void) => {
    const p = structuredClone(placeCircuit(c, catalog));
    change(p);
    return new Set(verifyPlacement(c, catalog, p).map((i) => i.code));
  };
  assert.ok(codes((p) => delete p.direct!.find((d) => d.shared)!.shared).has('HOLE_TAKEN'));
  const socket = (p: Placement, name: string) => p.beside.find((b) => b.ref === 'U2')!.pins.find((x) => x.name === name)!.socket;
  assert.ok(codes((p) => (p.direct!.find((d) => d.shared)!.joins[0].to = socket(p, '+12V'))).has('HOLE_TAKEN'));
  // Nor does a wire go where a jumper stays.
  assert.ok(codes((p) => (p.jumpers.find((j) => j.from.kind === 'socket' && j.from.pin === 'IN1')!.from = socket(p, 'ENA'))).has('WRONG_END'));
});

test('the battery holder lies next to what it feeds, off the breadboard, the Uno and everything else', () => {
  for (const c of [...['motors-l298n-arduino', 'motors-l9110s-arduino', 'robot-car-arduino', 'servos-pca9685-arduino'].map(loadFixture), fourAA]) {
    const p = placeCircuit(c, catalog);
    const boxes = Object.fromEntries(p.beside.map((b) => [b.ref, boxOf(b.package, b.lies)]));
    const at = (ref: string) => p.beside.find((b) => b.ref === ref)!.lies.side;
    assert.equal(at('BT1'), at('U2'), c.title);
    // Nothing but the motors of its driver between the two.
    const between = p.beside.filter((b) => b.lies.side === at('U2') && boxes[b.ref].minX > boxes.BT1.maxX && boxes[b.ref].maxX < boxes.U2.minX).map((b) => c.parts.find((x) => x.ref === b.ref)!.part);
    assert.ok(between.every((part) => part === 'TT-MOTOR'), c.title);
    assert.ok(boxes.BT1.maxX < boxes.U2.minX, c.title);
  }
});

test('an L9110S has one label for two terminals, and either is right', () => {
  const c = loadFixture('motors-l9110s-arduino');
  assert.deepEqual(notes(c, 'Wire M1, one wire'), ['Push one wire of M1 into either terminal marked MOTOR A on U2 and tighten it.', 'Its two wires can go either way round.']);
  assert.deepEqual(notes(c, 'Wire M1, the other wire'), ['The other wire of M1 goes into the other terminal marked MOTOR A on U2.', 'Push it in and tighten the screw.']);
  // By the labels of the student's own board.
  const other = giveLabels(c, 'U2', 'b-1a-b-2a');
  assert.ok(stepsOf(other).some((s) => s.title === 'Wire U2 pin B-2A') && !stepsOf(other).some((s) => [s.title, ...s.at, ...s.notes].join(' ').includes('B-1B')));
  for (const said of ['b-1a b-2a vcc gnd a-1a a-1b', 'B-IA B-2A GND VCC A-IA A-IB']) assert.equal(asInCatalog(giveLabels(c, 'U2', said), catalog).parts[1].labels, 'b-1a-b-2a', said);
});

test('with a battery for the motors, the 5 V of the Arduino has a red rail of its own, told by its volts', () => {
  const c = loadFixture('robot-car-arduino');
  const p = placeCircuit(c, catalog);
  assert.deepEqual([p.rails['top+'], p.rails['bottom+']], ['VM', '5V']);
  const before = stepsOf(c).find((s) => s.checklist)!.checklist!;
  for (const l of ['On BT1, red goes to +6 V and black to -.', 'On M3, red goes to +5 V and brown to -.', 'On U2, VCC goes to +6 V and GND to -.', 'On U3, VCC goes to +5 V and GND to -.']) assert.ok(before.includes(l), l);
  const kit = stepsOf(c)[0].kit!.map((k) => `${k.count} ${k.label}`);
  for (const l of ['1 Battery holder, 4 x AA (6 V)', '2 DC motor', '1 Micro servo', '1 L9110S', '1 HC-SR04']) assert.ok(kit.includes(l), l);
});

test('a servo on a servo driver goes on with its plug, and on nothing with half of it', () => {
  const c = loadFixture('servos-pca9685-arduino');
  assert.deepEqual(directJoins(c, catalog).map((d) => d.joins.map((j) => `${j.from} ${j.to}${j.row ? ` ${j.row}` : ''}`)), [['BT1.+ U2.V+'], ['M1.PWM U2.0', 'M1.VCC U2.0 1', 'M1.GND U2.0 2'], ['M2.PWM U2.1', 'M2.VCC U2.1 1', 'M2.GND U2.1 2']]);
  assert.deepEqual(notes(c, 'Plug M1 into U2'), ['Push the plug of M1 onto the three pins of number 0 on U2.', 'Its brown wire goes in the row marked GND, its orange one in PWM.']);
  assert.deepEqual(notes(c, 'Place U2 (PCA9685)').slice(2), ['Leave the pin marked V+ empty.', 'Leave OE without a wire.']);
  assert.ok(stepsOf(c).find((s) => s.checklist)!.checklist!.includes('On U2, VCC goes to +, GND to - and terminal GND to -.'));
  // The other way round, or without its plus.
  const codes = (change: (p: Placement) => void) => {
    const p = structuredClone(placeCircuit(c, catalog));
    change(p);
    return new Set(verifyPlacement(c, catalog, p).map((i) => i.code));
  };
  const plug = (p: Placement) => p.direct!.find((d) => d.plug)!.joins;
  assert.ok(codes((p) => ([plug(p)[0].to, plug(p)[2].to] = [plug(p)[2].to, plug(p)[0].to])).has('WRONG_END'));
  assert.ok(codes((p) => plug(p).pop()).has('WRONG_END'));
  assert.deepEqual(issues(add(drop(c, 'M1.VCC'), '5V', 'M1.VCC')), ['The plug of M1 goes onto U2 as a whole: wire its power to U2 V+ and GND.']);
  const led = add(add(more(drop(c, 'M1.PWM', 'M1.VCC', 'M1.GND'), { ref: 'R1', kind: 'resistor', value: '330' }), 'S0', 'R1.1'), 'GND', 'R1.2');
  assert.deepEqual(issues({ ...led, parts: led.parts.filter((p) => p.ref !== 'M1') }), ['Only the plug of a servo goes onto number 0 of U2.']);
});

test('a pin that is never wired stops the build with a wire on it, in one line', () => {
  const ena = add(loadFixture('motors-l298n-arduino'), 'EN', 'U1.D5', 'U2.ENA');
  const says = 'The jumper on ENA of U2 stays there: take the wire off ENA.';
  assert.deepEqual([issues(ena), stillToDo(ena, catalog).map((t) => t.text)], [[says], [says]]);
  assert.throws(() => placeCircuit(ena, catalog), (e: unknown) => e instanceof PlacementError && e.message === says);
  const pca = loadFixture('servos-pca9685-arduino');
  assert.ok(issues(add(pca, 'VS', 'U2.V+ pin')).includes('Pin V+ of U2 stays empty: move its wire to the terminal marked V+.'));
});

test('drawing one wire of a plug brings the others along', () => {
  const c = loadFixture('stepper-arduino');
  const pins = (x: Circuit) => x.nets.map((n) => [...n.pins].sort().join(' ')).sort();
  const loose = drop(c, 'U2.A', 'U2.B', 'U2.C', 'U2.D', 'U2.E', 'M1.blue', 'M1.pink', 'M1.yellow', 'M1.orange', 'M1.red');
  // From either end, by any of them. The contact of its plus is on the wire of the board's own +.
  for (const [a, b] of [['M1.pink', 'U2.B'], ['U2.A', 'M1.red']]) {
    const whole = joinPins(loose, catalog, a, b);
    assert.deepEqual([issues(whole), found(whole), stillToDo(whole, catalog)], [[], [], []], a);
    assert.deepEqual(verifyPlacement(whole, catalog, placeCircuit(whole, catalog)), [], a);
    assert.deepEqual(directJoins(whole, catalog).map((d) => d.joins.length), [5]);
  }
  const pca = loadFixture('servos-pca9685-arduino');
  assert.deepEqual(pins(joinPins(drop(pca, 'M1.PWM', 'U2.0', 'M1.VCC', 'M1.GND'), catalog, 'U2.0', 'M1.PWM')), pins(pca));
  // Any other two are one wire, as ever.
  assert.equal(joinPins(loose, catalog, 'U1.D2', 'U1.D3').nets.length, loose.nets.length + 1);
});

// --- what is found ---

test("the L298N's 5 V terminal on an Arduino's 5 V: asked about, and never both", () => {
  const c = add(loadFixture('motors-l298n-arduino'), '5V', 'U1.5V', 'U2.+5V');
  assert.deepEqual(askJumpers(c, catalog).map((a) => [a.ask, a.places.map((x) => x.says)]), [['Is the 5 V jumper on U2 in place?', ['In place', 'Taken off']]]);
  assert.deepEqual(issues(c), ['Say where the 5 V jumper on U2 is first.']);
  const on = giveJumper(c, 'U2', '5v', 'on');
  assert.deepEqual(electricalChecks(on, catalog).map((x) => [x.severity, x.message]), [['danger', 'U2 +5V and U1 5V both feed one wire. Take the 5 V jumper off.'], ['warning', STALL_298]]);
  const off = giveJumper(c, 'U2', '5v', 'off');
  assert.deepEqual([issues(off), found(off)], [[], [STALL_298]]);
  assert.ok(notes(off, 'Place U2 (L298N)').includes('Take the 5 V jumper off.'));
  // The cap is gone from its board then.
  const caps = (x: Circuit) => placeCircuit(x, catalog).beside.find((b) => b.ref === 'U2')!.package.board!.holds!.filter((t) => t.shape === 'jumper').length;
  assert.deepEqual([caps(off), caps(loadFixture('motors-l298n-arduino'))], [0, 1]);
  // Without a supply for its motors too, nothing is asked: that is what is missing.
  assert.equal(jumperPlaces(drop(loadFixture('motors-l298n-arduino'), 'U2.+12V'), catalog).get('U2')!['5v'], 'on');
});

test('what motors and servos get, by the numbers of their guides', () => {
  const [l298, l9110, one] = ['motors-l298n-arduino', 'motors-l9110s-arduino', 'servo-arduino'].map(loadFixture);
  assert.deepEqual(found(volts(l298, '9V')), [STALL_298, 'M1 and M2 get about 7 V through U2 and take 3 to 6 V: use a lower supply.']);
  // Too much for the driver is said of that alone.
  assert.deepEqual(found(volts(l298, '24V')), [STALL_298, 'U2 gets 24 V at +12V. Give it 7 to 12 V.']);
  assert.deepEqual(found(volts(l9110, '9V')), [STALL, 'M1 and M2 get up to 9 V through U2 and take 3 to 6 V: use a lower supply.']);
  // Two motors on one channel.
  const four = add(add(more(l298, { ref: 'M3', kind: 'ic', part: 'TT-MOTOR' }), 'A1', 'M3.1'), 'A2', 'M3.2');
  assert.deepEqual(found(four), ['If M1 and M3 are blocked, they can draw 3 A together. A channel of U2 gives 1 A.', 'If M2 is blocked, it can draw 1.5 A. A channel of U2 gives 1 A.']);
  assert.deepEqual(found(drop(l298, 'U1.GND')), [STALL_298, 'U1 and U2 share no ground. Join U1 GND to U2 GND.']);
  // Guides disagree on one servo at the board's 5 V, and that is all that is said. None names its 3.3 V.
  assert.deepEqual(found(one), [one5V('M1')]);
  assert.deepEqual(found(add(drop(one, 'U1.5V'), '5V', 'U1.3V3')), ['M1 needs a supply of its own, not the 3.3 V pin of U1.']);
  const two = add(add(add(more(one, servo('M2')), '5V', 'M2.VCC'), 'GND', 'M2.GND'), 'P2', 'U1.D10', 'M2.PWM');
  assert.deepEqual(found(two), ['M1 and M2 need a supply of their own, not the 5 V pin of U1.']);
  const onBattery = (v: string) => add(add(more(drop(one, 'U1.5V', 'M1.VCC'), { ref: 'BT1', kind: 'battery', value: v }), 'V', 'BT1.+', 'M1.VCC'), 'GND', 'BT1.-');
  const most = (v: string) => [`M1 gets ${v} V, more than most guides allow: use a lower supply.`];
  assert.deepEqual([found(onBattery('6.6V')), found(onBattery('7.2V')), found(onBattery('3V'))], [most('6.6'), most('7.2'), ['M1 gets 3 V, less than most guides allow: use a higher supply.']]);
  assert.deepEqual([found(onBattery('6V')), found(onBattery('9V'))], [[], ['M1 gets 9 V, more than any guide allows: use a lower supply.']]);
  const pin: Circuit = { ...one, parts: [one.parts[0], { ref: 'M1', kind: 'ic', part: 'TT-MOTOR' }], nets: [{ name: 'A', pins: ['U1.D9', 'M1.1'] }, { name: 'GND', pins: ['U1.GND', 'M1.2'] }] };
  assert.deepEqual(electricalChecks(pin, catalog).map((x) => [x.severity, x.message]), [['danger', "M1 is on U1 pin D9, which can't drive a motor: put a motor driver between."]]);
  const pca = loadFixture('servos-pca9685-arduino');
  assert.deepEqual(found(volts(pca, '9V')), ['U2 gets 9 V at V+. Give it 5 to 6 V.']);
});

test('a stepper on the wrong supply: from the board, or at more than its 5 V', () => {
  const c = loadFixture('stepper-arduino');
  assert.deepEqual(found(add({ ...c, supplies: [] }, 'VM', 'U1.5V')), ['U2 needs a supply of its own, not the 5 V pin of U1.']);
  assert.deepEqual(electricalChecks({ ...c, supplies: [{ net: 'VM', volts: 12 }, { net: 'GND', volts: 0 }] }, catalog).map((x) => [x.severity, x.message]), [['danger', 'M1 takes 5 V and gets 12 V through U2: use a lower supply.']]);
});

test('5 V into RXD of a Bluetooth module, and a speed sensor on a 3.3 V board', () => {
  for (const name of ['bluetooth-arduino', 'bluetooth-hc06-arduino']) {
    const c = loadFixture(name);
    const straight: Circuit = { ...c, parts: c.parts.slice(0, 2), nets: [c.nets[0], c.nets[1], { name: 'TX', pins: ['U1.D11', 'U2.RXD'] }, { name: 'GND', pins: ['U1.GND', 'U2.GND'] }] };
    assert.deepEqual(electricalChecks(straight, catalog).map((x) => [x.severity, x.message]), [['danger', 'U1 pin D11 gives 5 V and U2 RXD takes 3.3 V: put a divider between them.']], name);
    assert.deepEqual(found(c), [], name);
  }
  // So does a servo driver on a 5 V supply with a 3.3 V board.
  const pca = loadFixture('servos-pca9685-arduino');
  const esp = { 'U1.5V': 'U1.5V', 'U1.A4': 'U1.GPIO21', 'U1.A5': 'U1.GPIO22', 'U1.GND': 'U1.GND' } as Record<string, string>;
  const onEsp: Circuit = { ...pca, parts: [{ ...pca.parts[0], part: 'ESP32-DEVKITC' }, ...pca.parts.slice(1)], nets: pca.nets.map((n) => ({ ...n, pins: n.pins.map((p) => esp[p] ?? p) })) };
  assert.deepEqual(found(onEsp), ['U2 VCC is on 5 V, and U1 takes 3.3 V: put it on 3.3 V.']);
  assert.deepEqual(found({ ...onEsp, nets: onEsp.nets.map((n) => ({ ...n, pins: n.pins.map((p) => (p === 'U1.5V' ? 'U1.3V3' : p)) })) }), []);
  // A board that works at 3.3 V needs none.
  assert.deepEqual(found(loadFixture('bluetooth-esp32')), []);
  const c = loadFixture('speed-esp32');
  assert.deepEqual(found({ ...c, parts: c.parts.slice(0, 2), nets: [c.nets[0], { name: 'OUT', pins: ['U2.OUT', 'U1.GPIO18'] }, { name: 'GND', pins: ['U1.GND', 'U2.GND'] }] }), ['No guide says how high U2 OUT goes: keep it at 3.3 V or less for U1.']);
});

test('no finding about them is longer than 90 characters, whatever is left out or on whatever supply', () => {
  for (const c of [...used, 'bluetooth-arduino', 'speed-esp32'].map(loadFixture)) {
    const changed = [...c.nets.flatMap((n) => n.pins).map((p) => drop(c, p)), ...['1.5V', '9V', '24V'].map((v) => volts(c, v)), ...c.parts.map((p) => giveLabels(c, p.ref)), ...c.parts.map((p) => giveLabels(c, p.ref, 'other'))];
    for (const x of changed) for (const m of [...supplyIssues(x, catalog).map((i) => i.message), ...found(x)]) {
      assert.ok(m.length <= 90, `${m.length}: ${m}`);
      assert.doesNotMatch(m, /undefined|NaN|—|–|!|\s\s/, m);
    }
  }
});

// --- the questions, a schematic and a link ---

test('each is asked about by what tells its boards apart, with where to look', () => {
  const c = loadFixture('motors-l298n-arduino');
  const [ask] = askLabels(giveLabels(c, 'U2'), catalog);
  assert.deepEqual([labelsAsked(ask), besidesAsked(ask), ask.sets.map((s) => s.labels)], ['Which labels are on your board?', 'Look on the underside. Any order is fine.', ['+12V GND +5V']]);
  // Boards marked VCC, GND and 5V are other designs.
  assert.deepEqual(issues(giveLabels(c, 'U2', 'other')), ["We can't wire U2 safely yet. Its labels are not ones we know."]);
  for (const said of ['+12V GND +5V', 'GND +5V +12V', 'OUT1 OUT2 OUT3 OUT4 +12V GND +5V ENA IN1 IN2 IN3 IN4 ENB']) assert.equal(asInCatalog(giveLabels(c, 'U2', said), catalog).parts[1].labels, 'plus12v-gnd-plus5v', said);
  assert.equal(asksLabels(catalog.entry('TT-MOTOR')), false);
});

test('a board that prints 1N1 for IN1 is the same board', () => {
  const c = loadFixture('stepper-arduino');
  const digits: Circuit = { ...giveLabels(c, 'U2', '1N1 1N2 1N3 1N4 - +'), nets: c.nets.map((n) => ({ ...n, pins: n.pins.map((p) => p.replace(/^U2\.IN/, 'U2.1N')) })) };
  assert.deepEqual(asInCatalog(digits, catalog), c);
});

test('a schematic names their pins its own way', () => {
  const read = (part: string, labels: string[], board: string[]) => {
    const { circuit } = checkReading({ schematic: true, title: 'x', parts: [{ ref: 'U1', kind: 'ic', partNumber: 'Arduino Uno', x: 600, y: 400 }, { ref: 'U2', kind: 'ic', partNumber: part, x: 200, y: 400 }], nets: labels.map((label, i) => ({ name: `N${i}`, pins: [{ ref: 'U2', label }, { ref: 'U1', label: board[i] }] })), supplies: [] }, catalog);
    return board.map((p) => circuit.nets.find((n) => n.pins.includes(`U1.${p}`))?.pins.find((x) => x.startsWith('U2.')));
  };
  assert.deepEqual(read('SG90', ['VCC', 'GND', 'SIGNAL'], ['5V', 'GND', 'D9']), ['U2.VCC', 'U2.GND', 'U2.PWM']);
  assert.deepEqual(read('L298N', ['IN1', '5V', 'GND', '12V'], ['D7', '5V', 'GND', 'VIN']), ['U2.IN1', 'U2.+5V', 'U2.GND', 'U2.+12V']);
  assert.deepEqual(read('HC-05', ['TX', 'RX', 'VCC', 'GND'], ['D10', 'D11', '5V', 'GND']), ['U2.TXD', 'U2.RXD', 'U2.VCC', 'U2.GND']);
  assert.deepEqual(read('PCA9685', ['SDA', 'SCL', 'VCC', 'GND'], ['A4', 'A5', '5V', 'GND']), ['U2.SDA', 'U2.SCL', 'U2.VCC', 'U2.GND']);
});

test('each of them goes along in a link, with every answer', async () => {
  const jumper = giveJumper(add(loadFixture('motors-l298n-arduino'), '5V', 'U1.5V', 'U2.+5V'), 'U2', '5v', 'off');
  for (const c of [...used.map(loadFixture), jumper]) {
    const back = await fromShareCode(await toShareCode(c), catalog);
    assert.deepEqual([back.parts, back.nets], [c.parts, c.nets], c.title);
  }
});

test('the wires of a part run straight: they come out in line with their ends, on a strip of LEDs from its pads', () => {
  for (const e of catalog.entries().filter((x) => x.pins.some((p) => isLoose(p.end)))) {
    const { board, spots } = e.package as BesidePack;
    const xs = Object.values(spots!.pins).map((s) => s.x);
    const middle = (Math.min(...xs) + Math.max(...xs)) / 2;
    assert.ok(Math.abs(middle - (board!.wires?.x ?? board!.across / 2)) < 1e-9, e.id);
    xs.slice(1).forEach((x, i) => assert.ok(Math.abs(x - xs[i] - 2.54) < 1e-9, e.id));
    const pads = (board!.print ?? []).filter((p) => p.draw === 'pads' && p.y === board!.wires?.y);
    if (!board!.bare) assert.equal(pads.length, 1, e.id);
    for (const p of pads) if (p.draw === 'pads') assert.deepEqual([p.count, p.x, Math.round((p.across - p.deep) * 100)], [xs.length, middle, Math.round((xs.length - 1) * 254)], e.id);
  }
  // Nothing is written on a servo.
  assert.ok((catalog.entry('SG90')!.package as BesidePack).board!.holds!.every((t) => !t.text));
});
