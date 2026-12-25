// The Connect screen: what is typed as parts, what the student said through every change, the wires as lines
// beside the board, and that all it says is short.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createCatalog, OTHER_LABELS } from '../../core/src/catalog.ts';
import { loadCatalogEntries } from '../../core/test/helpers.ts';
import { benchOf, colourSignals, GROUND, PLUS, sidesOf } from '../src/connect/bench.ts';
import { faceOf } from '../src/connect/face.ts';
import { boardsIn, KINDS, kindOf, modulesIn } from '../src/connect/have.ts';
import { loom, pathOf, resistorRoom, resistorsOn, rowsOf, SYMBOL } from '../src/connect/loom.ts';
import type { ChipEnd, PinEnd, Pt, ResistorOn, Room, Strand } from '../src/connect/loom.ts';
import { parseHave, typedNow } from '../src/connect/parse.ts';
import { addParts, answer, fromLink, movePin, moveWires, nothing, pickBoard, removePart, reopened } from '../src/connect/state.ts';
import type { Connected } from '../src/connect/state.ts';
import * as texts from '../src/connect/texts.ts';
import type { Basic } from '../src/data.ts';
import { basicFindable, libraryFindable } from '../src/parts/find.ts';
import { libraryOf } from '../src/parts/library.ts';
import { hashOf, routeOf } from '../src/route.ts';

const catalog = createCatalog(loadCatalogEntries(), { minReviews: 2 });
const basics = JSON.parse(readFileSync(new URL('../../catalog/basics.json', import.meta.url), 'utf8')) as Basic[];
const library = libraryOf(basics, catalog.entries());
const [boards, modules] = [boardsIn(library), modulesIn(library)];
const findables = [...boards, ...modules].map(libraryFindable);
const others = [...library.filter((i) => !boards.includes(i) && !modules.includes(i)).map(libraryFindable), basicFindable('led', 'led'), basicFindable('resistor', 'resistor')];
const parse = (text: string) => parseHave(text, findables, others);
const ids = (text: string) => parse(text).map((f) => ('id' in f ? (f.count > 1 ? `${f.count} ${f.id}` : f.id) : 'choices' in f ? `${f.text}?` : `${f.text}!`));

// --- what is typed ---

test('a list of parts is read as it is written', () => {
  assert.deepEqual(ids('Uno, HC-SR04, servo'), ['ARDUINO-UNO', 'HC-SR04', 'SG90']);
  assert.deepEqual(ids('uno, hc-sr04 and a servo'), ['ARDUINO-UNO', 'HC-SR04', 'SG90']);
  assert.deepEqual(ids('I have an uno with a joystick and an oled'), ['ARDUINO-UNO', 'KY-023', 'OLED-SSD1306']);
  assert.deepEqual(ids('arduino uno r3 hc sr04 flame sensor'), ['ARDUINO-UNO', 'HC-SR04', 'KY-026']);
  assert.deepEqual(ids('pico; ky-040\nmpu6050'), ['RPI-PICO', 'KY-040', 'MPU-6050']);
  assert.deepEqual(ids(''), []);
  assert.deepEqual(ids(' , and '), []);
});

test('the longest name comes first, also one with "with" in it', () => {
  assert.deepEqual(ids('LCD 1602 with I2C'), ['LCD1602-I2C']);
  assert.deepEqual(ids('nano and LCD 1602 with I2C'), ['ARDUINO-NANO', 'LCD1602-I2C']);
  assert.deepEqual(ids('servo driver'), ['PCA9685']);
  assert.deepEqual(ids('L298N motor driver'), ['L298N']);
});

test('a servo and a DC motor are found by all their names', () => {
  for (const text of ['sg90', 'mg90', 'mg90s', 'servo', 'micro servo']) assert.deepEqual(ids(text), ['SG90'], text);
  for (const text of ['dc motor', 'DC motors', 'tt', 'tt motor', 'gear motor', 'TT gear motor']) assert.deepEqual(ids(text), ['TT-MOTOR'], text);
  assert.deepEqual(['SG90', 'TT-MOTOR'].map((id) => modules.find((m) => m.id === id)!.name), ['Micro servo', 'DC motor']);
});

