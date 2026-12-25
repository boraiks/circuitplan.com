// What robotics parts need: screw terminals, wires known by their colour, a plug and its socket, a jumper
// that changes what a terminal is, and a supply of their own for the motors. The parts are made up
// (robot-parts.ts): test dummies, not evidence of any real board.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { askJumpers, giveJumper } from '../src/ask-jumpers.ts';
import { askLabels, asInCatalog, COLOURS_ASKED, giveLabels, labelsAsked } from '../src/ask-labels.ts';
import { jumperPlaces, withBoardPower } from '../src/boards.ts';
import { boxOf } from '../src/beside.ts';
import { CatalogError, checkEntry, createCatalog, labelOn } from '../src/catalog.ts';
import type { CatalogEntry } from '../src/catalog.ts';
import { electricalChecks } from '../src/checks.ts';
import type { Circuit } from '../src/circuit.ts';
import { pinsInWords } from '../src/describe.ts';
import { directJoins } from '../src/direct.ts';
import { stillToDo } from '../src/draw.ts';
import { changePart, duplicatePart } from '../src/edit.ts';
import { placeCircuit, PlacementError } from '../src/place.ts';
import type { Placement } from '../src/place.ts';
import { fromShareCode, toShareCode } from '../src/share.ts';
import { buildSteps } from '../src/steps.ts';
import { supplyIssues, validateCircuit } from '../src/validate.ts';
import { verifyPlacement } from '../src/verify.ts';
import { loadCatalogEntries, loadFixture } from './helpers.ts';
import { DRIVER, DUMMIES, MOTOR, oneMotor, onTransistor, robot, SERVO, stepper, STEPPER, STEPPER_BOARD, withFive } from './robot-parts.ts';

const catalog = createCatalog([...loadCatalogEntries(), ...DUMMIES], { minReviews: 2 });
const issues = (c: Circuit) => [...validateCircuit(c, catalog), ...supplyIssues(c, catalog)].map((i) => i.message);
const found = (c: Circuit) => electricalChecks(c, catalog).map((x) => x.message);
const stepsOf = (c: Circuit, wires: 'jumper' | 'flat' = 'jumper') => buildSteps(c, catalog, placeCircuit(c, catalog, undefined, { wires }));
const without = (c: Circuit, ...pins: string[]): Circuit => ({ ...c, nets: c.nets.map((n) => ({ ...n, pins: n.pins.filter((p) => !pins.includes(p)) })).filter((n) => n.pins.length) });
const with_ = (c: Circuit, net: string, ...pins: string[]): Circuit => ({ ...c, nets: c.nets.some((n) => n.name === net) ? c.nets.map((n) => (n.name === net ? { ...n, pins: [...n.pins, ...pins] } : n)) : [...c.nets, { name: net, pins }] });

const all: [string, () => Circuit][] = [
  ['a robot', robot], ['one motor', oneMotor], ['on a transistor', onTransistor], ['a stepper', stepper],
  ['5 V from the Arduino', () => giveJumper(withFive(), 'U2', '5v-en', 'off')],
  ['two motors side by side', () => ({ ...with_(with_(oneMotor(), 'A1', 'M2.1'), 'A2', 'M2.2'), parts: [...oneMotor().parts, { ref: 'M2', kind: 'ic', part: 'TEST-MOTOR' }] })],
];

// --- the catalog ---

test('a test dummy says that it is one, and none of them is in the catalog of the app', () => {
  for (const e of DUMMIES) assert.ok(/^TEST-/.test(e.id) && e.manufacturer === 'test dummy' && e.reviews.every((r) => /dummy/.test(r.method)), e.id);
  const real = createCatalog(loadCatalogEntries(), { minReviews: 0 });
  for (const e of DUMMIES) assert.equal(real.entry(e.id), undefined);
});

