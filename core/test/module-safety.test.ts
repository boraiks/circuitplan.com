// What a module, a motor or a servo must never be silent about: nothing is stated that its guides are not
// sure of, and where they are not, the warning is on the safe side. Each rule here is one of the mechanisms of
// the checks, held by every entry of the catalog, and shown on a part that has it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { askLabels, giveLabels } from '../src/ask-labels.ts';
import { askPower, givePower } from '../src/ask-power.ts';
import { asksLabels, CatalogError, checkEntry, createCatalog, NO_LABEL, SHOW_BLANK_PINS } from '../src/catalog.ts';
import type { CatalogEntry } from '../src/catalog.ts';
import { electricalChecks } from '../src/checks.ts';
import type { Circuit, Part } from '../src/circuit.ts';
import { connect } from '../src/connect.ts';
import { buildSteps } from '../src/steps.ts';
import { placeCircuit } from '../src/place.ts';
import { supplyIssues, validateCircuit } from '../src/validate.ts';
import { loadCatalogEntries, loadFixture } from './helpers.ts';

const files = loadCatalogEntries() as CatalogEntry[];
const catalog = createCatalog(files, { minReviews: 1 });
const modules = catalog.entries().filter((e) => e.module);
const found = (c: Circuit) => electricalChecks(c, catalog).map((x) => `${x.severity}: ${x.message}`);
const ic = (ref: string, part: string): Part => {
  const e = catalog.entry(part)!;
  return { ref, kind: 'ic', part, ...(asksLabels(e) ? { labels: e.module!.sets[0].id } : {}) };
};
const circuit = (parts: Part[], nets: Record<string, string>, supplies: Record<string, number> = {}): Circuit => ({
  format: 'circuitplan/circuit@0', title: 'x', parts,
  supplies: Object.entries(supplies).map(([net, volts]) => ({ net, volts })),
  nets: Object.entries(nets).map(([name, pins]) => ({ name, pins: pins.split(', ') })),
});
const UNO = ic('U1', 'ARDUINO-UNO');
const ESP = ic('U1', 'ESP32-DEVKITC');

// --- what an entry has to say ---