test('two of a part are two', () => {
  assert.deepEqual(ids('2 servos, two tt motors, 3x hc-sr04'), ['2 SG90', '2 TT-MOTOR', '3 HC-SR04']);
  assert.deepEqual(ids('uno, 2 TT motors and an L9110S'), ['ARDUINO-UNO', '2 TT-MOTOR', 'L9110S']);
});

test('everyday words find the one part they mean, and ask where they fit several', () => {
  assert.deepEqual(ids('ultrasonic, joystick, bluetooth, screen, motor, esp32, arduino, clock'), ['HC-SR04', 'KY-023', 'bluetooth?', 'screen?', 'motor?', 'esp32?', 'arduino?', 'clock?']);
  const [screen] = parse('screen');
  assert.ok('choices' in screen && screen.choices.includes('OLED-SSD1306') && screen.choices.includes('TM1637'));
  const [esp] = parse('esp32');
  assert.deepEqual('choices' in esp && [...esp.choices].sort(), ['ESP32-DEVKIT-V1', 'ESP32-DEVKITC']);
  // The start of a word is no name: it is asked, though only one part fits.
  const [flam] = parse('flam');
  assert.deepEqual(flam, { text: 'flam', choices: ['KY-026'], count: 1 });
});

test('no word is dropped: what we do not know is said, and a part that is no module is told apart', () => {
  assert.deepEqual(ids('uno, xyz and a servo'), ['ARDUINO-UNO', 'xyz!', 'SG90']);
  assert.deepEqual(parse('xyz'), [{ text: 'xyz', unknown: true }]);
  assert.deepEqual(parse('uno xyz'), [{ text: 'uno', id: 'ARDUINO-UNO', count: 1 }, { text: 'xyz', unknown: true }]);
  // "led" is in the words of the 4-digit display, but it is not one.
  assert.deepEqual(parse('LED'), [{ text: 'LED', unknown: true, basic: true }]);
  assert.deepEqual(parse('an NE555'), [{ text: 'NE555', unknown: true, basic: true }]);
  for (const text of ['foo bar baz', 'uno foo servo bar', 'hc-sr04 qwerty']) {
    const seen = parse(text).map((f) => f.text).join(' ').toLowerCase();
    for (const word of text.split(' ')) assert.ok(seen.includes(word), `${text}: ${word}`);
  }
});

test('every board and module is found by its own name, and by each name printed on it that only it has', () => {
  for (const i of findables) {
    assert.deepEqual(ids(i.name), [i.id], i.name);
    for (const name of i.names ?? []) {
      const [found, ...more] = parse(name);
      assert.ok(!more.length && ('id' in found ? found.id === i.id : 'choices' in found && found.choices.includes(i.id)), `${i.id}: ${name}`);
    }
  }
});

test('the pictures are searched for what is being typed last', () => {
  assert.equal(typedNow('uno, hc-sr04 and a ser'), 'ser');
  assert.equal(typedNow('uno, '), '');
  assert.equal(typedNow('2 motors'), 'motors');
  assert.equal(typedNow('dist'), 'dist');
});

test('every module is in one of the groups, motors and what drives them together', () => {
  for (const m of modules) assert.ok(KINDS.includes(kindOf(m)), m.id);
  const of = (id: string) => kindOf(modules.find((m) => m.id === id)!);
  assert.deepEqual(['HC-SR04', 'MPU-6050', 'OLED-SSD1306', 'LCD1602-I2C', 'TM1637', 'SG90', 'TT-MOTOR', 'L298N', 'PCA9685', 'ULN2003-BOARD', '28BYJ-48', 'HC-05', 'KY-040'].map(of), ['Sensors', 'Sensors', 'Displays', 'Displays', 'Displays', 'Motors', 'Motors', 'Motors', 'Motors', 'Motors', 'Motors', 'Others', 'Others']);
  assert.equal(boards[0].id, 'ARDUINO-UNO');
  assert.equal(boards.length, 5);
});