test('where the pins of such a part are is worked out from its board, and again from a checked entry', () => {
  const e = catalog.entry('TEST-DRIVER')!;
  const at = (name: string) => e.package.spots!.pins[e.pins.find((p) => p.name === name)!.number];
  assert.deepEqual([at('OUT1').out, at('OUT4').out, at('VS').out, at('IN1').out], ['left', 'right', 'near', 'near']);
  assert.ok(at('OUT1').y < at('OUT2').y && at('VS').x < at('GND').x && at('GND').x < at('5V').x);
  assert.deepEqual([at('OUT1').end, at('IN1').end], ['screw', undefined]);
  assert.deepEqual(checkEntry(structuredClone(e)), e);
  // One with a header alone has none of it.
  assert.equal(catalog.entry('HC-SR04')!.package.spots, undefined);
});

test('an entry is refused where its ends, colours, plug or jumper make no sense', () => {
  const refused = (of: typeof DRIVER, change: (e: CatalogEntry) => void, why: RegExp) => {
    const e = structuredClone(of) as unknown as CatalogEntry;
    change(e);
    assert.throws(() => checkEntry(e), (x: unknown) => x instanceof CatalogError && why.test(x.message), String(why));
  };
  const pin = (e: CatalogEntry, name: string) => e.pins.find((p) => p.name === name)!;
  refused(DRIVER, (e) => ((pin(e, 'IN1') as { end?: string }).end = 'glue'), /unknown end/);
  refused(DRIVER, (e) => (pin(e, 'IN1').end = 'screw'), /in one block of its board/);
  refused(DRIVER, (e) => (pin(e, 'IN1').slot = 1), /have a slot/);
  refused(DRIVER, (e) => (pin(e, 'IN1').end = 'bare'), /wires of its own or pins, not both/);
  refused(DRIVER, (e) => (pin(e, 'IN1').takes = { max: 5 }), /only a supply pin takes/);
  refused(DRIVER, (e) => (e.package.board!.holds![0].pins = ['OUT1', 'IN1']), /IN1 is no pin of its screw terminals/);
  refused(DRIVER, (e) => delete e.package.board!.holds![0].pins, /name their pins/);
  refused(DRIVER, (e) => (e.package.board!.row = 40), /header is not on its board/);
  refused(DRIVER, (e) => (e.package.board!.header = 'none'), /one without has none/);
  refused(DRIVER, (e) => (e.module!.jumpers![0].places = e.module!.jumpers![0].places.slice(0, 1)), /two places or more/);
  refused(DRIVER, (e) => (e.module!.jumpers![0].places[0].says = 'It is in place'), /two words/);
  refused(DRIVER, (e) => (e.module!.jumpers![0].places[0].pins = { '6V': {} }), /what a pin of its module is/);
  refused(DRIVER, (e) => (e.module!.jumpers![0].id = '5V EN'), /an id of its own/);
  refused(SERVO, (e) => delete e.module!.wires, /how they are told apart/);
  refused(SERVO, (e) => (e.module!.wires = 'alike'), /wires that are alike/);
  refused(SERVO, (e) => {
    pin(e, 'GND').labels![0] = 'Dark brown';
    e.module!.sets[0].labels.GND = 'Dark brown';
  }, /plain words/);
  refused(SERVO, (e) => (e.package.board!.print = [{ draw: 'text', text: 'x', x: 1, y: 1, size: 1 }]), /only what it holds/);
  refused(MOTOR, (e) => (e.pins[0].labels = ['red']), /has no label/);
  refused(STEPPER, (e) => (e.pins[1].slot = 1), /slots each once/);
  refused(STEPPER, (e) => delete e.module!.fits, /say what fits/);
  refused(STEPPER_BOARD, (e) => (pin(e, 'A').labels = ['A']), /goes in as a whole/);
});

// --- what goes straight, and what goes by the breadboard ---

