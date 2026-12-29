// Connect: a board and modules in, a circuit out. What each pin of a board can do is written out here by hand
// from the two readings, apart from the catalog.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { askLabels } from '../src/ask-labels.ts';
import { canWire, CatalogError, checkEntry, createCatalog } from '../src/catalog.ts';
import type { CatalogEntry, PinCan } from '../src/catalog.ts';
import { electricalChecks } from '../src/checks.ts';
import { CIRCUIT_FORMAT } from '../src/circuit.ts';
import { freePins, rearrange } from '../src/connect.ts';
import type { Circuit } from '../src/circuit.ts';
import type { ConnectAsk, ConnectCode, ConnectResult } from '../src/connect.ts';
import { placeCircuit } from '../src/place.ts';
import { fromShareCode, toShareCode } from '../src/share.ts';
import { buildSteps } from '../src/steps.ts';
import { asked, BOARDS, builds, catalog, connect, holds, isWired, MODULES, OTHER_LABELS, pinBlock, setsOf, short, wiresOf } from './connected.ts';
import { loadCatalogEntries } from './helpers.ts';

const messages = (r: ConnectResult) => r.problems.map((p) => p.message);
const codes = (r: ConnectResult) => r.problems.map((p) => p.code);
const answered = (board: string, ...parts: string[]) => asked(board, parts);
const go = (board: string, ...parts: string[]) => connect(answered(board, ...parts), catalog);
const at = (r: ConnectResult, pin: string) => wiresOf(r).get(pin)?.replace(/^U1\./, '');

// --- the boards ---

const range = (prefix: string, ...of: (number | [number, number])[]): string[] => of.flatMap((x) => (typeof x === 'number' ? [x] : Array.from({ length: x[1] - x[0] + 1 }, (_, i) => x[0] + i))).map((n) => `${prefix}${n}`);
const able = (board: string, c: PinCan, free = true) => catalog.entry(board)!.pins.filter((p) => p.can?.includes(c) && (!free || !p.avoid)).map((p) => p.name).sort();
const avoided = (board: string) => Object.fromEntries(catalog.entry(board)!.pins.flatMap((p) => (p.avoid ? [[p.name, p.avoid]] : [])));

test('what the pins of the Uno and the Nano can do is what both readings give', () => {
  for (const board of ['ARDUINO-UNO', 'ARDUINO-NANO']) {
    assert.deepEqual(able(board, 'pwm'), range('D', 3, 5, 6, 9, 10, 11).sort(), board);
    assert.deepEqual(able(board, 'interrupt'), ['D2', 'D3'], board);
    assert.deepEqual(able(board, 'analog'), range('A', [0, 5]), board);
    assert.deepEqual(able(board, 'digital'), [...range('D', [2, 13]), ...range('A', [0, 5])].sort(), board);
    assert.deepEqual([able(board, 'sda'), able(board, 'scl'), able(board, 'rx'), able(board, 'tx')], [['A4'], ['A5'], [], []], board);
    const { i2c, servo, serial } = catalog.entry(board)!.connect!;
    assert.deepEqual([i2c.data, i2c.clock, i2c.how, servo.on, servo.stopsPwm, serial.how, serial.most], ['A4', 'A5', 'fixed', 'digital', ['D9', 'D10'], 'software', 1], board);
    assert.equal(catalog.entry(board)!.pins.find((p) => p.name === '3V3')!.maxMilliamps, 50, board);
  }
  assert.deepEqual(avoided('ARDUINO-UNO'), { D0: 'usb-serial', D1: 'usb-serial', SDA: 'twin', SCL: 'twin' });
  assert.deepEqual(avoided('ARDUINO-NANO'), { D0: 'usb-serial', D1: 'usb-serial', A6: 'disputed', A7: 'disputed' });
});

test('and those of the ESP32 boards and the Pico', () => {
  const out = range('GPIO', 4, 13, 14, 18, 19, 21, 22, 23, 25, 26, 27, 32, 33).sort();
  for (const board of ['ESP32-DEVKITC', 'ESP32-DEVKIT-V1']) {
    for (const c of ['digital', 'pwm', 'sda', 'scl', 'rx', 'tx'] as const) assert.deepEqual(able(board, c), out, `${board} ${c}`);
    // The first converter works with Wi-Fi on, the second doesn't.
    assert.deepEqual(able(board, 'analog'), range('GPIO', [32, 36], 39), board);
    assert.deepEqual(able(board, 'analog-no-wifi'), range('GPIO', 4, 13, 14, 25, 26, 27).sort(), board);
    assert.deepEqual(able(board, 'digital-in'), range('GPIO', 34, 35, 36, 39), board);
    const { i2c } = catalog.entry(board)!.connect!;
    assert.deepEqual([i2c.data, i2c.clock, i2c.how], ['GPIO21', 'GPIO22', 'usual'], board);
  }
  const shared = { ...Object.fromEntries(range('GPIO', 2, 5, 12, 15).map((n) => [n, 'boot'])), GPIO1: 'usb-serial', GPIO3: 'usb-serial', GPIO16: 'disputed', GPIO17: 'disputed' };
  assert.deepEqual(avoided('ESP32-DEVKIT-V1'), shared);
  assert.deepEqual(avoided('ESP32-DEVKITC'), { ...shared, GPIO0: 'boot', ...Object.fromEntries(range('GPIO', [6, 11]).map((n) => [n, 'flash'])) });

  const pico = 'RPI-PICO';
  const all = range('GP', [0, 22], 26, 27, 28).sort();
  assert.deepEqual([able(pico, 'digital'), able(pico, 'pwm'), able(pico, 'interrupt')], [all, all, all]);
  assert.deepEqual(able(pico, 'analog'), ['GP26', 'GP27', 'GP28']);
  assert.deepEqual(avoided(pico), {});
  const pin = (name: string) => catalog.entry(pico)!.pins.find((p) => p.name === name)!;
  // Two pins 16 apart carry one signal, and what the Pico's own pinout leaves out is left out.
  for (let n = 0; n <= 28; n++) if (pin(`GP${n}`)) assert.equal(pin(`GP${n}`).pwmOut, `${Math.floor((n % 16) / 2)}${n % 2 ? 'B' : 'A'}`);
  assert.deepEqual([able(pico, 'tx'), able(pico, 'rx')], [range('GP', 0, 4, 8, 12, 16).sort(), range('GP', 1, 5, 9, 13, 17).sort()]);
  assert.ok(!pin('GP28').can!.includes('sda') && !pin('GP22').can!.includes('sda') && pin('GP6').bus === 1 && pin('GP4').bus === 0);
});

test('every capability says where it was read, and each board that it was read twice', () => {
  for (const board of BOARDS) {
    const e = catalog.entry(board)!;
    for (const p of e.pins.filter((x) => x.can || x.avoid)) assert.ok(p.canFrom!.length, `${board} ${p.name}`);
    assert.ok(e.reviews.some((r) => r.date === '2026-12-25' && /was read twice/.test(r.method)), board);
    // All that may be handed out is in the order it is handed out in.
    const { digital, analog } = e.connect!;
    assert.deepEqual([...digital].sort(), able(board, 'digital'), board);
    assert.deepEqual([...analog].sort(), able(board, 'analog'), board);
  }
});