// --- what the student said ---

const start = (...have: string[]): Connected => fromLink(nothing(catalog), have, catalog);
// With each question answered by its first answer.
const labelled = (now: Connected): Connected => {
  for (let i = 0; i < 20 && now.result.questions.length; i++) {
    const q = now.result.questions[0];
    now = answer(now, q.ref, 'jumper' in q ? { jumpers: { [q.jumper]: q.places[0].id } } : { labels: q.sets[0].id }, catalog);
  }
  return now;
};
const wires = ({ result }: Connected) => new Map(result.wires.flatMap((g) => g.rows.map((r) => [`${g.ref}.${r.label}`, r.at] as const)));

test('a part that comes or goes moves no wire of another', () => {
  let now = labelled(start('ARDUINO-UNO', 'HC-SR04', 'DHT11', 'KY-023'));
  const before = wires(now);
  assert.ok(['U2', 'U3', 'U4'].every((ref) => [...before.keys()].some((k) => k.startsWith(ref))));
  now = labelled(addParts(now, ['TM1637'], catalog));
  for (const [pin, at] of before) assert.equal(wires(now).get(pin), at, pin);
  const gone = removePart(now, 'U2', catalog);
  assert.deepEqual(gone.said.parts.map((p) => p.ref), ['U3', 'U4', 'U5']);
  for (const [pin, at] of wires(gone)) assert.equal(at, wires(now).get(pin), pin);
  // The next one may have its name, but nothing else of it.
  const again = addParts(gone, ['HC-SR04'], catalog);
  assert.deepEqual(again.said.parts.at(-1), { part: 'HC-SR04', ref: 'U2' });
  for (const [pin, at] of wires(gone)) assert.equal(wires(again).get(pin), at, pin);
});

test('a module that is asked about has no wires until it is answered, and the others keep theirs', () => {
  const asked = start('ARDUINO-UNO', 'HC-SR04', 'KY-026');
  const before = wires(asked);
  assert.equal(asked.result.questions.length, 1);
  assert.ok(![...before.keys()].some((k) => k.startsWith('U3.')));
  for (const labels of ['ao-g-plus-do', 'vcc-gnd-do-ao']) {
    const told = answer(asked, 'U3', { labels }, catalog);
    assert.equal(told.result.questions.length, 0);
    assert.equal([...wires(told).keys()].filter((k) => k.startsWith('U3.')).length, 4);
    for (const [pin, at] of before) assert.equal(wires(told).get(pin), at);
  }
  const other = answer(asked, 'U3', { labels: OTHER_LABELS }, catalog);
  assert.deepEqual([...wires(other)], [...before]);
  assert.deepEqual([...wires(answer(other, 'U3', { labels: undefined }, catalog))], [...before]);
});

test('a pin the student chose stays through all that follows, and another board starts anew', () => {
  let now = movePin(start('ARDUINO-UNO', 'HC-SR04'), 'U2.Trig', 'D11', catalog);
  assert.equal(wires(now).get('U2.Trig'), '11');
  now = addParts(now, ['DHT11', 'KY-023'], catalog);
  assert.equal(wires(now).get('U2.Trig'), '11');
  assert.equal(wires(moveWires(now, catalog)).get('U2.Trig'), '11');
  const nano = pickBoard(now, 'ARDUINO-NANO', catalog);
  assert.deepEqual(nano.said.pins, {});
  assert.equal(nano.result.problems.length, 0);
  // The same board again changes nothing.
  assert.deepEqual([...wires(pickBoard(now, 'ARDUINO-UNO', catalog))], [...wires(now)]);
});