test('a wire goes straight where its net has two ends, a bare wire and a screw terminal, and nothing else on it', () => {
  const straight = (c: Circuit) => directJoins(c, catalog).flatMap((d) => d.joins.map((j) => `${j.from} ${j.to}`));
  assert.deepEqual(straight(oneMotor()), ['M1.1 U2.OUT1', 'M1.2 U2.OUT2', 'BT1.+ U2.VS']);
  // A third end, a name or a supply drawn there: by the breadboard.
  assert.deepEqual(straight(with_({ ...oneMotor(), parts: [...oneMotor().parts, { ref: 'R1', kind: 'resistor', value: '1k' }] }, 'A1', 'R1.1')), ['M1.2 U2.OUT2', 'BT1.+ U2.VS']);
  assert.deepEqual(straight({ ...oneMotor(), terminals: [{ name: 'A', pin: 'M1.1' }] }), ['M1.2 U2.OUT2', 'BT1.+ U2.VS']);
  assert.deepEqual(straight({ ...oneMotor(), supplies: [{ net: 'VM', volts: 6 }] }), ['M1.1 U2.OUT1', 'M1.2 U2.OUT2']);
  // A servo's contact is no bare wire, and a motor has nothing to go into on a transistor.
  assert.deepEqual([straight(onTransistor()), straight(loadFixture('hcsr04-arduino'))], [[], []]);
  assert.deepEqual(directJoins(stepper(), catalog).map((d) => [d.plug, d.joins.length]), [[true, 5]]);
});

test('every one of them is laid out, and passes the second check, with jumper wires and flat ones', () => {
  for (const [name, make] of all) {
    const c = make();
    assert.deepEqual([issues(c), found(c)], [[], []], name);
    for (const wires of ['jumper', 'flat'] as const) {
      const p = placeCircuit(c, catalog, undefined, { wires });
      assert.deepEqual(verifyPlacement(c, catalog, p), [], `${name}, ${wires}`);
      assert.deepEqual(p, placeCircuit(c, catalog, undefined, { wires }), 'the same every time');
      // What goes straight takes no hole.
      const direct = (p.direct ?? []).flatMap((d) => d.joins.flatMap((j) => [`${j.from.ref}.${j.from.pin}`, `${j.to.ref}.${j.to.pin}`]));
      for (const j of p.jumpers) if (j.from.kind === 'socket') assert.ok(!direct.includes(`${j.from.ref}.${j.from.pin}`), j.id);
    }
  }
});

test('the motors lie next to their driver, each on the side of its terminals, clear of the wires there', () => {
  const p = placeCircuit(robot(), catalog);
  const at = (ref: string) => p.beside.find((b) => b.ref === ref)!;
  assert.deepEqual(['M1', 'U2', 'M2'].map((r) => at(r).lies.side), ['above', 'above', 'above']);
  const [m1, u2, m2] = ['M1', 'U2', 'M2'].map((r) => boxOf(at(r).package, at(r).lies));
  // The driver's box holds the room in front of its side terminals.
  assert.ok(m1.maxX < u2.minX && u2.maxX < m2.minX);
  assert.ok(u2.minX < at('U2').lies.left - 2);
});

test('a battery lies beside the breadboard with a motor or a servo, its wires in terminals or in the rails', () => {
  const p = placeCircuit(oneMotor(), catalog);
  assert.deepEqual(p.beside.filter((b) => b.part === 'battery').map((b) => b.ref), ['BT1']);
  // It takes no rail, and nothing clips onto one: the grounds meet on the Arduino's.
  assert.deepEqual(p.supplies.map((s) => [s.net, s.volts, s.by]), [['GND', 0, 'U1']]);
  // With a second driver on the same battery both its wires go to the rails.
  const two = with_(with_({ ...oneMotor(), parts: [...oneMotor().parts, { ref: 'U3', kind: 'ic', part: 'TEST-DRIVER' }] }, 'VM', 'U3.VS'), 'GND', 'U3.GND');
  const q = placeCircuit(two, catalog);
  assert.deepEqual(q.beside.map((b) => b.ref), ['U1', 'BT1', 'M1', 'U2', 'U3']);
  assert.deepEqual([q.supplies.find((s) => s.volts === 6)!.by, q.jumpers.filter((j) => j.own).map((j) => j.to.kind)], ['BT1', ['rail', 'rail']]);
  assert.deepEqual(verifyPlacement(two, catalog, q), []);
  // One of 9 V is a flat block in a holder of its own, any other a row of round cells.
  const holder = (value: string) => {
    const c = { ...oneMotor(), parts: oneMotor().parts.map((x) => (x.kind === 'battery' ? { ...x, value } : x)) };
    const { count, block } = placeCircuit(c, catalog).beside.find((b) => b.part === 'battery')!.package.board!.holds![0];
    return [count, block ?? false];
  };
  assert.deepEqual(['6V', '7.4V', '9V'].map(holder), [[4, false], [2, false], [1, true]]);
  // In any other circuit it is a supply on the rails, as ever.
  const lamp: Circuit = { format: 'circuitplan/circuit@0', title: 'Lamp', supplies: [], parts: [{ ref: 'BT1', kind: 'battery', value: '6V' }, { ref: 'R1', kind: 'resistor', value: '1k' }], nets: [{ name: 'A', pins: ['BT1.+', 'R1.1'] }, { name: 'B', pins: ['BT1.-', 'R1.2'] }] };
  assert.deepEqual(placeCircuit(lamp, catalog).beside, []);
});