test('every module says the most its supply takes, how high its outputs go and what its inputs take, or is refused', () => {
  for (const e of modules) {
    for (const p of e.pins.filter((x) => !x.end || x.end === 'female')) {
      if (p.type === 'output') assert.ok(p.drive || p.gives || p.pullUp, `${e.id} ${p.name}`);
      if (p.type === 'input') assert.ok(p.i2c || p.maxVolts, `${e.id} ${p.name}`);
      if (p.type === 'supply') assert.ok(p.takes || e.limits?.supplyVolts || e.limits?.absoluteMaxSupplyVolts, `${e.id} ${p.name}`);
    }
  }
  const refused = (id: string, change: (e: CatalogEntry) => void, why: RegExp) => {
    const e = structuredClone(files.find((x) => x.id === id)!);
    change(e);
    assert.throws(() => checkEntry(e), (x: unknown) => x instanceof CatalogError && why.test(x.message), String(why));
  };
  refused('FC-51', (e) => delete e.pins[2].drive, /how high it goes/);
  refused('HC-05', (e) => delete e.pins[5].maxVolts, /the most it takes/);
  refused('DS3231', (e) => delete e.limits, /no guide's most/);
  refused('DS3231', (e) => (e.limits!.absoluteMaxSupplyVolts = 3), /no less than/);
  refused('SG90', (e) => (e.limits!.supplyVolts = { max: 5 }), /none that suits all/);
  refused('KY-020', (e) => delete e.module!.blank, /module\.blank/);
  refused('KY-020', (e) => (e.module!.sets[0].seen = e.module!.sets[0].seen.slice(0, 2)), /three publishers/);
  refused('RC522', (e) => delete e.pins[0].maxVolts, /disputed/);
});

test('no voltage above what any guide allows passes without a word, on any module', () => {
  for (const e of modules.filter((x) => x.pins.some((p) => p.type === 'supply' && !x.module!.jumpers))) {
    const { supplyVolts, absoluteMaxSupplyVolts } = e.limits ?? {};
    for (const p of e.pins.filter((x) => x.type === 'supply')) {
      const most = p.takes?.max ?? absoluteMaxSupplyVolts ?? supplyVolts!.max;
      const ground = e.pins.find((x) => x.type === 'ground')!;
      const c = circuit([ic('U2', e.id)], { V: `U2.${p.name}`, G: `U2.${ground.name}` }, { V: most + 0.5, G: 0 });
      assert.ok(found(c).some((m) => /^(danger|warning): U2 gets /.test(m)), `${e.id} ${p.name} at ${most + 0.5}`);
    }
  }
});

// --- the supply, and what is asked about it ---

test('a clock and a gyroscope: 3.3 V and 5 V are right, 9 V suits no guide, and is not offered', () => {
  for (const [part, name] of [['DS3231', 'clock-arduino'], ['MPU-6050', 'gyro-arduino']]) {
    const nets = { G: 'U2.GND, U1.GND', SDA: 'U2.SDA, U1.A4', SCL: 'U2.SCL, U1.A5' };
    const at = (v: number) => found(circuit([UNO, ic('U2', part)], { V: 'U2.VCC', ...nets }, { V: v }));
    assert.deepEqual([at(3.3), at(5), at(9), at(12)], [[], [], ['danger: U2 gets 9 V, more than any guide allows. Give it 3.3 to 5 V.'], ['danger: U2 gets 12 V, more than any guide allows. Give it 3.3 to 5 V.']], part);
    // Beside a 12 V motor supply, and beside the 5 V of the board.
    const open = circuit([UNO, ic('U2', part), ic('U3', 'HC-SR04')], { M: 'U1.VIN', FIVE: 'U1.5V, U3.VCC', ...nets, G: `${nets.G}, U3.GND` }, { M: 12 });
    const ask = askPower(open, catalog)!;
    assert.deepEqual(ask.choices, [{ plus: 5, minus: 0 }], part);
    // The answer goes to the 5 V pin of the board, and is right there.
    const given = givePower(open, catalog, ask, ask.choices[0]);
    assert.ok(given.nets.some((n) => n.pins.includes('U1.5V') && n.pins.includes('U2.VCC')), part);
    assert.deepEqual(electricalChecks(given, catalog).filter((f) => f.refs.includes('U2')), [], part);
    assert.deepEqual(electricalChecks(loadFixture(name), catalog), []);
  }
});

test('a servo is not offered more than it takes, and a driver not more than its motors', () => {
  const plus = (c: Circuit) => askPower(c, catalog)?.choices.map((x) => x.plus);
  const servo = circuit([UNO, ic('M1', 'SG90')], { M: 'U1.VIN', P: 'M1.PWM, U1.D9', G: 'M1.GND, U1.GND' }, { M: 12 });
  assert.deepEqual(plus(servo), [5]);
  // It gets a supply of its own, not the pin of the board.
  const given = givePower(servo, catalog, askPower(servo, catalog)!, { plus: 5, minus: 0 });
  assert.deepEqual([given.supplies.map((s) => s.volts), found(given)], [[12, 5], []]);
  const four = (motor: string, extra: Record<string, string>, driver: string, pins: string) => circuit([UNO, ic('U2', driver), ic('M1', motor)], { G: `U1.GND, ${pins}`, ...extra });
  assert.deepEqual(plus(four('TT-MOTOR', { A: 'U2.MOTOR A 1, M1.1', B: 'U2.MOTOR A 2, M1.2' }, 'L9110S', 'U2.GND')), [5, 3.3]);
  assert.deepEqual(plus(circuit([UNO, ic('U2', 'L9110S')], { G: 'U1.GND, U2.GND' })), [9, 5, 12]);
  assert.deepEqual(plus(circuit([UNO, ic('U2', 'ULN2003-BOARD')], { G: 'U1.GND, U2.-' })), [5]);
  const stepper = circuit([UNO, ic('U2', 'ULN2003-BOARD')], { G: 'U1.GND, U2.-', V: 'U2.+' }, { V: 12 });
  assert.ok(found(stepper).includes('warning: U2 gets 12 V. Give it 5 V.'));
});

test('a servo or a driver on a supply pin of a board, or on the 5 V of another driver', () => {
  const pca = loadFixture('servos-pca9685-arduino');
  const onBoard: Circuit = { ...pca, parts: pca.parts.filter((p) => p.kind !== 'battery'), nets: pca.nets.filter((n) => n.name !== '5V').map((n) => ({ ...n, pins: n.pins.filter((p) => !p.startsWith('BT1')).concat(n.pins.includes('U2.V+') ? ['U1.5V', 'U2.VCC'] : []) })) };
  // Said of the servos' supply on the servo driver, and once: not of each servo that is plugged into it.
  assert.deepEqual(found(onBoard).filter((m) => /supply of/.test(m)), ['warning: U2 needs a supply of its own, not the 5 V pin of U1.']);
  assert.deepEqual(found(pca), []);
  // The guides of an L9110S disagree.
  const l9110 = (from: string) => found(circuit([UNO, ic('U2', 'L9110S')], { V: `${from}, U2.VCC`, G: 'U1.GND, U2.GND' })).filter((m) => /supply of/.test(m));
  assert.deepEqual([l9110('U1.5V'), l9110('U1.3V3')], [['warning: Some guides want a supply of its own for U2, not the 5 V pin of U1.'], ['warning: U2 needs a supply of its own, not the 3.3 V pin of U1.']]);
  // A motor across the 5 V of a board.
  assert.deepEqual(found(circuit([UNO, ic('M1', 'TT-MOTOR')], { V: 'U1.5V, M1.1', G: 'U1.GND, M1.2' })), ['warning: M1 needs a supply of its own, not the 5 V pin of U1.']);
  // Three servos on the 5 V that an L298N gives out.
  const l298 = loadFixture('motors-l298n-arduino');
  const servos = ['M3', 'M4', 'M5'];
  const three: Circuit = { ...l298, parts: [...l298.parts, ...servos.map((r) => ic(r, 'SG90'))], nets: [...l298.nets.map((n) => (n.pins.includes('U1.GND') ? { ...n, pins: [...n.pins, ...servos.map((r) => `${r}.GND`)] } : n)), { name: 'FIVE', pins: ['U2.+5V', ...servos.map((r) => `${r}.VCC`)] }, ...servos.map((r, i) => ({ name: `P${i}`, pins: [`${r}.PWM`, `U1.D${[3, 5, 6][i]}`] }))] };
  assert.ok(found(three).includes('warning: M3, M4 and M5 need a supply of their own, not the +5V terminal of U2.'), found(three).join('\n'));
  // A strip of LEDs: guides let a board feed a few, and none says how many.
  const strip = circuit([UNO, ic('U2', 'WS2812-STRIP')], { V: 'U1.5V, U2.+5V', D: 'U1.D6, U2.DIN', G: 'U1.GND, U2.GND' });
  assert.deepEqual(found(strip), ['warning: A long strip needs its own 5 V supply, not the 5 V pin of U1.']);
});

test('a module fed by a pin that sends signals is told to go to a supply pin, but for those a guide feeds so', () => {
  const on = (part: string, supply: string, ground: string) => found(circuit([UNO, ic('U2', part)], { V: `U1.D7, U2.${supply}`, G: `U1.GND, U2.${ground}` })).filter((m) => /sends signals/.test(m));
  assert.deepEqual(on('RELAY-MODULE', 'VCC', 'GND'), ['warning: U2 VCC is on U1 pin D7, which sends signals. Join it to a supply pin.']);
  assert.deepEqual([on('WATER-LEVEL', '+', '-'), on('SOIL-MOISTURE', 'VCC', 'GND')], [[], []]);
});

// --- the signals ---

test('an input left open is never sent to supply or ground, on any module', () => {
  for (const e of modules) {
    const parts = [UNO, ic('U2', e.id)];
    const ground = e.pins.find((p) => p.type === 'ground');
    if (!ground) continue;
    for (const m of found(circuit(parts, { G: `U1.GND, U2.${ground.name}` }))) assert.doesNotMatch(m, /to supply or ground/, e.id);
  }
  const c = loadFixture('bluetooth-arduino');
  const open = { ...c, parts: c.parts.slice(0, 2), nets: c.nets.filter((n) => !n.pins.some((p) => /RXD|^R\d/.test(p))) };
  assert.ok(found(open).includes('warning: U2 pin RXD has no wire. Join it to a pin of your board.'), found(open).join('\n'));
});

test('RXD and EN of a Bluetooth module on a 5 V supply, or on the output of a part at 5 V', () => {
  const base = { V: 'U1.5V, U2.VCC', G: 'U1.GND, U2.GND', T: 'U2.TXD, U1.D10' };
  const both = circuit([UNO, ic('U2', 'HC-05')], { ...base, V: `${base.V}, U2.RXD, U2.EN` });
  assert.deepEqual(found(both), ['danger: U2 RXD and EN are on +5 V and take 3.3 V. Take them off that supply.']);
  const en = circuit([UNO, ic('U2', 'HC-05')], { ...base, E: 'U1.D8, U2.EN', R: 'U1.3V3, U2.RXD' });
  assert.deepEqual(found(en), ['danger: U1 pin D8 gives 5 V and U2 EN takes 3.3 V. Put a divider between them.']);
  const chip = circuit([UNO, ic('U2', 'HC-05'), { ref: 'U3', kind: 'ic', part: 'SN74HC04N' }], { ...base, V: `${base.V}, U3.VCC`, G: `${base.G}, U3.GND`, R: 'U3.1Y, U2.RXD', A: 'U1.D9, U3.1A' });
  assert.ok(found(chip).includes('danger: U3 can send 5 V to U2 RXD, which takes 3.3 V. Put a divider between.'), found(chip).join('\n'));
  // The motor supply on an input of a driver.
  const c = loadFixture('motors-l298n-arduino');
  const vm: Circuit = { ...c, nets: c.nets.map((n) => (n.pins.includes('U2.IN1') ? { ...n, pins: ['U2.IN1'] } : n)).flatMap((n) => (n.pins.includes('U2.+12V') ? [{ ...n, pins: [...n.pins, 'U2.IN1'] }] : n.pins.join() === 'U2.IN1' ? [] : [n])) };
  assert.ok(found(vm).some((m) => /^danger: U2 IN1 is on \+\d+(\.\d)? V and takes 5\.5 V\. Take it off that supply\.$/.test(m)), found(vm).join('\n'));
});

test('a 5 V signal nobody gives a level to is taken to be 5 V: an IR obstacle sensor on an ESP32', () => {
  const on = (v: string) => found(circuit([ESP, ic('U2', 'FC-51')], { V: `U1.${v}, U2.VCC`, O: 'U2.OUT, U1.GPIO18', G: 'U1.GND, U2.GND' }));
  assert.deepEqual([on('5V'), on('3V3')], [['danger: U2 is on 5 V, and U1 takes 3.3 V. Put U2 on 3.3 V.'], []]);
  // The switch of an encoder, which some boards hold up to their supply.
  assert.deepEqual(found(circuit([ESP, ic('U2', 'KY-040')], { V: 'U1.5V, U2.+', O: 'U2.SW, U1.GPIO18', G: 'U1.GND, U2.GND' })), ['danger: U2 on 5 V can send U1 too much. Keep its outputs at 3.3 V or less.']);
});

test('3.3 V signals where guides want more, or none says that they are enough', () => {
  const some = (ref: string) => `warning: Some guides want more than the 3.3 V that U1 sends to ${ref}. Test it first.`;
  const on = (board: Part, part: string, supply: string, ground: string, input: string, v: string) => found(circuit([board, ic('U2', part)], { V: `U1.${v}, U2.${supply}`, I: `U2.${input}, U1.${board === ESP ? 'GPIO18' : 'D7'}`, G: `U1.GND, U2.${ground}` })).filter((m) => /Test it first/.test(m));
  assert.deepEqual(on(ESP, 'RELAY-MODULE', 'VCC', 'GND', 'IN', '5V'), [some('U2')]);
  assert.deepEqual(on(ESP, 'ULN2003-BOARD', '+', '-', 'IN1', '5V'), [some('U2')]);
  assert.deepEqual(on(ESP, 'WS2812-STRIP', '+5V', 'GND', 'DIN', '5V'), [some('U2')]);
  assert.deepEqual(on(ESP, 'MAX7219-MATRIX', 'VCC', 'GND', 'DIN', '5V'), ['warning: No guide says if the 3.3 V of U1 is enough for U2. Test it first.']);
  for (const part of ['RELAY-MODULE', 'MAX7219-MATRIX']) assert.deepEqual(on(UNO, part, 'VCC', 'GND', part === 'RELAY-MODULE' ? 'IN' : 'DIN', '5V'), [], part);
  // An L298N is said so once, for its four inputs.
  const c = circuit([ESP, ic('U2', 'L298N')], { V: 'U2.+12V', G: 'U1.GND, U2.GND', A: 'U2.IN1, U1.GPIO18', B: 'U2.IN2, U1.GPIO19' }, { V: 9 });
  assert.deepEqual(found(c).filter((m) => /Test it/.test(m)), [some('U2')]);
});

test('a data pin that goes both ways, or an input, does nothing on a pin that can only read', () => {
  const on = (part: string, nets: Record<string, string>) => found(circuit([ESP, ic('U2', part)], { G: 'U1.GND, U2.GND', ...nets }));
  const dht = (pin?: string) => found(circuit([ESP, ic('U2', 'DHT11')], { V: 'U1.3V3, U2.+', G: 'U1.GND, U2.-', ...(pin ? { D: `U2.out, U1.${pin}` } : {}) }));
  assert.deepEqual([dht('GPIO18'), dht(), dht('GPIO34')], [[], ['warning: U2 pin out has no wire. Join it to a pin of your board.'], ['warning: U2 out is on U1 pin GPIO34, an input only. Move it to another pin.']]);
  assert.deepEqual(on('TM1637', { V: 'U1.3V3, U2.VCC', C: 'U2.CLK, U1.GPIO18', D: 'U2.DIO, U1.GPIO35' }), ['warning: U2 DIO is on U1 pin GPIO35, an input only. Move it to another pin.']);
  // A switch to ground there has no pull-up, unless a resistor does it.
  const stick = { V: 'U1.3V3, U2.+5V', X: 'U2.VRx, U1.GPIO32', Y: 'U2.VRy, U1.GPIO33' };
  assert.deepEqual(on('KY-023', { ...stick, S: 'U2.SW, U1.GPIO34' }), ['warning: U2 SW needs a pull-up, and U1 pin GPIO34 has none. Move it to another pin.']);
  assert.deepEqual(on('KY-023', { ...stick, S: 'U2.SW, U1.GPIO18' }), []);
});

// --- the parts of 25 December ---

test('an RFID reader: 5 V on its supply is a danger, and so are 5 V signals, told once and with what to use', () => {
  const c = loadFixture('rfid-arduino');
  const signals = 'danger: U2 takes 3.3 V signals and U1 sends 5 V. Use an ESP32 or a Pico.';
  assert.deepEqual([found(c), found(loadFixture('rfid-esp32'))], [[signals], []]);
  const five: Circuit = { ...c, nets: c.nets.map((n) => (n.name === '3V3' ? { ...n, pins: ['U1.5V', 'U2.3.3V'] } : n)) };
  assert.deepEqual(found(five), ['danger: U2 gets 5 V, more than any guide allows. Give it 3.3 V.', signals]);
});

test('an RGB LED needs a resistor for each colour, on a pin or on a supply', () => {
  const bare = (nets: Record<string, string>) => found(circuit([UNO, ic('U2', 'RGB-LED')], { G: 'U1.GND, U2.-', ...nets }));
  assert.ok(bare({ R: 'U2.R, U1.D3', GR: 'U2.G, U1.D5', B: 'U2.B, U1.D6' }).includes('warning: Put a resistor on U2 R, G and B, as some of these boards have none.'));
  assert.ok(bare({ R: 'U2.R, U1.5V' }).includes('warning: Put a resistor on U2 R, as some of these boards have none.'));
  for (const name of ['rgb-led-arduino', 'rgb-led-esp32']) assert.deepEqual(found(loadFixture(name)), [], name);
});

test('a relay module is for low voltage: one line says so, and mains on its terminals gets the warning there is', () => {
  const c = loadFixture('relay-arduino');
  assert.deepEqual(found(c), []);
  const notes = buildSteps(c, catalog, placeCircuit(c, catalog)).find((s) => s.title.startsWith('Place U2'))!.notes;
  assert.equal(notes.filter((n) => /mains/.test(n)).length, 1);
  assert.ok(notes.includes('Use it for low voltage only, never for mains.'));
  const load = (change: Partial<Circuit>, rename = 'LOAD') => electricalChecks({ ...c, ...change, nets: c.nets.map((n) => (n.name === 'LOAD' ? { name: rename, pins: ['U2.COM'] } : n)) }, catalog).filter((x) => x.code === 'MAINS' || x.code === 'HIGH_VOLTAGE');
  for (const found of [load({ supplies: [{ net: 'LOAD', volts: 230 }] }), load({}, '230VAC'), load({}, 'L'), load({}, 'Live'), load({}, 'N'), load({ terminals: [{ name: 'L', pin: 'U2.COM' }] }), load({ terminals: [{ name: 'Neutral', pin: 'U2.NC' }] })]) {
    assert.deepEqual(found.map((x) => x.severity), ['danger']);
    assert.match(found[0].message, /can kill|can hurt you/);
  }
  assert.deepEqual([load({}), load({ supplies: [{ net: 'LOAD', volts: 12 }] })], [[], []]);
  // What turns it on is never said.
  const e = catalog.entry('RELAY-MODULE')!;
  assert.doesNotMatch([e.note, e.module!.does, ...e.module!.tell!].join(' '), /\b(low|high)\b(?! voltage)/i);
});

test('nothing said of the buzzer goes by which kind it is, and nothing of the switches by what they send', () => {
  const said = (id: string) => { const e = catalog.entry(id)!; return [e.note, e.module!.does, ...(e.module!.tell ?? [])].join(' '); };
  assert.doesNotMatch(said('BUZZER-MODULE'), /active|passive/i);
  for (const id of ['SW-420', 'KY-020', 'FC-51', 'IR-RECEIVER', 'KY-004', 'KY-010', 'KY-018', 'KY-025', 'KY-028', 'KY-036', 'MQ-2', 'SOIL-CAPACITIVE']) assert.doesNotMatch(said(id), /\b(high|low)\b/i, id);
});

test('the modules with a pin that has no label: which they are, how that pin is told, and one switch for all', () => {
  const blank = (c: { entries(): CatalogEntry[] }) => c.entries().filter((e) => e.module?.blank).map((e) => e.id).sort();
  assert.equal(SHOW_BLANK_PINS, true);
  assert.deepEqual([blank(catalog), blank(createCatalog(files, { minReviews: 2, blankPins: false }))], [['DS18B20', 'IR-RECEIVER', 'KY-004', 'KY-010', 'KY-018', 'KY-020', 'KY-021'], []]);
  const without = createCatalog(files, { minReviews: 2, blankPins: false });
  assert.ok(validateCircuit(loadFixture('tilt-arduino'), without).length > 0);
  for (const [id, name] of [['IR-RECEIVER', 'ir-receiver-arduino'], ['KY-020', 'tilt-arduino'], ['KY-004', 'button-module-arduino'], ['KY-010', 'photo-interrupter-arduino'], ['KY-018', 'photoresistor-module-esp32'], ['KY-021', 'mini-reed-arduino'], ['DS18B20', 'ds18b20-module-arduino']]) {
    const e = catalog.entry(id)!;
    assert.deepEqual(e.module!.sets.map((s) => Object.entries(s.labels).filter(([, l]) => l === NO_LABEL)), [[['VCC', NO_LABEL]]], id);
    const c = loadFixture(name);
    const steps = buildSteps(c, catalog, placeCircuit(c, catalog));
    // Told once.
    assert.equal(steps.flatMap((s) => s.notes ?? []).filter((n) => n === 'The pin with no label is the supply.').length, 1, id);
    assert.equal(steps.find((s) => s.title === 'Wire U2 pin with no label')!.at[0], 'U2 pin with no label');
    assert.deepEqual(found({ ...c, nets: c.nets.filter((n) => !n.pins.includes('U2.VCC')) }), ['warning: U2 pin with no label has no wire. Join it to the supply.']);
    const [ask] = askLabels(giveLabels(c, 'U2'), catalog);
    assert.deepEqual(ask.sets, [{ id: 's-blank-minus', labels: 'S - and one blank' }]);
    assert.deepEqual(supplyIssues(giveLabels(c, 'U2', 'other'), catalog).map((i) => i.message), ["We can't wire U2 safely yet. Its labels are not ones we know."]);
  }
});

test('the pin with the symbol for ground is told by that', () => {
  const c = loadFixture('vibration-arduino');
  const steps = buildSteps(c, catalog, placeCircuit(c, catalog));
  assert.equal(steps.find((s) => s.title === 'Wire U2 pin with the ground symbol')!.at[0], 'U2 pin with the ground symbol');
  assert.ok(steps.find((s) => s.checklist)!.checklist!.includes('On U2, VCC goes to + and the pin with the ground symbol to -.'));
  assert.ok(steps.at(-1)!.finish!.checks.some((x) => x.text === 'U2: VCC wire on +, the pin with the ground symbol on -.'));
});

test('what Connect wires for each of these has none of these dangers, on any board', () => {
  for (const board of ['ARDUINO-UNO', 'ARDUINO-NANO', 'ESP32-DEVKITC', 'RPI-PICO']) {
    for (const e of modules.filter((x) => x.reviews.length > 1)) {
      const r = connect({ board, parts: [{ part: e.id, ref: 'X1' }], answers: { X1: asksLabels(e) ? { labels: e.module!.sets[0].id } : {} } }, catalog);
      const said = r.circuit.nets.length ? electricalChecks(r.circuit, catalog) : [];
      // Guides that disagree on 3.3 V, for a signal or for an LCD, or on one servo at the 5 V pin, are all that is left to say.
      assert.deepEqual(said.filter((x) => !(x.code === 'OWN_SUPPLY' && e.id === 'SG90') && x.code !== 'MODULE_SIGNAL_LOW' && x.code !== 'MODULE_SUPPLY_LOW').map((x) => x.message), [], `${board} ${e.id}`);
    }
  }
});