test('wires only move on the word of the student, and then the part that was left out has its own', () => {
  let now = labelled(start('ESP32-DEVKITC', 'DHT11', 'HC-SR501', 'L9110S', 'L9110S', 'KY-040'));
  const before = wires(now);
  now = labelled(addParts(now, ['SW-420'], catalog));
  assert.ok(now.result.canMove);
  for (const [pin, at] of before) assert.equal(wires(now).get(pin), at, pin);
  const moved = moveWires(now, catalog);
  assert.deepEqual(moved.result.problems, []);
  assert.ok([...wires(moved).keys()].some((k) => k.startsWith('U7.')));
  // And there they stay.
  assert.deepEqual([...wires(reopened(moved.said, catalog))], [...wires(moved)]);
});

test('what the tab kept comes back as it was, and what it never kept is nothing', () => {
  const now = movePin(answer(start('ARDUINO-UNO', 'HC-SR04', 'KY-026'), 'U3', { labels: 'ao-g-plus-do' }, catalog), 'U2.Echo', 'D12', catalog);
  const back = reopened(JSON.parse(JSON.stringify(now.said)), catalog);
  assert.deepEqual(back.said, now.said);
  assert.deepEqual([...wires(back)], [...wires(now)]);
  for (const odd of [null, 1, 'x', {}, { parts: 3 }, { parts: [null] }, { parts: [{ part: 'NOPE' }], board: 'SG90' }]) assert.deepEqual(reopened(odd, catalog).said.parts, [], JSON.stringify(odd));
});

test('a link with a board starts over, and one with a module alone adds it', () => {
  const now = start('ARDUINO-UNO', 'HC-SR04');
  assert.deepEqual(fromLink(now, ['SG90'], catalog).said.parts.map((p) => p.part), ['HC-SR04', 'SG90']);
  const anew = fromLink(now, ['RPI-PICO', 'DHT11', 'NOPE'], catalog);
  assert.deepEqual([anew.said.board, anew.said.parts.map((p) => p.part)], ['RPI-PICO', ['DHT11']]);
  assert.deepEqual(routeOf('#/connect'), { screen: 'connect' });
  assert.deepEqual(routeOf('#/connect?have=ARDUINO-UNO,HC-SR04'), { screen: 'connect', have: ['ARDUINO-UNO', 'HC-SR04'] });
  assert.deepEqual(routeOf('#/connect?have='), { screen: 'connect' });
  assert.deepEqual(routeOf('#/connect?have=%'), { screen: 'connect' });
  assert.equal(hashOf({ screen: 'connect', have: ['SG90'] }), '#/connect?have=SG90');
  assert.equal(hashOf({ screen: 'connect' }), '#/connect');
});

// --- the picture ---

const bench = (now: Connected, colours = new Map<string, string>()) => {
  colourSignals(now.result, colours);
  return benchOf(now.result, colours);
};

test('every wire of the table is a line of the picture, from a label to a pin or to a place that is there', () => {
  for (const have of [['ARDUINO-UNO', 'L9110S', 'TT-MOTOR', 'TT-MOTOR', 'HC-SR04', 'SG90'], ['ESP32-DEVKITC', 'HC-SR04', 'OLED-SSD1306'], ['ARDUINO-UNO', 'PCA9685', 'SG90', 'SG90'], ['ARDUINO-NANO', 'ULN2003-BOARD', '28BYJ-48'], ['ARDUINO-UNO', 'L298N', 'TT-MOTOR', 'TT-MOTOR']]) {
    const now = labelled(start(...have));
    const { tiles, cables } = bench(now);
    const board = catalog.entry(have[0])!;
    const chips = new Set(tiles.flatMap((t) => [...t.chips, ...t.places].map((c) => c.key)));
    for (const c of cables) {
      assert.ok(chips.has(c.from), `${have}: ${c.from}`);
      assert.ok(c.to.startsWith('U1.') ? board.pins.some((p) => p.name === c.to.slice(3)) : chips.has(c.to), `${have}: ${c.to}`);
    }
    for (const g of now.result.wires) for (const r of g.rows) assert.ok(tiles.find((t) => t.ref === g.ref)!.chips.some((c) => c.label === r.label), `${have}: ${g.ref} ${r.label}`);
    assert.equal(new Set(cables.map((c) => c.key)).size, cables.length);
  }
});