test('two batteries of one voltage stay apart where one goes straight to its driver', () => {
  const c = with_(with_({ ...oneMotor(), parts: [...oneMotor().parts, { ref: 'BT2', kind: 'battery', value: '6V' }, { ref: 'R1', kind: 'resistor', value: '1k' }] }, 'GND', 'BT2.-', 'R1.2'), 'V2', 'BT2.+', 'R1.1');
  assert.deepEqual(withBoardPower(c, catalog).supplies.filter((s) => s.volts === 6).map((s) => s.net).sort(), ['V2', 'VM']);
  assert.deepEqual([issues(c), verifyPlacement(c, catalog, placeCircuit(c, catalog))], [[], []]);
});

test('the second check finds a wire that goes into the wrong thing, or twice into one', () => {
  const codes = (c: Circuit, change: (p: Placement) => void) => {
    const p = structuredClone(placeCircuit(c, catalog));
    change(p);
    return new Set(verifyPlacement(c, catalog, p).map((i) => i.code));
  };
  const socket = (p: Placement, ref: string, pin: string) => p.beside.find((b) => b.ref === ref)!.pins.find((x) => x.name === pin)!.socket;
  // Swapped, left out, and both into one terminal.
  assert.ok(codes(oneMotor(), (p) => (p.direct![0].joins[0].to = socket(p, 'U2', 'VS'))).has('NET_SPLIT'));
  assert.ok(codes(oneMotor(), (p) => p.direct!.pop()).has('NET_SPLIT'));
  assert.ok(codes(oneMotor(), (p) => (p.direct![0].joins[0].to = p.direct![1].joins[0].to)).has('HOLE_TAKEN'));
  // Into a header pin, which holds no bare wire.
  assert.ok(codes(oneMotor(), (p) => (p.direct![0].joins[0].to = socket(p, 'U2', 'ENA'))).has('WRONG_END'));
  assert.ok(codes(oneMotor(), (p) => (p.direct![0].joins[0].to.col += 1)).has('OUT_OF_BOUNDS'));
  // A plug a contact further along, or without one of them.
  assert.ok(codes(stepper(), (p) => ([p.direct![0].joins[0].to, p.direct![0].joins[1].to] = [p.direct![0].joins[1].to, p.direct![0].joins[0].to])).has('WRONG_END'));
  assert.ok(codes(stepper(), (p) => p.direct![0].joins.pop()).has('WRONG_END'));
  // A jumper wire where the motor's own goes, and the other way round.
  assert.ok(codes(onTransistor(), (p) => delete p.jumpers.find((j) => j.own)!.own).has('WRONG_END'));
  assert.ok(codes(robot(), (p) => (p.jumpers.find((j) => j.from.kind === 'socket' && j.from.ref === 'M3')!.own = true)).has('WRONG_END'));
});