test("a board or a module whose pins say what they can't is refused", () => {
  const file = (id: string) => structuredClone((loadCatalogEntries() as CatalogEntry[]).find((e) => e.id === id)!);
  const refused = (id: string, change: (e: CatalogEntry, pin: (name: string) => CatalogEntry['pins'][number]) => void, why: RegExp) => {
    const e = file(id);
    change(e, (name) => e.pins.find((p) => p.name === name)!);
    assert.throws(() => checkEntry(e), (x: unknown) => x instanceof CatalogError && why.test(x.message), String(why));
  };
  refused('ARDUINO-UNO', (_, pin) => (pin('D3').can = ['fly' as PinCan]), /unknown thing it can do/);
  refused('ARDUINO-UNO', (_, pin) => delete pin('D3').canFrom, /what pin D3 can do needs where it was read/);
  refused('ARDUINO-UNO', (_, pin) => (pin('D3').canFrom = ['hearsay 3']), /needs where it was read/);
  refused('ARDUINO-UNO', (_, pin) => (pin('D3').avoid = 'odd' as never), /unknown reason/);
  refused('ARDUINO-UNO', (e) => e.connect!.digital.push('D0'), /only pins that may be used so/);
  refused('ARDUINO-UNO', (e) => (e.connect!.analog = ['D3']), /only pins that may be used so/);
  refused('ARDUINO-UNO', (e) => (e.connect!.i2c.data = 'A3'), /data and clock pins/);
  refused('ARDUINO-UNO', (e) => delete e.connect, /only a controller that says what it gives/);
  refused('ARDUINO-UNO', (_, pin) => Object.assign(pin('GND'), { can: ['digital'], canFrom: ['pinout 3'] }), /no signal pin/);
  refused('ESP32-DEVKITC', (_, pin) => pin('GPIO34').can!.push('pwm'), /an input/);
  refused('RPI-PICO', (_, pin) => (pin('GP22').bus = 1), /a bus it can't use/);
  refused('HC-SR04', (_, pin) => (pin('Trig').needs = 'analog'), /can't need that/);
  refused('HC-SR04', (_, pin) => (pin('Trig').prefers = 'interrupt'), /prefers an interrupt/);
  refused('HC-SR04', (_, pin) => (pin('Trig').divider = ['1k', '2k']), /a divider is two resistors/);
  refused('HC-SR04', (e) => (e.module!.connect = [['VCC']]), /signals of it/);
  refused('HC-SR04', (e) => delete e.module!.connect, /signals of it/);
  refused('HC-SR04', (e) => delete e.source.needsReference, /needsReference/);
  refused('HC-SR04', (e) => (e.module!.feed = 3.3), /one it takes/);
  refused('LCD1602-I2C', (e) => (e.module!.addresses = ['39']), /written as 0x3C/);
  refused('HC-SR04', (e) => (e.module!.addresses = ['0x3C']), /data and a clock pin/);
});

test('every signal of a module that is wired says what it needs, and the rest may stay open', () => {
  for (const id of MODULES) {
    const e = catalog.entry(id)!;
    for (const p of e.pins.filter((x) => ['input', 'output', 'input-output'].includes(x.type) && !x.needs && !x.i2c)) {
      assert.ok(p.optional || (p.type === 'output' && p.end), `${id} ${p.name}`);
    }
  }
  // Both are outputs: only the readings tell which is which.
  const kinds = (id: string) => Object.fromEntries(catalog.entry(id)!.pins.filter((p) => p.needs).map((p) => [p.name, p.needs]));
  assert.deepEqual(kinds('KY-026'), { AO: 'analog', DO: 'digital-in' });
  assert.deepEqual(kinds('KY-023'), { VRx: 'analog', VRy: 'analog', SW: 'digital-in' });
  assert.deepEqual(kinds('HC-05'), { RXD: 'tx', TXD: 'rx' });
  assert.deepEqual(kinds('TM1637'), { CLK: 'digital-out', DIO: 'digital' });
});

// --- one module on a board ---

const WORDS: Partial<Record<ConnectCode, string>> = { NO_SUPPLY: 'no 5 V pin', TOO_MANY_VOLTS: 'too many volts', NO_DRIVER: 'needs a driver', NOT_YET: 'not yet' };

test('every module and robotics part on every board, with every set of labels', (t) => {
  const table = [`${'module'.padEnd(16)}${BOARDS.map((b) => b.replace('ARDUINO-', '').padEnd(17)).join('')}`];
  const count = new Map<string, number>();
  for (const id of MODULES) {
    const row = BOARDS.map((board) => {
      const ends = setsOf(id).map((set) => {
        const what = `${board}: ${id} ${set ?? ''}`;
        const ask = asked(board, [id], [set]);
        const r = connect(ask, catalog);
        holds(ask, r, what);
        assert.deepEqual(r.questions.filter((q) => !('optional' in q)), [], what);
        if (isWired(r)) builds(r, what);
        // One output that is left free is no reason not to wire the rest.
        const free = r.problems.every((p) => p.code === 'LEFT_FREE');
        assert.equal(isWired(r), free, what);
        return !free ? WORDS[r.problems[0].code] ?? r.problems[0].code : 'connected';
      });
      assert.equal(new Set(ends).size, 1, `${board} ${id}: ${ends.join()}`);
      count.set(ends[0], (count.get(ends[0]) ?? 0) + 1);
      return ends[0];
    });
    table.push(`${id.padEnd(16)}${row.map((x) => x.padEnd(17)).join('')}`);
  }
  for (const line of table) t.diagnostic(line);
  assert.deepEqual(Object.fromEntries(count), { connected: 215, 'needs a driver': 10, 'no 5 V pin': 9, 'too many volts': 6 });
});

test('the voltage each gets: what it takes, and never more on a pin of the board than that takes', () => {
  const feeds = (board: string, id: string, pin: string) => at(go(board, id), `U2.${pin}`);
  assert.deepEqual(BOARDS.map((b) => feeds(b, 'KY-026', '+')), ['5V', '5V', '3V3', '3V3', '3V3']);
  assert.deepEqual(BOARDS.map((b) => feeds(b, 'HC-SR501', 'VCC')), ['5V', '5V', '5V', undefined, 'VBUS']);
  // What shares SDA and SCL runs from the voltage they all take.
  assert.deepEqual(BOARDS.map((b) => feeds(b, 'OLED-SSD1306', 'VCC')), BOARDS.map(() => '3V3'));
  assert.deepEqual(BOARDS.map((b) => feeds(b, 'LCD1602-I2C', 'VCC')), ['5V', '5V', '3V3', '3V3', '3V3']);
  assert.deepEqual(messages(go('ESP32-DEVKIT-V1', 'HC-SR04')), ['The HC-SR04 needs 5 V. This board has no steady 5 V pin.']);
  assert.deepEqual(messages(go('RPI-PICO', 'SPEED-SENSOR')), ['The speed sensor needs 5 V, and what it sends back may be too much for this board.']);
});

test('a board is said to have no steady 5 V pin only where none of its pins is said to give 5 V', () => {
  let refused = 0;
  for (const board of BOARDS) {
    const gives = catalog.entry(board)!.pins.some((p) => p.volts === 5);
    for (const id of MODULES) {
      for (const p of go(board, id).problems.filter((x) => x.code === 'NO_SUPPLY')) {
        refused++;
        assert.match(p.message, /^The [\w -]+ needs [\d.]+( to [\d.]+)? V\. This board has no steady 5 V pin\.$/, `${board} ${id}`);
        assert.equal(gives, false, `${board} ${id}`);
        short(p.message, 90);
      }
    }
  }
  assert.equal(refused, 9);
  // It has a VIN, which USB feeds, but no guide gives that a voltage.
  assert.equal(catalog.entry('ESP32-DEVKIT-V1')!.pins.find((p) => p.name === 'VIN')!.volts, undefined);
});

test('an LCD on 3.3 V may stay blank, which is said, and not on 5 V', () => {
  const found = (board: string, ...parts: string[]) => electricalChecks(go(board, ...parts).circuit, catalog).map((x) => [x.severity, x.message]);
  const blank = ['warning', 'The LCD 1602 gets 3.3 V. Some of these screens stay blank at 3.3 V.'];
  assert.deepEqual(BOARDS.map((b) => found(b, 'LCD1602-I2C')), [[], [], [blank], [blank], [blank]]);
  assert.deepEqual(found('ESP32-DEVKITC', 'OLED-SSD1306'), []);
  short(blank[1], 90);
});

test('two resistors go in where a reading has a divider: at Echo on a 3.3 V board, at RXD on a 5 V one', () => {
  const echo = go('ESP32-DEVKITC', 'HC-SR04');
  assert.deepEqual(echo.added, [{ ref: 'R1', kind: 'resistor', value: '1k' }, { ref: 'R2', kind: 'resistor', value: '2k' }]);
  const row = echo.wires[0].rows.find((r) => r.pin === 'Echo')!;
  assert.deepEqual([row.at, row.by], ['26', ['R1', 'R2']]);
  const net = (r: ConnectResult, pin: string) => r.circuit.nets.find((n) => n.pins.includes(pin))!.pins;
  assert.deepEqual([net(echo, 'U2.Echo'), net(echo, 'U1.GPIO26')], [['U2.Echo', 'R1.1'], ['R1.2', 'R2.1', 'U1.GPIO26']]);
  assert.ok(net(echo, 'U2.GND').includes('R2.2'));
  assert.ok(echo.reasons.some((x) => x.pin === 'U2.Echo' && x.text === 'The 1 kΩ resistor and the 2 kΩ resistor bring 5 V down to 3.3 V.'));
  assert.deepEqual(go('ARDUINO-UNO', 'HC-SR04').added, []);
  const rxd = go('ARDUINO-UNO', 'HC-05');
  assert.deepEqual([net(rxd, 'U1.D7'), net(rxd, 'U2.RXD')], [['U1.D7', 'R1.1'], ['R1.2', 'R2.1', 'U2.RXD']]);
  assert.deepEqual(go('ESP32-DEVKITC', 'HC-05').added, []);
});

test('one resistor goes in for each colour of an RGB LED, and a strip gets a supply of its own', () => {
  for (const board of BOARDS) {
    const rgb = go(board, 'RGB-LED');
    assert.deepEqual(rgb.added.map((p) => p.value), ['330', '330', '330'], board);
    assert.deepEqual(rgb.wires[0].rows.filter((r) => r.is === 'signal').map((r) => r.by), [['R1'], ['R2'], ['R3']], board);
    const strip = go(board, 'WS2812-STRIP');
    assert.deepEqual([strip.circuit.supplies, strip.wires[0].rows.find((r) => r.is === 'supply')!.at], [[{ net: 'VM', volts: 5 }, { net: 'GND', volts: 0 }], '5 V supply'], board);
    assert.ok(strip.reasons.some((x) => x.text === 'A long strip needs its own 5 V supply.'));
  }
});

test('an RFID reader goes on the SPI pins of a 3.3 V board, and is refused on a 5 V one', () => {
  const rows = (board: string) => go(board, 'RC522').wires[0].rows.map((r) => `${r.label} -> ${r.at}`);
  const esp = ['3.3V -> 3V3', 'GND -> GND', 'SDA -> 27', 'SCK -> 18', 'MOSI -> 23', 'MISO -> 19', 'RST -> 26'];
  assert.deepEqual(rows('ESP32-DEVKITC'), esp);
  assert.deepEqual(rows('ESP32-DEVKIT-V1'), esp.map((x) => x.replace(/ (\d+)$/, ' D$1')));
  assert.deepEqual(rows('RPI-PICO'), ['3.3V -> 3V3', 'GND -> GND', 'SDA -> GP2', 'SCK -> GP18', 'MOSI -> GP19', 'MISO -> GP16', 'RST -> GP3']);
  const r = go('ESP32-DEVKITC', 'RC522', 'OLED-SSD1306');
  assert.ok(r.reasons.some((x) => x.pin === 'U2.SCK' && x.text === 'Pin 18 is the usual SCK pin of this board.'));
  assert.deepEqual(electricalChecks(r.circuit, catalog), []);
  // Its SDA is no SDA of the board, so the program never has it by that name alone.
  assert.equal(pinBlock(r), ['const int RFID_READER_SDA_PIN = 27;', 'const int SCK_PIN = 18;', 'const int MOSI_PIN = 23;', 'const int MISO_PIN = 19;', 'const int RST_PIN = 26;', '// SDA is pin 21, SCL is pin 22'].join('\n'));
  for (const board of ['ARDUINO-UNO', 'ARDUINO-NANO']) {
    const five = go(board, 'RC522', 'KY-020');
    assert.deepEqual([messages(five), five.wires.map((g) => g.rows.length)], [[`The RFID reader takes 3.3 V signals and the ${board.endsWith('UNO') ? 'Uno' : 'Nano'} sends 5 V. Use an ESP32 or a Pico.`], [0, 3]], board);
  }
  // Check says the same of the same wiring.
  const drawn: Circuit = { ...go('ARDUINO-UNO', 'KY-020').circuit, parts: [{ ref: 'U1', kind: 'ic', part: 'ARDUINO-UNO' }, { ref: 'U2', kind: 'ic', part: 'RC522' }], nets: [{ name: 'U2_SDA', pins: ['U1.D10', 'U2.SDA'] }] };
  assert.deepEqual(electricalChecks(drawn, catalog).slice(0, 1).map((x) => [x.severity, x.message]), [['danger', messages(go('ARDUINO-UNO', 'RC522'))[0]]]);
  // One reader has those pins.
  assert.deepEqual(messages(go('RPI-PICO', 'RC522', 'RC522')), ['No free SPI pin on this board for RFID reader 2.']);
  // They are handed out late, so that a reader finds them free after any other module.
  for (const board of BOARDS.slice(2)) for (const id of MODULES.filter((x) => x !== 'RC522')) assert.ok(!messages(go(board, id, 'RC522')).some((m) => /SPI/.test(m)), `${board} ${id}`);
});

test('one micro servo runs from the 5 V pin where two sources let it, or from a battery if the student says so', () => {
  const ask = answered('ARDUINO-UNO', 'SG90');
  const says = (power: string): ConnectAsk => ({ ...ask, answers: { M1: { ...ask.answers!.M1, jumpers: { power } } } });
  const r = connect(ask, catalog);
  assert.deepEqual([at(r, 'M1.VCC'), r.added, r.problems], ['5V', [], []]);
  const question = { ref: 'M1', name: 'Micro servo', jumper: 'power', printed: 'power', ask: 'What does the micro servo run from?', places: [{ id: 'board', says: '5V pin' }, { id: 'battery', says: 'Battery' }], optional: true };
  assert.deepEqual(r.questions, [{ ...question, picked: 'board' }]);
  assert.ok(r.reasons.some((x) => x.pin === 'M1.VCC' && x.text === 'One small servo may run from 5V. Use a battery for more.'));
  assert.deepEqual(electricalChecks(r.circuit, catalog).map((x) => [x.severity, x.code]), [['warning', 'OWN_SUPPLY']]);
  assert.equal(electricalChecks(r.circuit, catalog)[0].message, 'If the Uno resets when the micro servo moves, use a battery.');
  assert.equal(electricalChecks(go('RPI-PICO', 'SG90').circuit, catalog)[0].message, 'If the Pico resets when the micro servo moves, use a battery.');
  // The answer is in the wires, not in the circuit, and stays there to be changed.
  assert.deepEqual([connect(says('board'), catalog).circuit, connect(says('board'), catalog).questions], [r.circuit, [{ ...question, picked: 'board', answered: true }]]);
  const battery = connect(says('battery'), catalog);
  assert.deepEqual([at(battery, 'M1.VCC'), battery.added, battery.questions, battery.circuit.parts[1]], ['BT1.+', [{ ref: 'BT1', kind: 'battery', value: '6V' }], [{ ...question, picked: 'battery', answered: true }], { ref: 'M1', kind: 'ic', part: 'SG90', labels: 'brown-red-orange' }]);
  assert.ok(battery.reasons.some((x) => x.pin === 'M1.VCC' && x.text === 'You picked a battery for it.'));
  builds(battery, 'battery');
  assert.equal(at(go('RPI-PICO', 'SG90'), 'M1.VCC'), 'VBUS');
  // On no other board, with no other servo, motor or driver, nor beside what draws much: whatever was said.
  const never = [['ARDUINO-NANO', 'SG90'], ['ESP32-DEVKITC', 'SG90'], ['ESP32-DEVKIT-V1', 'SG90'], ...[['SG90'], ['L9110S'], ['TT-MOTOR'], ['ULN2003-BOARD'], ['28BYJ-48'], ['PCA9685'], ['MAX7219-MATRIX'], ['RELAY-MODULE', 'TM1637']].map((x) => ['ARDUINO-UNO', 'SG90', ...x])];
  for (const [board, ...parts] of never) {
    const a = answered(board, ...parts);
    for (const jumpers of [undefined, { power: 'board' }]) {
      const s = connect({ ...a, answers: { ...a.answers, M1: { ...a.answers!.M1, ...(jumpers ? { jumpers } : {}) } } }, catalog);
      assert.equal(at(s, 'M1.VCC'), 'BT1.+', `${board} ${parts}`);
      // What the student said is not passed over: it is still there, with why it can't be.
      const [q, ...more] = s.questions;
      if (!jumpers || board !== 'ARDUINO-UNO') assert.equal(q, undefined);
      else {
        assert.ok(q && !more.length && 'jumper' in q && q.picked === 'battery' && !q.answered && q.forced, `${parts}`);
        short(q.forced, 80);
      }
    }
  }
  // Beside one or two sensors, or one relay. A module no guide gives a current for counts as 30 mA, and all of them
  // together stay under 90.
  for (const beside of [['RELAY-MODULE'], ['HC-SR04'], ['LCD1602-I2C'], ['HC-SR04', 'DHT11'], ['OLED-SSD1306', 'HC-SR501'], ['HC-06', 'HC-SR04'], ['HC-SR04', 'WS2812-STRIP'], ['HC-SR04', 'DHT11', 'RC522']]) assert.equal(at(go('ARDUINO-UNO', 'SG90', ...beside), 'M1.VCC'), '5V', beside.join());
  for (const beside of [['HC-SR04', 'DHT11', 'KY-026'], ['RELAY-MODULE', 'HC-SR04'], ['TM1637', 'DHT11'], ['MQ-2'], ['RELAY-MODULE', 'HC-05', 'LCD1602-I2C', 'HC-SR04', 'RGB-LED', 'IR-RECEIVER', 'KY-037']]) assert.equal(at(go('ARDUINO-UNO', 'SG90', ...beside), 'M1.VCC'), 'BT1.+', beside.join());
  // One that is on a battery stays there, also once it is the only one again.
  const two = connect(answered('ARDUINO-UNO', 'SG90', 'SG90'), catalog);
  const left = connect({ ...ask, kept: two.kept }, catalog);
  assert.deepEqual([at(left, 'M1.VCC'), left.notices, left.questions], ['BT1.+', [], [{ ...question, picked: 'battery' }]]);
  assert.ok(left.reasons.some((x) => x.text === 'It stays on the battery it had.'));
});

test('a servo that is built on the 5 V pin moves to a battery only with a word, and so back', () => {
  const RAILS = 'The rails changed. Take the old wires off first.';
  const told = (r: ConnectResult) => r.notices.map((n) => n.message);
  for (const [board, pin] of [['ARDUINO-UNO', '5V'], ['RPI-PICO', 'VBUS']]) for (const beside of [[], ['HC-SR04']]) {
    const ask = answered(board, 'SG90', ...beside);
    ask.answers = { ...ask.answers, M1: { ...ask.answers!.M1, jumpers: { power: 'board' } } };
    const one = connect(ask, catalog);
    assert.deepEqual([at(one, 'M1.VCC'), told(one)], [pin, []]);
    const more = (kept: ConnectResult['kept'], ...parts: string[]) => connect({ ...ask, parts: [...ask.parts, ...parts], kept }, catalog);
    // Before the new part has its own labels, too.
    const two = more(one.kept, 'SG90');
    assert.deepEqual([at(two, 'M1.VCC'), told(two)], ['BT1.+', ['Micro servo 1 now runs from the 6 V battery. Its red wire moves.', RAILS]]);
    for (const parts of [['TT-MOTOR'], ['L9110S'], ['L298N'], ['RELAY-MODULE', 'TM1637']]) assert.deepEqual(told(more(one.kept, ...parts)), ['The micro servo now runs from the 6 V battery. Its red wire moves.', RAILS], `${board} ${parts}`);
    // Nothing changes: nothing is said, also of a part that is asked about in between.
    assert.deepEqual(told(more(two.kept, 'SG90')), []);
    const asks = connect({ ...ask, answers: {}, kept: one.kept }, catalog);
    assert.deepEqual([told(asks), asks.kept.feeds!['M1.VCC']], [[], `U1.${pin}`]);
    assert.equal(told(connect({ ...ask, parts: [...ask.parts, 'SG90'], kept: asks.kept }, catalog)).length, 2);
    // The student's choice holds again once it can, with the same word.
    assert.deepEqual([at(connect({ ...ask, kept: two.kept }, catalog), 'M1.VCC'), told(connect({ ...ask, kept: two.kept }, catalog))], [pin, [`The micro servo now runs from the ${pin} pin. Its red wire moves.`, RAILS]]);
    // And when all is looked at anew.
    assert.deepEqual(told(rearrange({ ...ask, parts: [...ask.parts, 'SG90'], kept: one.kept }, catalog)), told(two));
  }
  // The rails alone: a motor's battery takes the one the sensor's 5 V was on.
  const sensor = go('ARDUINO-UNO', 'HC-SR04');
  assert.deepEqual(told(connect({ ...answered('ARDUINO-UNO', 'HC-SR04', 'L9110S'), kept: sensor.kept }, catalog)), [RAILS]);
  // What was kept before there was any of this, from 0.7.0.
  const { feeds: _, rails: __, ...old } = sensor.kept;
  assert.deepEqual(told(connect({ ...answered('ARDUINO-UNO', 'HC-SR04', 'L9110S'), kept: old }, catalog)), []);
});

// --- several ---

const SETS: Record<string, string[]> = {
  'a robot car': ['L9110S', 'TT-MOTOR', 'TT-MOTOR', 'HC-SR04', 'SG90'],
  'a car on an L298N': ['L298N', 'TT-MOTOR', 'TT-MOTOR', 'LINE-SENSOR', 'LINE-SENSOR', 'HC-05'],
  'five sensors and a display': ['DHT11', 'KY-026', 'FC-51', 'WATER-LEVEL', 'TTP223', 'OLED-SSD1306'],
  'an alarm': ['HC-SR501', 'KY-037', 'KY-040', 'LCD1602-I2C', 'HC-SR04'],
  'an arm': ['PCA9685', 'SG90', 'SG90', 'SG90', 'KY-023'],
  'a stepper and a clock': ['ULN2003-BOARD', '28BYJ-48', 'DS3231', 'TM1637'],
};
// The only problems there may be: this board has no pin that gives a steady 5 V, and modules without a known address.
const ALLOWED = new Set<ConnectCode>(['NO_SUPPLY', 'SAME_ADDRESS']);

test("larger sets connect on every board, all but what that board can't feed", () => {
  for (const [name, parts] of Object.entries(SETS)) {
    for (const board of BOARDS) {
      const what = `${name} on ${board}`;
      const ask = answered(board, ...parts);
      const r = connect(ask, catalog);
      holds(ask, r, what);
      builds(r, what);
      assert.deepEqual(codes(r).filter((c) => !ALLOWED.has(c)), [], `${what}: ${messages(r).join(' ')}`);
      assert.equal(codes(r).includes('NO_SUPPLY'), board === 'ESP32-DEVKIT-V1' && parts.some((p) => ['HC-SR04', 'HC-05', 'HC-SR501'].includes(p)), what);
    }
  }
});

test('several 3.3 V modules next to one on 5 V fit a breadboard: the 3.3 V has a rail then', () => {
  for (const board of ['ESP32-DEVKITC', 'RPI-PICO']) {
    const r = go(board, 'HC-SR04', 'KY-026', 'KY-040', 'TTP223', 'OLED-SSD1306');
    assert.deepEqual(codes(r), [], board);
    builds(r, board);
  }
});

test('a result opens from its link as it was', async () => {
  for (const parts of Object.values(SETS)) {
    const { circuit } = go('ARDUINO-UNO', ...parts);
    assert.deepEqual(await fromShareCode(await toShareCode(circuit), catalog), circuit);
  }
});

test('the wires for an Uno with an HC-SR04, a servo and a display, and the lines for a program', () => {
  const r = go('ARDUINO-UNO', 'HC-SR04', 'SG90', 'OLED-SSD1306');
  assert.deepEqual(r.wires.map((g) => [g.ref, g.name, g.rows.map((x) => `${x.label} -> ${x.at}`)]), [
    ['U2', 'HC-SR04', ['VCC -> 5V', 'GND -> GND', 'Trig -> 7', 'Echo -> 8']],
    ['M1', 'Micro servo', ['red -> 5V', 'brown -> GND', 'orange -> 9']],
    ['U3', 'OLED display', ['VCC -> 3.3V', 'GND -> GND', 'SCL -> A5', 'SDA -> A4']],
  ]);
  assert.deepEqual([r.problems, r.questions.map((q) => 'jumper' in q && q.optional)], [[], [true]]);
  assert.equal(pinBlock(r), 'const int TRIG_PIN = 7;\nconst int ECHO_PIN = 8;\nconst int SERVO_PIN = 9;\n// SDA is A4, SCL is A5');
  assert.ok(r.reasons.some((x) => x.pin === 'U3.SDA' && x.text === 'A4 is the SDA pin of this board.'));
  assert.ok(go('ESP32-DEVKITC', 'OLED-SSD1306').reasons.some((x) => x.text === 'Pin 21 is the usual SDA pin of this board.'));
});

test('it says how many female-to-male wires to get, as many as the list of parts of the build', () => {
  const inKit = (r: ConnectResult) => buildSteps(r.circuit, catalog, placeCircuit(r.circuit, catalog))[0].kit!.filter((k) => k.label === 'Female-to-male jumper wire').reduce((n, k) => n + k.count, 0);
  assert.equal(go('ARDUINO-UNO', 'HC-SR04').femaleWires, 4);
  assert.equal(go('ARDUINO-UNO', 'SG90').femaleWires, 0);
  assert.equal(go('ARDUINO-UNO', 'HC-SR04', 'OLED-SSD1306').femaleWires, 8);
  for (const parts of Object.values(SETS)) for (const board of BOARDS) {
    const r = go(board, ...parts);
    assert.equal(r.femaleWires, inKit(r), `${parts} on ${board}`);
  }
});

test('the lines for a program name each pin once, and as that board does', () => {
  assert.equal(pinBlock(go('ESP32-DEVKIT-V1', 'KY-026', 'TTP223', 'LINE-SENSOR')), ['const int FLAME_SENSOR_AO_PIN = 34;', 'const int FLAME_SENSOR_DO_PIN = 27;', 'const int IO_PIN = 26;', 'const int LINE_SENSOR_DO_PIN = 25;', 'const int LINE_SENSOR_AO_PIN = 35;'].join('\n'));
  assert.equal(pinBlock(go('RPI-PICO', 'WATER-LEVEL')), 'const int S_PIN = 26;');
  assert.equal(pinBlock(go('ARDUINO-UNO', 'WATER-LEVEL')), 'const int S_PIN = A0;');
  assert.match(pinBlock(go('ARDUINO-UNO', 'L9110S')), /^const int B_1A_PIN = 4;$|^const int A_1A_PIN = \d+;$/m);
  // A servo on a servo driver takes no pin of the board.
  assert.equal(pinBlock(go('ARDUINO-UNO', 'PCA9685', 'SG90')), '// SDA is A4, SCL is A5');
  assert.equal(pinBlock(connect({ parts: [] }, catalog)), '');
  for (const board of BOARDS) for (const id of MODULES) assert.ok(pinBlock(go(board, id, id)).split('\n').filter(Boolean).every((l) => /^(const int [A-Z_][A-Z0-9_]*_PIN = (A?\d+);|\/\/ SDA is .+, SCL is .+)$/.test(l)), `${board} ${id}`);
});

// --- motors and servos ---

test('motors, two servos and drivers run from a battery with its ground joined, never from the board', () => {
  const r = go('ARDUINO-UNO', 'L9110S', 'TT-MOTOR', 'TT-MOTOR', 'SG90', 'SG90');
  // One battery for all that take the same.
  assert.deepEqual(r.added, [{ ref: 'BT1', kind: 'battery', value: '6V' }]);
  const net = (pin: string) => r.circuit.nets.find((n) => n.pins.includes(pin))!.pins;
  assert.deepEqual(net('BT1.+'), ['BT1.+', 'U2.VCC', 'M3.VCC', 'M4.VCC']);
  assert.ok(['BT1.-', 'U2.GND', 'M3.GND', 'M4.GND'].every((p) => net('U1.GND').includes(p)));
  assert.deepEqual([at(r, 'M1.1'), at(r, 'M2.1')], ['U2.MOTOR A 1', 'U2.MOTOR B 1']);
  // An L298N keeps 2 V for itself and takes 7 V at the least.
  assert.deepEqual(go('ARDUINO-UNO', 'L298N', 'TT-MOTOR').added, [{ ref: 'BT1', kind: 'battery', value: '7.4V' }]);
  const stepper = go('ARDUINO-UNO', 'ULN2003-BOARD', '28BYJ-48');
  assert.deepEqual([stepper.added, stepper.circuit.supplies], [[], [{ net: 'VM', volts: 5 }, { net: 'GND', volts: 0 }]]);
});

test('an L298N with its 5 V jumper off gets 5 V from the board, where that has any', () => {
  const off = (board: string) => connect({ board, parts: ['L298N'], answers: { U2: { labels: 'plus12v-gnd-plus5v', jumpers: { '5v': 'off' } } } }, catalog);
  const r = off('ARDUINO-UNO');
  assert.deepEqual([at(r, 'U2.+5V'), at(r, 'U2.+12V'), r.problems], ['5V', 'BT1.+', []]);
  builds(r, 'jumper off');
  assert.deepEqual(messages(off('ESP32-DEVKIT-V1')), ['The L298N needs 5 V at +5V. This board has no steady 5 V pin.']);
});

test('a module is one we can wire just where Connect does not say that it is not yet', () => {
  const not = MODULES.filter((id) => !canWire(catalog.entry(id)!));
  assert.deepEqual(not, []);
  for (const id of MODULES) assert.equal(codes(go('ARDUINO-UNO', id)).includes('NOT_YET'), not.includes(id), id);
});

test('a motor without its driver is said, and one driver turns as many as it has terminals for', () => {
  assert.deepEqual(messages(go('ARDUINO-UNO', 'TT-MOTOR')), ['The DC motor needs a motor driver, such as an L9110S.']);
  assert.deepEqual(messages(go('ARDUINO-UNO', '28BYJ-48', 'L9110S')), ['The 28BYJ-48 needs its own driver board, such as a ULN2003.']);
  assert.deepEqual(messages(go('ARDUINO-UNO', 'L9110S', 'TT-MOTOR', 'TT-MOTOR', 'TT-MOTOR')), ['DC motor 3 needs a motor driver, such as an L9110S.']);
  // The wires for a motor that isn't there wait for it, on pins no other part gets.
  const one = go('ARDUINO-UNO', 'L298N', 'TT-MOTOR', 'HC-SR04');
  const two = go('ARDUINO-UNO', 'L298N', 'TT-MOTOR', 'HC-SR04', 'TT-MOTOR');
  assert.deepEqual([at(one, 'U2.IN3'), at(two, 'U2.IN3')], [undefined, 'D4']);
  for (const [pin, to] of wiresOf(one)) assert.equal(wiresOf(two).get(pin), to, pin);
});

test('servos go onto a servo driver that is there, and else on pins of the board', () => {
  const r = go('ARDUINO-UNO', 'PCA9685', 'SG90', 'SG90');
  assert.deepEqual([at(r, 'M1.PWM'), at(r, 'M2.PWM')], ['U2.0', 'U2.1']);
  assert.deepEqual([at(go('ARDUINO-UNO', 'SG90', 'SG90', 'SG90'), 'M1.PWM'), at(go('ARDUINO-UNO', 'SG90', 'SG90', 'SG90'), 'M3.PWM')], ['D9', 'D7']);
  // One wired before the driver came stays, unless the student asks for a new search.
  const before = answered('ARDUINO-UNO', 'SG90', 'PCA9685');
  assert.equal(at(connect(before, catalog), 'M1.PWM'), 'D9');
  assert.equal(at(rearrange(before, catalog), 'M1.PWM'), 'U2.0');
  // On a Pico no two of them are on pins that carry one signal.
  const many = go('RPI-PICO', ...Array.from({ length: 12 }, () => 'SG90'));
  const outs = many.wires.map((g) => catalog.entry('RPI-PICO')!.pins.find((p) => `U1.${p.name}` === g.rows.find((x) => x.is === 'signal')!.to)!.pwmOut);
  assert.equal(new Set(outs).size, outs.length);
});

// Made-up modules, for what none of the real ones asks for.
const dummy = (id: string, needs: Pick<CatalogEntry['pins'][number], 'needs' | 'prefers'>): unknown => {
  const e = structuredClone((loadCatalogEntries() as CatalogEntry[]).find((x) => x.id === 'FC-51')!) as CatalogEntry;
  const type = needs.needs === 'pwm' ? 'input' : 'output';
  return { ...e, id, partNumber: id, printedAs: undefined, pins: e.pins.map((p) => (p.name === 'OUT' ? { ...p, type, drive: undefined, ...(type === 'input' ? { maxVolts: 5 } : { gives: 3.3 }), ...needs } : p)), reviews: [1, 2].map(() => ({ by: 'claude', date: '2026-12-25', method: 'None: a test dummy.' })) };
};
const odd = createCatalog([...loadCatalogEntries(), dummy('TEST-FAN', { needs: 'pwm' }), dummy('TEST-WHEEL', { needs: 'digital-in', prefers: 'interrupt' })], { minReviews: 2 });

test("a servo and PWM keep out of each other's way on an Uno, and an interrupt pin goes to who prefers one", () => {
  const run = (parts: string[], again = false) => (again ? rearrange : connect)(asked('ARDUINO-UNO', parts, [], odd), odd);
  const fans = run(['TEST-FAN', 'TEST-FAN', 'TEST-FAN', 'TEST-FAN']);
  assert.deepEqual(fans.wires.map((g) => g.rows.at(-1)!.at), ['6', '5', '11', '3']);
  // A fifth would be on a pin a servo stops: fine without one, and refused with one there before.
  assert.equal(run([...Array(5).fill('TEST-FAN')]).problems.length, 0);
  assert.deepEqual(messages(run(['SG90', ...Array(5).fill('TEST-FAN')])), ['No free PWM pin on this board for TEST-FAN 5.']);
  const late = run([...Array(5).fill('TEST-FAN'), 'SG90']);
  assert.deepEqual(messages(late), ['A servo stops the PWM of pin 10, which TEST-FAN 5 uses.']);
  assert.equal(run(['TEST-WHEEL']).wires[0].rows.at(-1)!.at, '2');
  assert.deepEqual(run(['TEST-WHEEL', 'TEST-WHEEL', 'TEST-WHEEL']).wires.map((g) => g.rows.at(-1)!.at), ['2', '3', '7']);
});

// --- what is asked ---

test('a part whose labels are not said has no wires, and the others have theirs', () => {
  const r = connect({ board: 'ARDUINO-UNO', parts: ['HC-SR04', 'KY-026', 'TM1637'] }, catalog);
  assert.deepEqual(r.wires.map((g) => [g.ref, g.rows.length > 0, g.asks]), [['U2', true, undefined], ['U3', false, true], ['U4', true, undefined]]);
  assert.ok(!r.circuit.parts.some((p) => p.ref === 'U3') && !JSON.stringify(r.circuit).includes('U3'));
  // The question is the one Check asks.
  assert.deepEqual(r.questions, askLabels({ format: CIRCUIT_FORMAT, title: '', supplies: [], nets: [], parts: [{ ref: 'U3', kind: 'ic', part: 'KY-026' }] }, catalog));
  builds(r, 'without U3');
  const labels = (set: string) => connect({ board: 'ARDUINO-UNO', parts: ['HC-SR04', 'KY-026', 'TM1637'], answers: { U3: { labels: set } } }, catalog);
  assert.deepEqual(labels('vcc-gnd-do-ao').wires[1].rows.map((x) => x.label), ['VCC', 'GND', 'DO', 'AO'].sort((a, b) => ['VCC', 'GND', 'AO', 'DO'].indexOf(a) - ['VCC', 'GND', 'AO', 'DO'].indexOf(b)));
  for (const [pin, to] of wiresOf(r)) assert.equal(wiresOf(labels('ao-g-plus-do')).get(pin), to);
  assert.deepEqual(messages(labels(OTHER_LABELS)), ["We can't wire the flame sensor safely yet. Its labels are not ones we know."]);
  assert.deepEqual(labels(OTHER_LABELS).wires[1].rows, []);
  // The three-pin line sensor has no AO.
  assert.deepEqual(connect(asked('ARDUINO-UNO', ['LINE-SENSOR'], ['s-vplus-g']), catalog).wires[0].rows.map((x) => x.label), ['V+', 'G', 'S']);
});

test("without a board, or with a part we can't wire, that is said", () => {
  const none = connect({ parts: ['HC-SR04', 'KY-026'] }, catalog);
  assert.deepEqual(messages(none), ['Connect needs a board, such as an Uno.']);
  assert.deepEqual([none.circuit.parts, none.wires.map((g) => g.ref), none.questions.length], [[], ['U2', 'U3'], 1]);
  assert.deepEqual(codes(connect({ board: 'NE555P', parts: [] }, catalog)), ['NO_BOARD']);
  const r = connect({ board: 'ARDUINO-UNO', parts: ['XYZ', 'NE555P', 'RPI-PICO', 'HC-SR04'] }, catalog);
  assert.deepEqual(messages(r), ['We don\'t know "XYZ" yet.', 'Connect wires modules only, not NE555P.', 'Connect takes one board only.']);
  assert.deepEqual([r.refs, r.wires.map((g) => g.ref)], [['U2', 'U3', 'U4', 'U5'], ['U5']]);
  for (const m of [...messages(none), ...messages(r)]) short(m.replace('"XYZ"', 'XYZ'), 90);
  assert.deepEqual(connect({ board: 'ARDUINO-UNO', parts: [] }, catalog).problems, []);
});

test('two parts on SDA and SCL that may have one address are said, unless both are known to differ', () => {
  const same = (...parts: string[]) => messages(go('ARDUINO-UNO', ...parts));
  assert.deepEqual(same('OLED-SSD1306', 'DS3231'), ['Both may have the same address. Check first.']);
  assert.deepEqual(same('LCD1602-I2C', 'LCD1602-I2C'), ['Both may have the same address. Check first.']);
  assert.deepEqual(same('OLED-SSD1306', 'DS3231', 'MPU-6050'), ['Some may have the same address. Check first.']);
  assert.deepEqual(same('MPU-6050', 'LCD1602-I2C'), []);
});

// --- the student's own choice, and what stays where it is ---

test("the student's own pin is taken where it can do it, and refused in one sentence where not", () => {
  const ask = answered('ARDUINO-UNO', 'HC-SR04', 'KY-023', 'OLED-SSD1306');
  const pick = (pins: Record<string, string>, more: Partial<ConnectAsk> = {}) => connect({ ...ask, ...more, pins }, catalog);
  const free = connect(ask, catalog);
  const chosen = pick({ 'U2.Trig': 'D12' });
  assert.deepEqual([at(chosen, 'U2.Trig'), chosen.problems], ['D12', []]);
  assert.ok(chosen.reasons.some((x) => x.pin === 'U2.Trig' && x.text === 'You picked this pin.'));
  for (const [pin, to] of wiresOf(free)) if (pin !== 'U2.Trig') assert.equal(wiresOf(chosen).get(pin), to, pin);
  // By what the board prints there, and by the label of the module.
  assert.equal(at(pick({ 'U2.trig': '12' }), 'U2.Trig'), 'D12');
  const refused = (pins: Record<string, string>, why: string, more: Partial<ConnectAsk> = {}) => {
    const r = pick(pins, more);
    assert.deepEqual(messages(r), [why]);
    short(why, 90);
    assert.deepEqual(wiresOf(r), wiresOf(more.board ? connect({ ...ask, ...more }, catalog) : free));
  };
  refused({ 'U2.Trig': 'D0' }, 'Pin 0 is for the USB cable. Pick another pin.');
  refused({ 'U2.Trig': 'D99' }, 'This board has no pin D99.');
  refused({ 'U2.Trig': '5V' }, '5V is no signal pin. Pick another pin.');
  refused({ 'U3.VRx': 'D3' }, "Pin 3 can't read a changing voltage. Pick another pin.");
  refused({ 'U4.SDA': 'A3' }, 'A3 is no SDA pin. Pick another pin.');
  refused({ 'U4.SDA': 'SDA' }, 'SDA is the same wire as A4. Pick A4.');
  refused({ 'U2.VCC': 'D3' }, 'HC-SR04 VCC is no signal we can move.');
  refused({ 'U2.Trig': 'D8' }, 'Pin 8 is in use by HC-SR04 Echo. Pick another pin.', { kept: free.kept });
  const esp = { board: 'ESP32-DEVKITC' };
  refused({ 'U2.Trig': 'GPIO12' }, 'Pin 12 can keep the board from starting. Pick another pin.', esp);
  refused({ 'U2.Trig': 'GPIO16' }, 'Pin 16 is one we are not sure about. Pick another pin.', esp);
  refused({ 'U2.Trig': 'GPIO6' }, "CLK is for the board's own memory. Pick another pin.", esp);
  refused({ 'U2.Trig': 'GPIO34' }, "Pin 34 can't send a signal. Pick another pin.", esp);
  refused({ 'U3.SW': 'GPIO34' }, 'Pin 34 has no pull-up. Pick another pin.', esp);
  // SDA and SCL are one wire for all, so all of them move.
  const two = { ...answered('ESP32-DEVKITC', 'OLED-SSD1306', 'DS3231'), pins: { 'U3.SDA': 'GPIO19' } };
  assert.deepEqual([at(connect(two, catalog), 'U2.SDA'), at(connect(two, catalog), 'U3.SDA'), at(connect(two, catalog), 'U3.SCL')], ['GPIO19', 'GPIO19', 'GPIO22']);
  // The second converter of an ESP32 is off while Wi-Fi is on: never handed out, but the student's to pick.
  const wifi = connect({ ...answered('ESP32-DEVKITC', 'WATER-LEVEL'), pins: { 'U2.S': 'GPIO25' } }, catalog);
  assert.deepEqual([at(wifi, 'U2.S'), wifi.reasons.at(-1)!.text], ['GPIO25', "Pin 25 can't read this while Wi-Fi is on."]);
  // On a Pico, SCL goes to the same bus.
  assert.equal(at(connect({ ...answered('RPI-PICO', 'OLED-SSD1306'), pins: { 'U2.SDA': 'GP6' } }, catalog), 'U2.SCL'), 'GP3');
  // One of a part that is gone is nothing to speak of.
  assert.deepEqual(pick({ 'U9.Trig': 'D0' }).problems, []);
});

test('the pins to pick from are free, can do it, and move nothing else', () => {
  const ask = answered('ARDUINO-UNO', 'HC-SR04', 'KY-023', 'OLED-SSD1306');
  const names = (signal: string) => freePins(ask, signal, catalog).map((p) => p.at);
  assert.deepEqual(names('U3.VRx'), ['A0', 'A2', 'A3']);
  assert.deepEqual(names('U2.Trig'), ['A2', 'A3', '2', '3', '5', '6', '7', '9', '10', '11', '12', '13']);
  assert.deepEqual(names('U2.VCC'), []);
  for (const { name } of freePins(ask, 'U2.Echo', catalog)) assert.equal(at(connect({ ...ask, pins: { 'U2.Echo': name } }, catalog), 'U2.Echo'), name);
});

test('taking a part away frees its pins, and what is kept stays', () => {
  const all = go('ARDUINO-UNO', 'HC-SR04', 'FC-51', 'TTP223');
  const left = { board: 'ARDUINO-UNO', parts: [{ part: 'FC-51', ref: 'U3' }, { part: 'TTP223', ref: 'U4' }], answers: { U3: { labels: 'vcc-gnd-out' }, U4: { labels: 'gnd-io-vcc' } }, kept: all.kept };
  const after = connect(left, catalog);
  assert.deepEqual([at(all, 'U3.OUT'), at(after, 'U3.OUT'), at(after, 'U4.I/O')], ['D4', 'D4', 'D12']);
  const more = connect({ ...left, parts: [...left.parts, 'HC-SR04'], kept: after.kept }, catalog);
  assert.deepEqual([more.refs, at(more, 'U2.Trig'), at(more, 'U3.OUT')], [['U3', 'U4', 'U2'], 'D7', 'D4']);
  // Without what was kept, a new start.
  assert.equal(at(connect({ ...left, kept: undefined }, catalog), 'U3.OUT'), 'D7');
});

test('a part left out for want of a pin is said, and a new search is offered, never made', () => {
  const ask = answered('ARDUINO-UNO', 'KY-023', 'WATER-LEVEL', 'LINE-SENSOR', 'KY-026', 'KY-037', 'OLED-SSD1306');
  const r = connect(ask, catalog);
  assert.deepEqual([messages(r), r.canMove], [['The OLED display needs SDA and SCL, and a pin for them is in use.'], true]);
  const again = rearrange(ask, catalog);
  assert.deepEqual(messages(again), ['No pin is left for flame sensor AO. The rest works without.', 'No pin is left for sound sensor AO. The rest works without.']);
  assert.equal(at(again, 'U7.SDA'), 'A4');
  builds(again, 'anew');
  // The display has SDA and SCL at 5 V, which the clock takes too. One that took 3.3 V alone could not go with it.
  const volts = answered('ARDUINO-UNO', 'LCD1602-I2C', 'DS3231');
  assert.deepEqual([at(connect(volts, catalog), 'U2.VCC'), at(connect(volts, catalog), 'U3.VCC')], ['5V', '5V']);
  const low = createCatalog(loadCatalogEntries().map((e) => (e.id === 'DS3231' ? { ...e, limits: { supplyVolts: { min: 3.3, max: 3.3 }, absoluteMaxSupplyVolts: 5.5 } } : e)), { minReviews: 2 });
  assert.deepEqual([messages(connect(volts, low)), connect(volts, low).canMove], [['The DS3231 needs 3.3 V, and SDA and SCL are at 5 V.'], true]);
  assert.deepEqual([at(rearrange(volts, low), 'U2.VCC'), at(rearrange(volts, low), 'U3.VCC')], ['3V3', '3V3']);
  // By itself it goes to 3.3 V on every board, as in its fixture.
  for (const board of BOARDS) for (const part of ['DS3231', 'MPU-6050']) assert.equal(at(go(board, part), 'U2.VCC'), '3V3', `${board} ${part}`);
  assert.equal(go('RPI-PICO', 'KY-023', 'KY-023').canMove, undefined);
  assert.deepEqual(messages(go('ARDUINO-UNO', 'HC-05', 'HC-06')), ['This board has no serial link left for the HC-06.']);
  assert.deepEqual(messages(go('ARDUINO-UNO', ...Array(7).fill('WATER-LEVEL'))), ['No free analog pin on this board for water level sensor 7.']);
});