test('plus is red, ground is black, and a signal keeps its colour when a part comes or goes', () => {
  const colours = new Map<string, string>();
  let now = labelled(start('ARDUINO-UNO', 'HC-SR04', 'KY-023'));
  const of = () => new Map(bench(now, colours).cables.map((c) => [c.from, c.colour]));
  const before = of();
  assert.deepEqual([before.get('U2.VCC'), before.get('U2.GND')], [PLUS, GROUND]);
  assert.notEqual(before.get('U2.Trig'), before.get('U2.Echo'));
  now = addParts(now, ['TM1637', 'DHT11'], catalog);
  for (const [key, colour] of before) assert.equal(of().get(key), colour, key);
  now = removePart(now, 'U2', catalog);
  for (const [key, colour] of before) if (!key.startsWith('U2')) assert.equal(of().get(key), colour, key);
});

test('a motor is beside its driver, and a part that comes sends none to the other side', () => {
  const was = new Map<string, 'left' | 'right'>();
  const side = (now: Connected) => {
    const s = sidesOf(bench(now).tiles, was, () => 1);
    return new Map([...s.left.map((t) => [t.ref, 'left'] as const), ...s.right.map((t) => [t.ref, 'right'] as const)]);
  };
  let now = start('ARDUINO-UNO', 'L9110S', 'HC-SR04', 'TT-MOTOR');
  const first = side(now);
  assert.equal(first.get('M1'), first.get('U2'));
  assert.notEqual(first.get('U3'), first.get('U2'));
  now = labelled(addParts(now, ['SG90', 'TT-MOTOR'], catalog));
  const then = side(now);
  for (const [ref, at] of first) assert.equal(then.get(ref), at, ref);
  assert.equal(then.get('M3'), then.get('U2'));
});

test('each board has all its pins on its face, along its two long edges', () => {
  for (const b of boards) {
    const { wide, high, at } = faceOf(b.chip!.package, b.chip!.pins);
    assert.equal(at.size, b.chip!.pins.length, b.id);
    for (const [n, p] of at) {
      assert.ok(Math.abs(p.x) < wide && Math.abs(p.y) < high && Math.abs(p.y) > high * 0.7, `${b.id} ${n}`);
      assert.equal(p.row, p.y < 0 ? 'top' : 'bottom');
    }
  }
});

const room: Room = { board: { x0: 260, y0: 100, x1: 660, y1: 400 }, left: [190, 260], right: [660, 730], above: [10, 100], below: [400, 490] };
const chip = (side: ChipEnd['side'], x: number, y: number): ChipEnd => ({ side, x, y });
const pin = (name: string, x: number, row: PinEnd['row']): PinEnd => ({ pin: name, x, row, y: row === 'top' ? 112 : 388 });