test('a plug wired in part, crossed or to something else stops the build, in one line', () => {
  const c = stepper();
  const swap = (a: string, b: string): Circuit => ({ ...c, nets: c.nets.map((n) => ({ ...n, pins: n.pins.map((p) => (p === a ? b : p === b ? a : p)) })) });
  const whole = 'The plug of M1 goes into a socket as a whole. Check its wires.';
  assert.deepEqual(issues(swap('M1.blue', 'M1.pink')), [whole]);
  assert.deepEqual(issues(without(c, 'M1.blue', 'U2.A')), [whole]);
  const led: Circuit = { ...c, parts: [...c.parts, { ref: 'R1', kind: 'resistor', value: '1k' }] };
  assert.deepEqual(issues(with_(with_(led, 'A', 'R1.1'), 'GND', 'R1.2')), ['Only a plug goes into the socket on U2. Take the other wires off it.']);
  assert.throws(() => placeCircuit(swap('M1.blue', 'M1.pink'), catalog), (e: unknown) => e instanceof PlacementError && e.message === whole);
});

// --- the steps ---

test('the steps: signals, then the motors, then the power, a battery at the very end', () => {
  const steps = stepsOf(robot());
  const wires = steps.filter((s) => s.group === 'Wires').map((s) => s.title);
  assert.deepEqual(wires.slice(wires.indexOf('Wire M3 orange')), [
    'Wire M3 orange', 'Wire U2 pin IN1', 'Wire U2 pin IN2', 'Wire U2 pin IN3', 'Wire U2 pin IN4',
    'Wire M1, one wire', 'Wire M1, the other wire', 'Wire M2, one wire', 'Wire M2, the other wire',
    'Wire M3 brown', 'Wire M3 red', 'Wire U2 terminal GND', 'Wire BT1 black', 'Wire BT1 red',
  ]);
  const notes = (title: string) => steps.find((s) => s.title === title)!.notes;
  assert.deepEqual(notes('Wire M1, one wire'), ['Push one wire of M1 into the terminal marked OUT1 on U2 and tighten it.', 'Its two wires can go either way round.']);
  assert.deepEqual(notes('Wire M1, the other wire'), ['Push the other wire of M1 into the terminal marked OUT2 on U2 and tighten it.']);
  assert.equal(notes('Wire M3 orange')[0], 'Push one end into the plug on the orange wire of M3.');
  assert.equal(notes('Wire U2 terminal GND')[0], 'Push one end into the terminal marked GND on U2 and tighten it.');
  assert.deepEqual(notes('Wire BT1 red'), ['Push the red wire of BT1 into the terminal marked VS on U2 and tighten it.']);
  assert.match(notes('Wire BT1 black')[0], /^The black wire of BT1 goes into the (top|bottom) blue rail \(ground\)\.$/);
  assert.ok(notes('Place U2 (Test motor driver)').includes('Keep the 5V-EN jumper in place.'));
  assert.deepEqual(notes('Place BT1 (6 V battery)').slice(1), ['Leave the batteries out of BT1 until the last step.']);
  // No jumper wire in the kit for a wire that is there already.
  const kit = steps[0].kit!.filter((k) => k.kind === 'wire').reduce((n, k) => n + k.count, 0);
  assert.equal(kit, placeCircuit(robot(), catalog).jumpers.filter((j) => !j.own).length);
});

test('the power goes on in one order, the USB cable and then the batteries', () => {
  const steps = stepsOf(robot());
  const on = steps.find((s) => s.title === 'Power on')!;
  assert.deepEqual([on.detail, on.at], ['USB and batteries', ['U1 to your computer over USB', 'Batteries into BT1']]);
  assert.ok(on.notes.includes('Plug in the USB cable first, then put the batteries in BT1.'));
  assert.deepEqual(on.power, { leads: [], usb: ['U1'], batteries: ['BT1'] });
  const before = steps.find((s) => s.title === 'Before you power on')!.checklist!;
  for (const line of ['The USB cable is unplugged.', 'The batteries are not in BT1 yet.', 'On U2, the 5V-EN jumper is in place.', 'Each screw terminal holds its wire: pull each one gently.', 'On BT1, red goes to U2 VS and black to -.', 'On M3, red goes to + and brown to -.']) assert.ok(before.includes(line), line);
  const checks = steps.at(-1)!.finish!.checks.map((x) => x.text);
  assert.equal(checks[0], 'Unplug the USB cable and take the batteries out first.');
  // Without a board there are only the batteries.
  const alone = without({ ...oneMotor(), parts: oneMotor().parts.filter((p) => p.ref !== 'U1') }, 'U1.D7', 'U1.D8', 'U1.GND', 'U2.IN1', 'U2.IN2');
  const last = stepsOf(alone).find((s) => s.title === 'Power on')!;
  assert.deepEqual([last.detail, last.need?.kind, last.notes[0]], ['Batteries', 'battery', 'Put the batteries in BT1.']);
});