test('the wires go beside the board and never over it, in lanes of their own', () => {
  const strands: Strand[] = [
    { key: 'a', from: chip('right', 730, 200), to: pin('7', 520, 'top') },
    { key: 'b', from: chip('right', 730, 224), to: pin('8', 500, 'top') },
    { key: 'c', from: chip('right', 730, 248), to: pin('5V', 450, 'bottom') },
    { key: 'd', from: chip('left', 190, 200), to: pin('5V', 450, 'bottom') },
    { key: 'e', from: chip('left', 190, 224), to: pin('9', 480, 'top') },
    { key: 'f', from: chip('right', 730, 300), to: pin('5V', 450, 'bottom') },
    { key: 'g', from: chip('left', 190, 260), to: chip('right', 730, 330) },
    { key: 'h', from: chip('right', 730, 360), to: chip('right', 730, 330) },
  ];
  const lines = loom(strands, room);
  const { x0, x1, y0, y1 } = room.board;
  for (const s of strands) {
    const points = lines.get(s.key)!;
    assert.deepEqual([points[0].x, points[0].y, points.at(-1)!.x, points.at(-1)!.y], [s.from.x, s.from.y, s.to.x, s.to.y], s.key);
    for (let i = 1; i < points.length; i++) {
      const [a, b] = [points[i - 1], points[i]];
      assert.ok(a.x === b.x || a.y === b.y, s.key);
      // Only the last piece, onto its pin, is on the board.
      if (i < points.length - 1) assert.ok(Math.max(a.x, b.x) <= x0 || Math.min(a.x, b.x) >= x1 || Math.max(a.y, b.y) <= y0 || Math.min(a.y, b.y) >= y1, `${s.key} ${i}`);
    }
    assert.match(pathOf(points), /^M[\d. ]+(L[\d. ]+(Q[\d. ]+)?)+$/);
  }
  const lane = (key: string) => lines.get(key)![1].x;
  // Two that go to one pin from one side are one line; all others have a lane each.
  assert.equal(lane('c'), lane('f'));
  assert.equal(new Set(['a', 'b', 'c', 'h'].map(lane)).size, 4);
  assert.notEqual(lines.get('a')!.at(-2)!.y, lines.get('b')!.at(-2)!.y);
  assert.notEqual(lines.get('b')!.at(-2)!.y, lines.get('e')!.at(-2)!.y);
});

test('on a phone they come up from the row under the board', () => {
  const under: Room = { board: { x0: 40, y0: 60, x1: 350, y1: 280 }, left: [0, 40], right: [350, 390], above: [0, 60], below: [280, 350] };
  const strands: Strand[] = [
    { key: 'a', from: chip('row', 100, 350), to: { pin: '7', row: 'top', x: 240, y: 70 } },
    { key: 'b', from: chip('row', 126, 350), to: { pin: 'GND', row: 'bottom', x: 220, y: 270 } },
    { key: 'c', from: chip('row', 152, 350), to: { pin: '13', row: 'top', x: 120, y: 70 } },
  ];
  const lines = loom(strands, under);
  assert.ok(lines.get('a')!.some((p) => p.x > 350 && p.y < 60));
  assert.ok(lines.get('c')!.some((p) => p.x < 40 && p.y < 60));
  for (const points of lines.values()) for (const p of points.slice(1, -1)) assert.ok(p.x < 40 || p.x > 350 || p.y < 60 || p.y > 280);
});

// The bench of these parts as the page lays it out (styles.css): the tiles beside the board or, on a phone, in a row
// under it, their labels so far apart, and room for the resistors.
function resistorsOf(now: Connected, phone: boolean) {
  const b = bench(now);
  const face = faceOf(...(({ package: p, pins }) => [p, pins] as const)(boards.find((x) => x.id === now.said.board)!.chip!));
  const resisted = b.cables.flatMap((c) => (c.by ? [{ ...c, by: c.by, tile: c.refs[0] }] : []));
  const sides = sidesOf(b.tiles, new Map(), (t) => t.chips.length);
  const on = (side: ChipEnd['side']) => (side === 'row' ? b.tiles : sides[side]);
  const space = (side: ChipEnd['side']) => resistorRoom(resisted.filter((r) => on(side).some((t) => t.ref === r.tile)));
  const ends = new Map<string, ChipEnd>();
  const [x0, y0, w, h] = phone ? [40, 52, 310, 250] : [196 + 66 + space('left'), 300, 460, 340];
  const edge = { left: 196, right: x0 + w + 66 + (phone ? 0 : space('right')), row: y0 + h + 64 + (phone ? space('row') : 0) };
  for (const side of phone ? (['row'] as const) : (['left', 'right'] as const)) {
    let at = 20;
    for (const t of on(side)) {
      const pitch = resisted.some((r) => r.tile === t.ref && r.split) ? 34 : phone ? 26 : 24;
      for (const c of [...t.chips, ...t.places]) {
        ends.set(c.key, side === 'row' ? { side, x: at, y: edge.row } : { side, x: edge[side], y: at });
        at += pitch;
      }
      at += 30;
    }
  }
  const pitch = w / (face.wide * 2);
  const pins = new Map(boards.find((x) => x.id === now.said.board)!.chip!.pins.map((p): [string, PinEnd] => {
    const { x, row } = face.at.get(p.number)!;
    return [`U1.${p.name}`, { pin: p.name, row, x: x0 + w / 2 + x * pitch, y: row === 'top' ? y0 + 10 : y0 + h - 10 }];
  }));
  const strands = b.cables.map((c): Strand => ({ key: c.key, from: ends.get(c.from)!, to: pins.get(c.to) ?? ends.get(c.to)! }));
  const lines = loom(strands, {
    board: { x0, y0, x1: x0 + w, y1: y0 + h },
    left: phone ? [0, x0] : [edge.left + space('left'), x0],
    right: phone ? [x0 + w, 390] : [x0 + w, edge.right - space('right')],
    above: [phone ? 0 : y0 - 84, y0],
    below: [y0 + h, phone ? edge.row - 6 - space('row') : y0 + h + 84],
  });
  const chips = b.tiles.flatMap((t) => t.chips.map((c) => ({ tile: t.ref, at: ends.get(c.key)!, ground: c.colour === GROUND })));
  return { lines, on: resistorsOn(resisted.map((r) => ({ ...r, from: ends.get(r.from)! })), chips), resisted };
}
const boxOf = ({ at, upright }: ResistorOn) => {
  const [across, up] = upright ? [SYMBOL.high / 2, SYMBOL.reach] : [SYMBOL.reach, SYMBOL.high / 2];
  return { x0: at.x - across, x1: at.x + across, y0: at.y - up, y1: at.y + up };
};
const gap = (a: ReturnType<typeof boxOf>, b: ReturnType<typeof boxOf>) => Math.max(a.x0 - b.x1, b.x0 - a.x1, a.y0 - b.y1, b.y0 - a.y1);
// Both its leads are on that straight piece, at the same height.
const isOn = ({ at, upright }: ResistorOn, [a, b]: Pt[]) => {
  const [along, across] = upright ? (['y', 'x'] as const) : (['x', 'y'] as const);
  return a[across] === at[across] && b[across] === at[across] && Math.min(a[along], b[along]) <= at[along] - SYMBOL.reach && Math.max(a[along], b[along]) >= at[along] + SYMBOL.reach;
};