test('a plug is one step with no hole in it, and a motor on a transistor goes into the breadboard itself', () => {
  const plug = stepsOf(stepper()).find((s) => s.title === 'Plug M1 into U2')!;
  assert.deepEqual([plug.at, plug.notes], [['M1 plug', 'U2 socket'], ['Push the plug of M1 into the socket on U2.']]);
  assert.equal(plug.need, undefined);
  const own = stepsOf(onTransistor()).filter((s) => s.title.startsWith('Wire M1'));
  assert.equal(own.length, 2);
  assert.match(own[1].notes[0], /^The other wire of M1 goes into [a-j]\d+\.$/);
  for (const s of own) assert.equal(s.need, undefined);
});

test('every new line is short, one plain sentence, with no long dash', () => {
  const wires = ['on', 'off'].map((p) => () => giveJumper(withFive(), 'U2', '5v-en', p));
  for (const make of [...all.map(([, m]) => m), ...wires]) {
    for (const flat of ['jumper', 'flat'] as const) {
      const steps = stepsOf(make(), flat);
      const about = steps.filter((s) => /\b(U2|M\d|BT1)\b|Power on/.test(s.title) || s.title.startsWith('Before'));
      const lines = [...about.flatMap((s) => [s.title, ...s.notes, ...s.at, ...(s.checklist ?? []).filter((l) => !/U1/.test(l))]), ...steps.at(-1)!.finish!.checks.map((x) => x.text)];
      for (const l of lines) {
        assert.ok(l.length <= 80, `${l.length}: ${l}`);
        assert.doesNotMatch(l, /—|–|!|undefined/);
      }
    }
  }
});

// --- the wires' colours ---

test('the colours of the wires are asked, and the steps go by the answer', () => {
  const c = giveLabels(robot(), 'M3');
  const [ask] = askLabels(c, catalog);
  assert.deepEqual([ask.ref, ask.colours, labelsAsked(ask), ask.sets.map((s) => s.labels)], ['M3', true, COLOURS_ASKED, ['brown red orange', 'black red white']]);
  assert.equal(COLOURS_ASKED, 'Which colours are its wires?');
  assert.deepEqual(issues(c), ['Say which colours the wires of M3 are first.']);
  assert.throws(() => placeCircuit(c, catalog), PlacementError);
  assert.deepEqual(stillToDo(c, catalog).map((t) => [t.words, t.text]), [['M3 colours', 'Say which colours the wires of M3 are first.']]);
  const other = giveLabels(c, 'M3', 'other');
  assert.deepEqual([labelsAsked(askLabels(other, catalog)[0]), issues(other)], ["We can't wire this part safely yet.", ["We can't wire M3 safely yet. Its colours are not ones we know."]]);
  const second = giveLabels(c, 'M3', 'black-red-white');
  assert.ok(stepsOf(second).some((s) => s.title === 'Wire M3 white' && s.notes[0] === 'Push one end into the plug on the white wire of M3.'));
  assert.ok(!stepsOf(second).some((s) => /orange|brown/.test(JSON.stringify(s.notes))));
  // Until then its wires go by what they do, as on a schematic.
  assert.equal(labelOn(catalog.entry('TEST-SERVO')!, 'PWM'), 'PWM');
  assert.deepEqual(pinsInWords(second, catalog, ['M3.PWM', 'M1.1', 'M1.2']).map((p) => p.name), ['white wire', 'one wire', 'other wire']);
  // By the colours themselves, as someone writes them.
  const written = asInCatalog({ ...c, parts: c.parts.map((p) => (p.ref === 'M3' ? { ...p, labels: 'white, black, red' } : p)), nets: c.nets.map((n) => ({ ...n, pins: n.pins.map((p) => (p === 'M3.PWM' ? 'M3.white' : p)) })) }, catalog);
  assert.deepEqual([written.parts.find((p) => p.ref === 'M3')!.labels, written.nets], ['black-red-white', c.nets]);
});

// --- the jumper ---

test('where the jumper is: the wiring says, or the student does, and until then nothing is built', () => {
  // Nothing at the terminal: the driver makes its own 5 V, and no question is asked.
  assert.deepEqual([askJumpers(oneMotor(), catalog), jumperPlaces(oneMotor(), catalog).get('U2')], [[], { '5v-en': 'on' }]);
  // It feeds a sensor then too.
  const sensor = with_(with_(with_(with_({ ...oneMotor(), parts: [...oneMotor().parts, { ref: 'U3', kind: 'ic', part: 'HC-SR04' }] }, 'GND', 'U3.GND'), 'F', 'U2.5V', 'U3.VCC'), 'T', 'U1.D2', 'U3.Trig'), 'E', 'U1.D3', 'U3.Echo');
  assert.deepEqual([askJumpers(sensor, catalog), issues(sensor), found(sensor)], [[], [], []]);
  const p = placeCircuit(sensor, catalog);
  assert.deepEqual([p.supplies.find((s) => s.volts === 5)!.by, verifyPlacement(sensor, catalog, p)], ['U2', []]);

  const c = withFive();
  assert.deepEqual(askJumpers(c, catalog), [{ ref: 'U2', name: 'Test motor driver', jumper: '5v-en', printed: '5V-EN', ask: 'Is the 5V-EN jumper on U2 in place?', places: [{ id: 'on', says: 'In place' }, { id: 'off', says: 'Taken off' }] }]);
  assert.deepEqual([issues(c), found(c)], [['Say where the 5V-EN jumper on U2 is first.'], []]);
  assert.throws(() => placeCircuit(c, catalog), /Say where the 5V-EN jumper on U2 is first\./);
  assert.deepEqual(stillToDo(c, catalog).map((t) => t.words), ['U2 jumper']);

  const on = giveJumper(c, 'U2', '5v-en', 'on');
  assert.deepEqual([askJumpers(on, catalog), issues(on)], [[], []]);
  assert.deepEqual(electricalChecks(on, catalog).map((x) => [x.severity, x.code, x.message, x.refs]), [['danger', 'JUMPER_CLASH', 'U2 5V and U1 5V both feed one wire. Take the 5V-EN jumper off.', ['U2', 'U1']]]);
  const off = giveJumper(c, 'U2', '5v-en', 'off');
  assert.deepEqual([issues(off), found(off)], [[], []]);
  assert.ok(stepsOf(off).some((s) => s.notes.includes('Take the 5V-EN jumper off.')));
  assert.deepEqual(giveJumper(off, 'U2', '5v-en'), c);
  // Off, with nothing there: the driver has no supply for its own chip.
  assert.deepEqual(found(giveJumper(oneMotor(), 'U2', '5v-en', 'off')), ['U2 terminal 5V has no wire. Join it to the supply.']);
  // A place the entry doesn't have is no answer.
  assert.equal(askJumpers(giveJumper(c, 'U2', '5v-en', 'sideways'), catalog).length, 1);
  // Another part, or a copy, has a jumper of its own.
  assert.equal(changePart(off, 'U2', 'HC-SR04').parts.find((x) => x.ref === 'U2')!.jumpers, undefined);
  assert.equal(duplicatePart(off, 'U2', { x: 0, y: 0 }).circuit.parts.at(-1)!.jumpers, undefined);
});

// --- the motors' own supply ---