test('each resistor is on its wire, its leads in line with it, and none touches another or a wire it is not on', () => {
  const withThem = boards.flatMap((b) => modules.filter((m) => labelled(start(b.id, m.id)).result.added.some((p) => p.kind === 'resistor')).map((m) => [b.id, m.id]));
  assert.ok(withThem.some(([b, m]) => b === 'ARDUINO-UNO' && m === 'RGB-LED') && withThem.some(([b, m]) => b.startsWith('ESP32') && m === 'HC-SR04') && withThem.some(([b, m]) => b === 'ARDUINO-UNO' && m === 'HC-05'));
  const sets = [...withThem, ...boards.flatMap((b) => [
    [b.id, 'RGB-LED', 'RGB-LED'],
    [b.id, 'RGB-LED', 'RGB-LED', 'RGB-LED'],
    [b.id, 'HC-SR04', 'HC-SR04', 'HC-05', 'RGB-LED'],
    [b.id, 'L9110S', 'TT-MOTOR', 'HC-SR04', 'HC-06', 'RGB-LED'],
    [b.id, ...new Set(withThem.filter(([x]) => x === b.id).map(([, m]) => m))],
  ])];
  let most = 0;
  for (const have of sets) for (const phone of [false, true]) {
    const now = labelled(start(...have));
    const { lines, on, resisted } = resistorsOf(now, phone);
    const what = `${have.join(', ')}${phone ? ', on a phone' : ''}`;
    const all: { of: ResistorOn; wire: Pt[]; key: string }[] = [];
    for (const r of resisted) {
      const { symbols, stub } = on.get(r.key)!;
      assert.deepEqual(symbols.map((s) => s.ref), r.by.map((x) => x.ref), what);
      const first = lines.get(r.key)!.slice(0, 2);
      all.push({ of: symbols[0], wire: first, key: r.key });
      // The second is on the short wire from the first's to ground.
      if (symbols[1]) {
        assert.ok(stub, what);
        all.push({ of: symbols[1], wire: stub, key: `${r.key} ground` });
        const [across, along] = phone ? (['x', 'y'] as const) : (['y', 'x'] as const);
        assert.equal(stub[0][across], first[0][across], what);
        assert.ok((stub[0][along] - first[0][along]) * (stub[0][along] - first[1][along]) < 0, `${what}: it leaves the wire on its first piece`);
        // Past the first resistor where that is before the pin, and before it where that is before the module.
        assert.equal(Math.abs(stub[0][along] - first[0][along]) > Math.abs(symbols[0].at[along] - first[0][along]), r.split === 'pin', what);
      }
    }
    most = Math.max(most, all.length);
    for (const [i, { of, wire, key }] of all.entries()) {
      assert.ok(isOn(of, wire), `${what}: ${of.ref} is off its wire`);
      for (const other of all.slice(i + 1)) assert.ok(gap(boxOf(of), boxOf(other.of)) >= 3, `${what}: ${of.ref} and ${other.of.ref} touch`);
      const box = boxOf(of);
      for (const [name, points] of lines) {
        if (key.startsWith(name)) continue;
        for (let n = 1; n < points.length; n++) {
          const [a, b] = [points[n - 1], points[n]];
          assert.ok(gap(box, { x0: Math.min(a.x, b.x), x1: Math.max(a.x, b.x), y0: Math.min(a.y, b.y), y1: Math.max(a.y, b.y) }) > 1.7, `${what}: ${of.ref} is on ${name}`);
        }
      }
    }
  }
  assert.ok(most >= 9, String(most));
});

test('no name at a pin is over another', () => {
  const rows = rowsOf([{ key: 'a', x: 0, wide: 16 }, { key: 'b', x: 12, wide: 16 }, { key: 'c', x: 24, wide: 16 }, { key: 'd', x: 60, wide: 20 }]);
  assert.deepEqual([...rows], [['a', 0], ['b', 1], ['c', 0], ['d', 0]]);
});

// --- what it says ---

test('a button is one or two words, and all else is one short plain sentence', () => {
  const plain = (s: string) => assert.doesNotMatch(s, /[\u2012-\u2015!]|\p{Extended_Pictographic}/u, s);
  for (const s of Object.values(texts.BUTTONS)) {
    plain(s);
    assert.ok(s.split(' ').length <= 2, s);
  }
  const word = 'w'.repeat(200);
  const says = [...Object.values(texts.SAYS), texts.unknownSaid(word), texts.notModuleSaid(word), texts.resistorsSaid(['1k', '2k']), texts.resistorsSaid(['1k', '2k', '1k', '2k']), texts.jumpersSaid(1), texts.jumpersSaid(24)];
  for (const s of says) {
    plain(s);
    assert.ok(s.length <= 80, `${s.length}: ${s}`);
    assert.match(s, /^[A-Z].*\.$/, s);
  }
  for (const s of Object.values(texts.HEADINGS)) {
    plain(s);
    assert.ok(s.length <= 24, s);
  }
});

test('the screen has no sentence of its own beside those', () => {
  const dir = new URL('../src/connect/', import.meta.url);
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.tsx'))) {
    const code = readFileSync(new URL(file, dir), 'utf8').replace(/\/\/.*$/gm, '').replace(/\{\/\*[\s\S]*?\*\/\}/g, '');
    for (const [, text] of code.matchAll(/>\s*([A-Z][a-z]+(?: [^<>{}=;]+)?)\s*</g)) assert.ok(['Resistors', 'Share', 'Answer the question first.', 'Add'].includes(text.trim()), `${file}: ${text}`);
  }
});