test('no common ground is one finding, whatever else is on either ground', () => {
  const says = 'U1 and U2 share no ground. Join U1 GND to U2 GND.';
  const apart = without(oneMotor(), 'U1.GND');
  assert.deepEqual([issues(apart), electricalChecks(apart, catalog).map((x) => [x.code, x.message])], [[], [['NO_COMMON_GROUND', says]]]);
  assert.deepEqual(found(with_(without(robot(), 'U1.GND', 'M3.GND'), 'G2', 'U1.GND', 'M3.GND')), [says]);
  // From a bench supply too.
  const bench: Circuit = { ...without(oneMotor(), 'U1.GND', 'BT1.+', 'BT1.-'), supplies: [{ net: 'VM', volts: 9 }, { net: 'GND', volts: 0 }] };
  assert.deepEqual(found({ ...bench, parts: bench.parts.filter((p) => p.kind !== 'battery') }), [says]);
  // A servo on a battery of its own is told by its wire.
  const servo: Circuit = { ...robot(), parts: robot().parts.filter((p) => ['U1', 'M3', 'BT1'].includes(p.ref)), nets: [{ name: 'P', pins: ['U1.D6', 'M3.PWM'] }, { name: 'V', pins: ['BT1.+', 'M3.VCC'] }, { name: 'G', pins: ['BT1.-', 'M3.GND'] }] };
  assert.deepEqual(found(servo), ['U1 and M3 share no ground. Join U1 GND to the brown wire of M3.']);
  // The other mistakes at a ground are one finding each as well.
  assert.deepEqual(found(without(oneMotor(), 'U2.GND')), ['U2 terminal GND has no wire. Join it to ground.']);
});

test("each supply terminal has limits of its own, and a motor's loose wire is told", () => {
  const on = (value: string): Circuit => ({ ...oneMotor(), parts: oneMotor().parts.map((p) => (p.kind === 'battery' ? { ...p, value } : p)) });
  assert.deepEqual([found(on('24V')), found(on('3V')), found(on('9V'))], [['U2 gets 24 V at VS. Give it 5 to 12 V.'], ['U2 gets 3 V at VS. Its guides agree on 5 V or more.'], []]);
  assert.deepEqual(found(without(oneMotor(), 'M1.2', 'U2.OUT2')), ['A wire of M1 goes nowhere. Check your schematic.']);
  assert.deepEqual(found(without(robot(), 'M3.GND')), ['The brown wire of M3 goes nowhere. Join it to ground.']);
});

test('no finding about these parts is longer than 90 characters or two sentences', () => {
  const short = (m: string) => {
    assert.ok(m.length <= 90, `${m.length}: ${m}`);
    assert.ok((m.match(/[.!?](?=\s+[A-Z]|$)/g) ?? []).length <= 2, m);
    assert.doesNotMatch(m, /undefined|NaN|—|–|!|\s\s/, m);
  };
  for (const make of [...all.map(([, m]) => m), withFive, () => giveJumper(withFive(), 'U2', '5v-en', 'on')]) {
    const c = make();
    for (const pin of c.nets.flatMap((n) => n.pins)) for (const m of [...issues(without(c, pin)), ...found(without(c, pin))]) short(m);
    for (const labels of [undefined, 'other', 'black-red-white']) for (const m of [...issues(giveLabels(c, 'M3', labels)), ...found(giveLabels(c, 'M3', labels))]) short(m);
  }
});

// --- where the answers go ---

test('both answers travel in a link, and links without them open as they did', async () => {
  const c = giveJumper(withFive(), 'U2', '5v-en', 'off');
  for (const circuit of [c, robot(), withFive()]) {
    const back = await fromShareCode(await toShareCode(circuit), catalog);
    assert.deepEqual(back.parts, circuit.parts, circuit.title);
    assert.deepEqual(back.nets, circuit.nets);
  }
  // A packed link has no room for the answer, so it is written as JSON; one without it is packed as before.
  assert.notEqual((await toShareCode(c))[0], '2');
  assert.equal((await toShareCode(withFive()))[0], '2');
  assert.equal((await toShareCode(loadFixture('hcsr04-arduino')))[0], '2');
  // What is no text in it is no circuit.
  const broken = `0${btoa(JSON.stringify({ ...c, parts: c.parts.map((p) => (p.jumpers ? { ...p, jumpers: { '5v-en': 5 } } : p)) })).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')}`;
  await assert.rejects(fromShareCode(broken, catalog), /broken/);
});
