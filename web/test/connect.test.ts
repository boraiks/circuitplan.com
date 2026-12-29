// The Connect screen: what is typed as parts, what the student said through every change, the wires as lines
// beside the board, and that all it says is short.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createCatalog, OTHER_LABELS } from '../../core/src/catalog.ts';
import { loadCatalogEntries } from '../../core/test/helpers.ts';
import { drawSchematic } from '../src/check/schematic.ts';
import { arrange, fitOf, SMALLEST } from '../src/connect/arrange.ts';
import type { PinSpot, Was } from '../src/connect/arrange.ts';
import { benchOf, colourSignals, GROUND, NAMED, PLUS, SIGNALS } from '../src/connect/bench.ts';
import { faceOf } from '../src/connect/face.ts';
import { boardsIn, KINDS, kindOf, modulesIn, offeredIn } from '../src/connect/have.ts';
import { BEND, EDGE, joinsOf, liftOf, loom, pathOf, resistorRoom, resistorsOn, STEP, SYMBOL, tagsOf } from '../src/connect/loom.ts';
import type { ChipEnd, PinEnd, Pt, ResistorOn, Room, Strand } from '../src/connect/loom.ts';
import { parseHave, typedNow } from '../src/connect/parse.ts';
import { after, isLit, litOf, pickerOf, tileIn } from '../src/connect/pick.ts';
import type { Act } from '../src/connect/pick.ts';
import { COLUMNS, columnsOf, GAP, highOf, wireList } from '../src/connect/picture.ts';
import { CARD, sheetOf } from '../src/connect/sheet.ts';
import { spread } from '../src/connect/strip.ts';
import { addParts, answer, askAgain, builtOf, closeNotices, fromLink, movedIn, movePin, moveWires, nothing, openNotices, pickBoard, removePart, reopened, waitedFor } from '../src/connect/state.ts';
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
  // The start of a word is no name: it is asked, and other parts have it in their words too.
  const [flam] = parse('flam');
  assert.deepEqual(flam, { text: 'flam', choices: ['KY-026', 'MQ-2'], count: 1 });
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

test('every module Connect can wire is offered: now that is all of them', () => {
  assert.deepEqual(offeredIn(library), modules);
  assert.deepEqual(ids('rc522'), ['RC522']);
});

// --- what the student said ---

const start = (...have: string[]): Connected => fromLink(nothing(catalog), have, catalog);
// With each question answered by its first answer.
const labelled = (now: Connected): Connected => {
  for (let i = 0; i < 20 && waitedFor(now.result.questions).length; i++) {
    const q = waitedFor(now.result.questions)[0];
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

test('the build does not wait for a question that has wires without an answer', () => {
  // Its labels are asked first, and the build waits for those.
  const fresh = start('ARDUINO-UNO', 'SG90');
  const [first] = fresh.result.questions;
  assert.equal(waitedFor(fresh.result.questions).length, 1);
  assert.ok('sets' in first);
  const servo = answer(fresh, first.ref, { labels: first.sets[0].id }, catalog);
  const asks = servo.result.questions;
  assert.equal(asks.length, 1);
  assert.ok('jumper' in asks[0] && asks[0].optional);
  assert.ok(servo.result.circuit.nets.length);
  assert.deepEqual(waitedFor(asks), []);
  const battery = answer(servo, 'M1', { jumpers: { [asks[0].jumper]: 'battery' } }, catalog);
  // It stays, to go back with one tap, and asking for its labels again leaves it as it was answered.
  const [power] = battery.result.questions;
  assert.ok('jumper' in power && power.picked === 'battery' && power.answered);
  const again = askAgain(battery, 'M1', catalog);
  assert.ok('sets' in again.result.questions[0]);
  const same = answer(again, 'M1', { labels: first.sets[0].id }, catalog);
  assert.deepEqual(wires(same), wires(battery));
  assert.equal(wires(answer(battery, 'M1', { jumpers: { [power.jumper]: 'board' } }, catalog)).get('M1.red'), '5V');
  assert.ok(battery.result.added.some((p) => p.kind === 'battery'));
  assert.equal(waitedFor(start('ARDUINO-UNO', 'KY-026').result.questions).length, 1);
});

// As App.tsx does each time Build opens, and the Connect screen after it: what is kept goes through text.
const opened = (now: Connected): Connected => reopened(JSON.parse(JSON.stringify({ ...now.said, built: builtOf(now), closed: [] })), catalog);

test('while parts are only picked, nothing is said of wires that move', () => {
  const said = (now: Connected) => openNotices(now, catalog).map((n) => n.message);
  for (const board of ['ARDUINO-UNO', 'RPI-PICO', 'ESP32-DEVKITC']) {
    // One after the other, as they are tapped, with each question answered, and off again.
    let now = labelled(start(board));
    for (const id of ['KY-037', 'L9110S', 'TT-MOTOR', 'SG90', 'HC-SR04', 'SG90', 'OLED-SSD1306']) {
      now = addParts(now, [id], catalog);
      assert.deepEqual(said(now), [], `${board} ${id}`);
      now = labelled(now);
      assert.deepEqual([said(now), said(reopened(JSON.parse(JSON.stringify(now.said)), catalog))], [[], []], `${board} ${id}`);
    }
    for (const { ref } of now.said.parts) {
      now = removePart(now, ref, catalog);
      assert.deepEqual(said(now), [], `${board} without ${ref}`);
    }
  }
  const servo = labelled(start('ARDUINO-UNO', 'SG90'));
  assert.deepEqual(said(answer(servo, 'M1', { jumpers: { power: 'battery' } }, catalog)), []);
});

test('once it was opened in Build, what moved since then is said until it is closed, and no longer than it is so', () => {
  const said = (now: Connected) => openNotices(now, catalog).map((n) => n.message);
  const one = opened(answer(labelled(start('ARDUINO-UNO', 'SG90', 'HC-SR04')), 'M1', { jumpers: { power: 'board' } }, catalog));
  assert.deepEqual(said(one), []);
  const both = ['Micro servo 1 now runs from the 6 V battery. Its red wire moves.', 'The rails changed. Take the old wires off first.'];
  const two = addParts(one, ['SG90'], catalog);
  assert.deepEqual(said(two), both);
  assert.deepEqual(said(addParts(one, ['L9110S', 'TT-MOTOR'], catalog)), [both[0].replace('Micro servo 1', 'The micro servo'), both[1]]);
  // The answer for the new one, one more part and a page that is loaded again leave it there.
  const more = reopened(JSON.parse(JSON.stringify(labelled(addParts(labelled(two), ['DHT11'], catalog)).said)), catalog);
  assert.deepEqual(said(more), both);
  // Closed, it stays so; the build is given it all the same.
  const closed = closeNotices(more, catalog);
  assert.deepEqual([said(closed), movedIn(closed, catalog).map((n) => n.message)], [[], both]);
  assert.deepEqual([said(reopened(closed.said, catalog)), said(addParts(closed, ['KY-020'], catalog))], [[], []]);
  // As it was built: there is nothing to say.
  assert.deepEqual(said(removePart(two, 'M2', catalog)), []);
  // Opened in Build again, that is the one it is held against from then on: also on the way back.
  const again = opened(labelled(two));
  assert.deepEqual([said(again), said(removePart(again, 'M2', catalog))], [[], ['The micro servo now runs from the 5V pin. Its red wire moves.', both[1]]]);
  // Another board, or all over again, is a new start.
  assert.deepEqual([said(pickBoard(more, 'RPI-PICO', catalog)), pickBoard(more, 'RPI-PICO', catalog).said.built, nothing(catalog).said.built], [[], undefined, undefined]);
});

test('the build says what moved at its first step and before the power goes on, and opening it is what counts as built', () => {
  const source = (file: string) => readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8');
  const card = source('build/StepCard.tsx');
  assert.match(card, /\{index === 0 && moved\.length > 0 && <FindingList checks=\{movedChecks\(moved\)\} \/>\}/);
  assert.match(card, /step\.checklist && findings\.length \+ moved\.length > 0 && <FindingList checks=\{\[\.\.\.movedChecks\(moved\)/);
  // From the Connect screen, and by way of Check.
  assert.equal(source('App.tsx').match(/keepBuilt\(/g)!.length, 2);
  assert.doesNotMatch(source('connect/ConnectScreen.tsx'), /keepBuilt/);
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

const spotsOf = (now: Connected) => {
  const { package: pack, pins } = boards.find((b) => b.id === now.said.board)!.chip!;
  const face = faceOf(pack, pins);
  return { face, pack, spots: new Map<string, PinSpot>(pins.map((p) => [`U1.${p.name}`, face.at.get(p.number)!])) };
};

test('a motor is beside its driver, and a part that comes sends none that has its wires to the other side', () => {
  const was: Was = new Map();
  const side = (now: Connected) => {
    const b = bench(now);
    const s = arrange(b.tiles, b.cables, spotsOf(now).spots, was);
    return new Map([...s.left.map((t) => [t.ref, 'left'] as const), ...s.right.map((t) => [t.ref, 'right'] as const)]);
  };
  let now = labelled(start('ARDUINO-UNO', 'L9110S', 'HC-SR04', 'TT-MOTOR'));
  const first = side(now);
  assert.equal(first.get('M1'), first.get('U2'));
  for (const more of [['SG90', 'TT-MOTOR'], ['OLED-SSD1306'], ['DHT11', 'HC-SR501']]) {
    now = labelled(addParts(now, more, catalog));
    const then = side(now);
    for (const [ref, at] of first) assert.equal(then.get(ref), at, ref);
  }
  assert.equal(side(now).get('M3'), first.get('U2'));
});

test('the tiles of the picture have the labels they had, in whatever order', () => {
  const now = labelled(start('ARDUINO-UNO', 'L298N', 'TT-MOTOR', 'TT-MOTOR', 'HC-SR04', 'OLED-SSD1306'));
  const b = bench(now);
  const { spots } = spotsOf(now);
  const said = (tiles: typeof b.tiles) => tiles.map((t) => [t.ref, [...t.chips, ...t.places].map((c) => c.key).sort().join()].join(' ')).sort();
  const was = said(b.tiles);
  const s = arrange(b.tiles, b.cables, spots, new Map());
  assert.deepEqual(said([...s.left, ...s.right]), was);
  // The bench itself, which the table is made from, stays as it is.
  assert.deepEqual(b, bench(now));
});

test('no two signals have one colour while there is another, and a wire known by its colour has that', () => {
  const labels = new Set(modules.flatMap((m) => (m.chip!.module!.sets ?? []).flatMap((x) => Object.values(x.labels))));
  for (const word of ['red', 'brown', 'orange', 'yellow', 'white', 'black', 'blue', 'green', 'grey', 'purple']) if (labels.has(word)) assert.ok(NAMED[word], word);
  assert.ok(!SIGNALS.some((c) => Object.values(NAMED).includes(c)) && new Set(SIGNALS).size === SIGNALS.length);
  for (const have of [EIGHT, ['ARDUINO-UNO', 'L298N', 'TT-MOTOR', 'TT-MOTOR', 'HC-SR04', 'SG90'], ['ESP32-DEVKITC', 'HC-SR04', 'OLED-SSD1306', 'DHT11', 'SG90']]) {
    const now = labelled(start(...have));
    const of = new Map<string, string>();
    for (const c of bench(now).cables) {
      const label = c.from.startsWith('M') && now.result.wires.flatMap((g) => g.rows.map((r) => [`${g.ref}.${r.pin}`, r.label])).find(([k]) => k === c.from)?.[1];
      if (label && NAMED[label]) assert.equal(c.colour, NAMED[label]);
      else if (SIGNALS.includes(c.colour)) {
        assert.ok(!of.has(c.colour) || of.get(c.colour) === c.to, `${have}: ${c.to} and ${of.get(c.colour)}`);
        of.set(c.colour, c.to);
      }
    }
    assert.ok(of.size >= 4);
  }
  // 3.3 V has a stripe, 5 V has none.
  const cables = bench(labelled(start('ARDUINO-UNO', 'OLED-SSD1306', 'HC-SR04'))).cables;
  assert.deepEqual(cables.filter((c) => c.colour === PLUS).map((c) => [c.to, !!c.low]).sort(), [['U1.3V3', true], ['U1.5V', false]]);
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
  // Two that go to one pin from one side are one line, with a dot where they join.
  assert.equal(lane('c'), lane('f'));
  assert.equal(joinsOf([lines.get('c')!, lines.get('f')!]).length, 1);
  assert.equal(joinsOf([lines.get('a')!]).length, 0);
  assert.equal(tangle(strands.map((s) => ({ net: JSON.stringify(s.to), points: lines.get(s.key)! }))).shared, 0);
});

test('a label past the edge of the board has a straight way over to its pin', () => {
  const lines = loom([{ key: 'a', from: chip('right', 730, 40), to: pin('7', 520, 'top') }, { key: 'b', from: chip('right', 730, 64), to: pin('4', 580, 'top') }, { key: 'c', from: chip('left', 190, 430), to: pin('5V', 450, 'bottom') }], room);
  assert.deepEqual([...lines.values()].map((p) => p.length), [3, 3, 3]);
});

// The page as styles.css and Bench.tsx lay it out: the tiles beside the board, their labels so far apart, and room for
// the lanes and the resistors.
const laidOut = new Map<string, ReturnType<typeof layOut>>();
function pageOf(now: Connected, page?: number) {
  const key = JSON.stringify([now.said, page]);
  if (!laidOut.has(key)) laidOut.set(key, layOut(now, page));
  return laidOut.get(key)!;
}
function layOut(now: Connected, PAGE = 884) {
  const b = bench(now);
  const { face, pack, spots } = spotsOf(now);
  const resisted = b.cables.flatMap((c) => (c.by ? [{ ...c, by: c.by, tile: c.refs[0] }] : []));
  const sides = arrange(b.tiles, b.cables, spots, new Map());
  const space = (side: ChipEnd['side']) => resistorRoom(resisted.filter((r) => sides[side].some((t) => t.ref === r.tile)));
  const pad = (side: 'left' | 'right') => {
    const own = new Set(sides[side].map((t) => t.ref));
    return own.size ? 2 * EDGE + STEP * Math.min(8, Math.max(4, new Set(b.cables.filter((c) => own.has(c.refs[0])).map((c) => c.to)).size - 1)) + space(side) : 34;
  };
  const ends = new Map<string, ChipEnd>();
  const tiles: { x0: number; x1: number; y0: number; y1: number }[] = [];
  const pitchOf = (ref: string) => (resisted.some((r) => r.tile === ref && r.split) ? 34 : 24);
  const labels = (t: (typeof b.tiles)[number]) => [...t.chips, ...t.places];
  const highOf = (t: (typeof b.tiles)[number]) => Math.max(112, labels(t).length * pitchOf(t.ref) + 14);
  const used = (list: typeof b.tiles) => list.reduce((n, t) => n + highOf(t) + 10, -10);
  const full = Math.max(476, used(sides.left), used(sides.right));
  const most = Math.min(face.wide * 2 * 19, (345 * face.wide) / face.high);
  // One alone comes as near as its wires let it, and what is left over is at both ends.
  const spare = b.tiles.length === 1 ? Math.max(0, PAGE - 196 - Math.round(most) - pad('left') - pad('right')) / 2 : 0;
  const edge = { left: spare + (sides.left.length ? 196 : 0), right: PAGE - spare - (sides.right.length ? 196 : 0) };
  const [from, to] = [edge.left + pad('left'), edge.right - pad('right')];
  const w = Math.min(most, to - from);
  const h = (w * face.high) / face.wide;
  const x0 = (from + to - w) / 2;
  let y0 = (full - h) / 2;
  for (const side of ['left', 'right'] as const) {
    const list = sides[side];
    const of = (pull: string) => list.filter((t) => t.pull === pull);
    // What is left over is before the first that is not at the top, and before the first at the foot.
    const breaks = [of('middle').length && list.findIndex((t) => t.pull === 'middle'), of('bottom').length && list.findIndex((t) => t.pull === 'bottom')];
    const auto = Number(of('middle').length > 0) + Number(of('bottom').length > 0 || of('middle').length > 0);
    let y = 0;
    list.forEach((t, i) => {
      if ((t.pull === 'middle' && i === breaks[0]) || (t.pull === 'bottom' && i === breaks[1])) y += (full - used(list)) / Math.max(1, auto);
      const high = highOf(t);
      tiles.push(side === 'left' ? { x0: spare, x1: edge.left, y0: y, y1: y + high } : { x0: edge.right, x1: PAGE - spare, y0: y, y1: y + high });
      const all = labels(t);
      all.forEach((c, k) => ends.set(c.key, { side, x: edge[side], y: y + high / 2 + (k - (all.length - 1) / 2) * pitchOf(t.ref) }));
      y += high + 10;
    });
  }
  const rowOf = (to: string) => spots.get(to)?.row;
  y0 += liftOf(b.cables.flatMap((c) => (rowOf(c.to) ? [{ side: ends.get(c.from)!.side, y: ends.get(c.from)!.y, row: rowOf(c.to)! }] : [])), { y0, y1: y0 + h });
  const pitch = w / (face.wide * 2);
  const pins = new Map(boards.find((x) => x.id === now.said.board)!.chip!.pins.map((p): [string, PinEnd] => {
    const at = face.at.get(p.number)!;
    return [`U1.${p.name}`, { pin: p.name, row: at.row, x: x0 + w / 2 + at.x * pitch, y: y0 + h / 2 + at.y * pitch }];
  }));
  const { cables } = b;
  const strands = cables.map((c): Strand => ({ key: c.key, from: ends.get(c.from)!, to: pins.get(c.to) ?? ends.get(c.to)! }));
  const board = { x0, y0, x1: x0 + w, y1: y0 + h };
  const lines = loom(strands, {
    board,
    left: [edge.left + (sides.left.length ? space('left') : 0), x0],
    right: [x0 + w, edge.right - (sides.right.length ? space('right') : 0)],
    above: [Math.max(0, y0 - 84), y0],
    below: [y0 + h, y0 + h + 84],
  });
  const chips = b.tiles.flatMap((t) => t.chips.map((c) => ({ tile: t.ref, at: ends.get(c.key)!, ground: c.colour === GROUND })));
  return { lines, on: resistorsOn(resisted.map((r) => ({ ...r, from: ends.get(r.from)! })), chips), resisted, cables, board, tiles, ends, sides, pitch, printedUp: pack.type === 'UNO' };
}

// How many times wires to different places cross, how long all of them are, and how many run along one line.
function tangle(wires: { net: string; points: Pt[] }[]) {
  const pieces = wires.flatMap(({ net, points }) => points.slice(1).map((b, i) => {
    const a = points[i];
    return { net, up: a.x === b.x, x0: Math.min(a.x, b.x), x1: Math.max(a.x, b.x), y0: Math.min(a.y, b.y), y1: Math.max(a.y, b.y) };
  }));
  const [crossings, shared] = [new Set<string>(), new Set<string>()];
  for (const [i, a] of pieces.entries()) for (const b of pieces.slice(0, i)) {
    if (a.net === b.net) continue;
    const nets = [a.net, b.net].sort().join(' ');
    if (a.up === b.up) {
      const [apart, along] = a.up ? [Math.abs(a.x0 - b.x0), Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0)] : [Math.abs(a.y0 - b.y0), Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)];
      if (apart < 2 && along > 0) shared.add(nets);
    } else {
      const [v, h] = a.up ? [a, b] : [b, a];
      if (v.x0 > h.x0 && v.x0 < h.x1 && h.y0 > v.y0 && h.y0 < v.y1) crossings.add(`${nets} ${Math.round(v.x0)} ${Math.round(h.y0)}`);
    }
  }
  return { crossings: crossings.size, length: Math.round(pieces.reduce((n, p) => n + p.x1 - p.x0 + p.y1 - p.y0, 0)), shared: shared.size };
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
  for (const have of sets) {
    const { lines, on, resisted } = pageOf(labelled(start(...have)));
    const what = have.join(', ');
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
        assert.equal(stub[0].y, first[0].y, what);
        assert.ok((stub[0].x - first[0].x) * (stub[0].x - first[1].x) < 0, `${what}: it leaves the wire on its first piece`);
        // Beside the board it goes to the ground label next to it: over no wire on the way.
        const own = r.key.slice(0, r.key.indexOf('.') + 1);
        const between = [...lines].filter(([k]) => k !== r.key && k.startsWith(own)).map(([, p]) => p[0].y).filter((y) => (y - stub[0].y) * (y - stub[1].y) < 0);
        assert.equal(between.length, 0, `${what}: ${r.key} to ground goes over another wire`);
        // Past the first resistor where that is before the pin, and before it where that is before the module.
        assert.equal(Math.abs(stub[0].x - first[0].x) > Math.abs(symbols[0].at.x - first[0].x), r.split === 'pin', what);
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

const EIGHT = ['ARDUINO-UNO', 'HC-SR04', 'OLED-SSD1306', 'DHT11', 'SG90', 'HC-SR501', 'RELAY-MODULE', 'FC-51', 'KY-037'];

// Every board with every module, each two of the usual ones, and up to eight.
const USUAL = ['HC-SR04', 'DHT11', 'OLED-SSD1306', 'SG90', 'HC-SR501', 'RELAY-MODULE', 'L298N', 'HC-05', 'RGB-LED', 'KY-037'];
const PAIRS = boards.flatMap((b) => USUAL.flatMap((m, i) => USUAL.slice(i).map((n) => [b.id, m, n])));
const MANY = boards.flatMap((b) => [3, 4, 5, 6, 7, 8].map((n) => [b.id, ...EIGHT.slice(1, n + 1)]));

test('no wire goes through a tile or over the board, and no two along one line', () => {
  for (const have of [...boards.flatMap((b) => offeredIn(library).map((m) => [b.id, m.id])), ...PAIRS, ...MANY]) {
    const what = have.join(', ');
    const { lines, cables, board, tiles } = pageOf(labelled(start(...have)));
    const wires = cables.map((c) => ({ net: c.to, points: lines.get(c.key)! }));
    assert.equal(tangle(wires).shared, 0, what);
    for (const { key, to } of cables) {
      const points = lines.get(key)!;
      // Three to a pin, and one more between two sides of it.
      const across = !to.startsWith('U1.') && points[0].x !== points.at(-1)!.x;
      assert.ok(points.length <= (across ? 6 : 5), `${what}: ${key} has ${points.length - 2} corners`);
      for (let i = 1; i < points.length; i++) {
        const [a, b] = [points[i - 1], points[i]];
        const box = { x0: Math.min(a.x, b.x), x1: Math.max(a.x, b.x), y0: Math.min(a.y, b.y), y1: Math.max(a.y, b.y) };
        const over = (r: typeof box) => box.x1 > r.x0 + 0.5 && box.x0 < r.x1 - 0.5 && box.y1 > r.y0 + 0.5 && box.y0 < r.y1 - 0.5;
        assert.ok(!tiles.some(over), `${what}: ${key} goes through a tile`);
        // Only the last piece, onto its pin, is on the board.
        if (i < points.length - 1) assert.ok(!over(board), `${what}: ${key} is over the board`);
      }
    }
  }
});

// Two corners of a wire closer together than BEND: the piece between them is neither the one from its label nor the one
// onto its pin.
// Two that come to one pin from either side, all but level: together they look like one.
const uneven = (wires: Pt[][]): boolean => {
  const over = wires.filter((p) => p.length > 2 && p.at(-1)!.x === p.at(-2)!.x).map((p) => ({ x: p.at(-1)!.x, y: p.at(-2)!.y, left: p.at(-3)!.x < p.at(-1)!.x }));
  return over.some((a) => over.some((b) => a.left !== b.left && Math.abs(a.x - b.x) < 0.01 && Math.abs(a.y - b.y) > 0.02 && Math.abs(a.y - b.y) < BEND - 0.01));
};
const kinks = (points: Pt[]): number => points.slice(1).filter((b, i) => i > 0 && i < points.length - 2 && Math.abs(b.x - points[i].x) + Math.abs(b.y - points[i].y) < BEND - 0.01).length;
// Always the same numbers.
const counted = (seed: number) => () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;

test('no wire has a kink: two corners closer than there is room for', () => {
  assert.equal(BEND, 12);
  const ids = offeredIn(library).map((m) => m.id);
  const next = counted(20261226);
  const one = <T>(of: readonly T[]): T => of[Math.floor(next() * of.length)];
  const random = Array.from({ length: 60 }, () => [one(boards).id, ...Array.from({ length: 3 + Math.floor(next() * 5) }, () => one(ids))]);
  const OWN = ['ARDUINO-UNO', 'KY-037', 'L9110S', 'TT-MOTOR'];
  let seen = 0;
  const look = (have: string[], pages: number[]) => {
    const now = labelled(start(...have));
    for (const page of pages) {
      const { lines, cables, ends } = layOut(now, page);
      for (const c of cables) {
        const [points, from, to] = [lines.get(c.key)!, ends.get(c.from)!, ends.get(c.to)];
        const what = `${have.join(', ')} at ${page}: ${c.key}`;
        assert.equal(kinks(points), 0, `${what} ${JSON.stringify(points)}`);
        // It still starts in the middle of its label.
        assert.ok(Math.abs(points[0].x - from.x) < 0.02 && Math.abs(points[0].y - from.y) < 0.02, what);
        if (to) assert.ok(Math.abs(points.at(-1)!.y - to.y) < 0.02, what);
        seen++;
      }
      for (const place of new Set(cables.map((c) => c.to))) assert.ok(!uneven(cables.filter((c) => c.to === place).map((c) => lines.get(c.key)!)), `${have.join(', ')} at ${page}: ${place}`);
    }
  };
  for (const have of [OWN, ...boards.flatMap((b) => ids.map((m) => [b.id, m])), ...MANY, ...random]) look(have, [884, 940, 1067, 1100]);
  // Every two modules there are, each two on one board or more: all of them on every board take minutes.
  for (const [k, b] of boards.entries()) for (const [i, m] of ids.entries()) for (const [j, n] of ids.slice(i).entries()) if ((i + j) % 4 === k % 4) look([b.id, m, n], [1067]);
  assert.ok(seen > 12000, String(seen));
});

test('the whole diagram is drawn as large as fits, never too small to read, and then the stage is longer', () => {
  assert.deepEqual([fitOf(500, 700), fitOf(700, 700), fitOf(1000, 800), fitOf(984, 720)], [1, 1, 0.8, 0.73]);
  assert.equal(SMALLEST, 0.7);
  // What it is not made smaller for, the stage is longer by.
  assert.equal(fitOf(2000, 500), SMALLEST);
  for (let high = 480; high < 2600; high += 37) for (const room of [420, 544, 724, 904]) {
    const fit = fitOf(high, room);
    assert.ok(fit >= SMALLEST && fit <= 1 && (high * fit <= room || fit === SMALLEST), `${high} in ${room}`);
  }
});

test('every card and every wire is inside the diagram, on the page and in the picture, with up to twelve modules', () => {
  const ids = offeredIn(library).map((m) => m.id);
  const next = counted(12);
  const one = <T>(of: readonly T[]): T => of[Math.floor(next() * of.length)];
  const random = Array.from({ length: 30 }, () => [one(boards).id, ...Array.from({ length: 4 + Math.floor(next() * 9) }, () => one(ids))]);
  const OWNERS = ['ESP32-DEVKITC', 'DHT11', 'DHT11', 'HC-SR04', 'HC-SR04', 'HC-SR04', 'HC-SR04', 'DHT11', 'DHT11', 'HC-SR501', 'HC-SR04', 'HC-SR04'];
  for (const have of [OWNERS, ...boards.flatMap((b) => ids.map((m) => [b.id, m])), ...PAIRS, ...MANY, ...random]) {
    const now = labelled(start(...have));
    const what = have.join(', ');
    const inside = (p: Pt, wide: number, from: number, to: number) => assert.ok(p.x >= 0 && p.x <= wide && p.y >= from && p.y <= to, `${what}: ${JSON.stringify(p)} is not in ${wide} x ${to}`);
    for (const page of have.length > 3 ? [884, 1067] : [1067]) {
      const { lines, tiles, board } = layOut(now, page);
      // No wire runs up or down right along a tile.
      for (const points of lines.values()) for (let i = 1; i < points.length; i++) {
        const [a, b] = [points[i - 1], points[i]];
        if (a.x === b.x) for (const t of tiles) if (Math.min(a.y, b.y) < t.y1 && Math.max(a.y, b.y) > t.y0) assert.ok(Math.min(Math.abs(a.x - t.x0), Math.abs(a.x - t.x1)) > EDGE - 1.5, `${what}: a wire along a tile`);
      }
      // As high as its columns, and there are 12 pixels more on every side of it.
      const high = Math.max(476, ...tiles.map((t) => t.y1));
      assert.ok(Math.max(0, ...tiles.map((t) => t.x1)) <= page && Math.min(0, ...tiles.map((t) => t.y0)) >= 0 && board.y0 > 0 && board.y1 < high, what);
      for (const points of lines.values()) for (const p of points) inside(p, page, -12, high + 12);
    }
    const drawn = bench(now);
    const sheet = sheetOf(drawn, boards.find((b) => b.id === now.said.board)!.chip!);
    assert.deepEqual(sheet.cards.map((c) => c.tile.ref).sort(), drawn.tiles.map((t) => t.ref).sort(), what);
    for (const c of sheet.cards) assert.ok(c.x >= 0 && c.x + CARD <= sheet.wide && c.y >= 0 && c.y + c.high <= sheet.high + 0.01, `${what}: ${c.tile.name}`);
    // Every wire is there, from its label to its pin, with no kink and inside the page.
    const wires = sheet.nets.flatMap((n) => n.wires);
    assert.equal(wires.length, drawn.cables.length, what);
    for (const n of sheet.nets) assert.ok(!uneven(n.wires.map((w) => w.points)), `${what}: ${n.wires[0].cable.to}`);
    for (const w of wires) {
      assert.equal(kinks(w.points), 0, `${what}: ${w.cable.key}`);
      for (const p of w.points) inside(p, sheet.wide, -12, sheet.high + 12);
    }
    // And in words: each wire of the table once, by name.
    const blocks = wireList(now.result, drawn, new Map());
    const groups = blocks.flatMap((b) => b.group ?? []);
    const needs = blocks.flatMap((b) => b.needs ?? []);
    assert.deepEqual([...groups.map((g) => g.name), ...drawn.extras.map((x) => x.name)].sort(), drawn.tiles.map((t) => t.name).sort(), what);
    for (const g of now.result.wires) {
      const said = groups.find((x) => x.name === g.name)!.rows;
      assert.deepEqual(new Set(said.map((r) => r.at)), new Set(g.rows.map((r) => r.at)), `${what}: ${g.name}`);
    }
    // What else is needed is one block, the last: the battery, the resistors and the wires to buy.
    assert.deepEqual(needs.map((n) => n.name), [...drawn.extras.map((x) => x.name), ...(now.result.added.some((p) => p.kind === 'resistor') ? ['Resistors'] : []), ...(now.result.femaleWires ? ['Jumper wires'] : [])], what);
    assert.ok(blocks.filter((b) => b.needs).length <= 1 && blocks.findIndex((b) => b.needs) === (needs.length ? blocks.length - 1 : -1));
    for (const g of [...groups, ...needs]) for (const r of g.rows) assert.doesNotMatch(`${g.name} ${r.label} ${r.at}`, /(?<![\w-])(?:U|M|R|BT)\d+(?![\w-])|undefined/, what);
    // Each block is whole in one column, and no column is longer than another by more than a block.
    const columns = columnsOf(blocks);
    assert.equal(columns.length, COLUMNS);
    assert.deepEqual(new Set(columns.flat()), new Set(blocks));
    assert.equal(columns.flat().length, blocks.length);
    const high = columns.map((c) => c.reduce((n, b) => n + highOf(b) + GAP, 0));
    assert.ok(Math.max(...high) - Math.min(...high) <= Math.max(...blocks.map(highOf)) + GAP, what);
  }
});

test('the picture is made on the page: nothing is fetched or counted for it', () => {
  for (const file of ['connect/picture.ts', 'connect/sheet.ts', 'savePng.ts']) assert.doesNotMatch(readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8'), /fetch\(|https?:|counted/, file);
});

test('the picture beside the board is as it was agreed on', () => {
  // Which side, in what order, with which labels, and every corner of every wire. A change here is one that shows.
  const alone: string[] = [];
  const said = [...boards.flatMap((b) => offeredIn(library).map((m) => [b.id, m.id])), ...PAIRS, ...MANY].flatMap((have) => {
    const now = labelled(start(...have));
    const { lines, sides } = pageOf(now);
    const side = (e: 'left' | 'right') => sides[e].map((t) => `${t.ref} ${t.pull} ${[...t.chips, ...t.places].map((c) => c.key)}`);
    const all = [have.join(), side('left').join('; '), side('right').join('; '), ...[...lines].map(([key, points]) => `${key} ${points.map((p) => `${Math.round(p.x)} ${Math.round(p.y)}`)}`)].join('\n');
    if (sides.left.length + sides.right.length > 1) return [all];
    alone.push(all);
    return [];
  });
  const print = (texts: string[]) => createHash('sha256').update(texts.join('\n')).digest('hex').slice(0, 16);
  // One module alone, which was brought nearer after the others were agreed on. Recorded anew on 26 December: other pins
  // on the ESP32 boards, whose SPI pins are kept for last, and a battery for the servo next to three modules or more.
  // And once more that day: no wire has a kink, so some lanes are elsewhere, and the board up to 12 pixels higher or lower.
  // On 29 December twelve modules were added, and no picture of the others changed.
  assert.deepEqual([print(said), print(alone)], ['c512d1dc2b210d28', '6e0517ccd19156f7']);
});

test('the wires cross far less than they did, and are no longer', () => {
  // What the lanes before these came to for the same parts on the same page: crossings, and length in pixels.
  const BEFORE = { pairs: { crossings: 2199, length: 733288 }, many: { crossings: 1264, length: 238475 } };
  const sum = (sets: string[][]) => sets.map((have) => {
    const { lines, cables } = pageOf(labelled(start(...have)));
    return tangle(cables.map((c) => ({ net: c.to, points: lines.get(c.key)! })));
  }).reduce((a, b) => ({ crossings: a.crossings + b.crossings, length: a.length + b.length }), { crossings: 0, length: 0 });
  const [pairs, many] = [sum(PAIRS), sum(MANY)];
  console.log(`# pairs ${JSON.stringify(BEFORE.pairs)} -> ${JSON.stringify(pairs)}, three to eight ${JSON.stringify(BEFORE.many)} -> ${JSON.stringify(many)}`);
  assert.ok(pairs.crossings < BEFORE.pairs.crossings / 2 && many.crossings < BEFORE.many.crossings / 2);
  assert.ok(pairs.length <= BEFORE.pairs.length && many.length <= BEFORE.many.length);
});

test('the name at a pin stays in its own place, clear of its neighbours', () => {
  for (const b of boards) {
    const { pitch, printedUp } = pageOf(labelled(start(b.id, ...EIGHT.slice(1))));
    const tags = [...tagsOf(['3.3V', 'GND', '7'], pitch, printedUp).values()];
    for (const t of tags) assert.ok((t.upright ? t.high : t.long) <= pitch, `${b.id} ${pitch}`);
    assert.equal(new Set(tags.map((t) => t.upright)).size, 1);
  }
});

// --- what is lit ---

test('a click keeps a module lit, and the same again, an empty place or Escape shows all', () => {
  const run = (...acts: Act[]) => acts.reduce(after, {});
  const over = (what: string): Act => ({ do: 'over', what });
  const tap = (what: string): Act => ({ do: 'tap', what });
  // The mouse only looks: away again, nothing is lit.
  assert.equal(litOf(run(over('U2'))), 'U2');
  assert.equal(litOf(run(over('U2'), over('U2.Trig'), { do: 'out', back: 'U2' })), 'U2');
  assert.equal(litOf(run(over('U2'), { do: 'out' })), undefined);
  // Kept, it stays lit wherever the mouse goes.
  assert.equal(litOf(run(over('U2'), tap('U2'), { do: 'out' }, over('U3'))), 'U2');
  assert.equal(litOf(run(tap('U2'), over('U3'), { do: 'out' })), 'U2');
  assert.equal(litOf(run(tap('U2'), tap('U3'))), 'U3');
  // Let go: also with the mouse still on it.
  assert.deepEqual(run(over('U2'), tap('U2'), tap('U2')), {});
  assert.deepEqual(run(over('U2'), tap('U2'), over('U3'), { do: 'clear' }), {});
  // A wire that is opened is lit until it is closed, unless something else was clicked since.
  assert.deepEqual(run(tap('U2'), { do: 'keep', what: 'U3.SDA' }, { do: 'let', what: 'U3.SDA' }), {});
  assert.equal(litOf(run({ do: 'keep', what: 'U3.SDA' }, tap('U2'), { do: 'let', what: 'U3.SDA' })), 'U2');
  // On a phone the block that is scrolled to takes over from the one that was tapped.
  assert.equal(litOf(run(tap('U2'), { do: 'read', what: 'U3' })), 'U3');
  // Taken away, it is not lit any more.
  assert.deepEqual(run(tap('U2'), { do: 'only', there: (x) => x !== 'U2' }), { kept: undefined, over: undefined });
});

test('what is lit is told only when it changes, and which wires it is', () => {
  const picker = pickerOf();
  let told = 0;
  const stop = picker.listen(() => told++);
  picker.act({ do: 'over', what: 'U2' });
  picker.act({ do: 'over', what: 'U2' });
  picker.act({ do: 'tap', what: 'U2' });
  picker.act({ do: 'only', there: () => true });
  picker.act({ do: 'clear' });
  picker.act({ do: 'clear' });
  assert.equal(told, 3);
  stop();
  picker.act({ do: 'tap', what: 'U3' });
  assert.equal(told, 3);
  const { cables } = bench(labelled(start('ARDUINO-UNO', 'HC-SR04', 'DHT11')));
  const lit = (what?: string) => cables.filter((c) => isLit(c, what)).map((c) => c.from).sort();
  assert.equal(lit().length, cables.length);
  assert.deepEqual(lit('U2'), ['U2.Echo', 'U2.GND', 'U2.Trig', 'U2.VCC']);
  assert.deepEqual(lit('U2.Trig'), ['U2.Trig']);
  // A pin that several share lights all of them.
  const shared = cables.map((c) => c.to).find((to, i, all) => all.indexOf(to) !== i)!;
  assert.deepEqual(lit(shared), cables.filter((c) => c.to === shared).map((c) => c.from).sort());
  assert.deepEqual([tileIn('U2'), tileIn('U2.Trig'), tileIn('U2>MOTOR A'), tileIn('U1.D7'), tileIn()], ['U2', 'U2', 'U2', undefined, undefined]);
});

test('what is lit never lays the wires out again', () => {
  const source = readFileSync(new URL('../src/connect/Bench.tsx', import.meta.url), 'utf8');
  // Only what is drawn for it alone listens to it: neither the stage nor the wires under it.
  const part = (from: string, to: string) => source.slice(source.indexOf(from), source.indexOf(to));
  assert.doesNotMatch(part('const Wires = memo(', 'function Picture('), /useLit|useKept/);
  assert.doesNotMatch(source.slice(source.indexOf('export const Bench = memo(')), /useLit|useKept/);
  assert.doesNotMatch(readFileSync(new URL('../src/connect/ConnectScreen.tsx', import.meta.url), 'utf8'), /useLit|useKept/);
  assert.equal(source.match(/\bloom\(/g)!.length, 1);
});

test('twelve modules are laid out in little time', () => {
  const now = labelled(start('ESP32-DEVKITC', 'HC-SR04', 'DHT11', 'HC-SR501', 'OLED-SSD1306', 'KY-037', 'FC-51', 'RELAY-MODULE', 'SW-420', 'KY-023', 'RGB-LED', 'HC-SR04', 'DHT11'));
  layOut(now);
  const took = Array.from({ length: 5 }, () => {
    const from = performance.now();
    layOut(now);
    return performance.now() - from;
  }).sort((a, b) => a - b)[2];
  console.log(`# twelve modules arranged and wired in ${took.toFixed(1)} ms`);
  // Far more than it takes, for a slow machine with other work: this is for a change that makes it many times slower.
  assert.ok(took < 1000, String(took));
});

test('on a phone the names of the pins are side by side, each as near its pin as they fit', () => {
  const next = counted(7);
  for (let n = 0; n < 400; n++) {
    const flags = Array.from({ length: 1 + Math.floor(next() * 7) }, () => ({ x: next() * 320, wide: 26 + next() * 16 }));
    const at = spread(flags, 320);
    const order = flags.map((f, i) => ({ ...f, at: at[i] })).sort((a, b) => a.x - b.x);
    order.forEach((f, i) => {
      assert.ok(f.at - f.wide / 2 >= -0.01 && f.at + f.wide / 2 <= 320.01);
      if (i) assert.ok(f.at - f.wide / 2 - (order[i - 1].at + order[i - 1].wide / 2) >= 4.99);
    });
  }
  assert.deepEqual(spread([{ x: 100, wide: 30 }, { x: 200, wide: 30 }], 320), [100, 200]);
  assert.deepEqual(spread([], 320), []);
});

// --- what it says ---

test('a button is one or two words, and all else is one short plain sentence', () => {
  const plain = (s: string) => assert.doesNotMatch(s, /[\u2012-\u2015!]|\p{Extended_Pictographic}/u, s);
  for (const s of Object.values(texts.BUTTONS)) {
    plain(s);
    assert.ok(s.split(' ').length <= 2, s);
  }
  const word = 'w'.repeat(200);
  const says = [...Object.values(texts.SAYS), texts.unknownSaid(word), texts.notModuleSaid(word), texts.resistorsSaid(['1k', '2k']), texts.resistorsSaid(['1k', '2k', '1k', '2k']), texts.jumpersSaid(1), texts.jumpersSaid(24), ...modules.flatMap((m) => [texts.goesToSaid(m.name), texts.showsSaid(m.name)])];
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

test('the picture, the table and the drawing on Check have the names of the parts, never their refs', () => {
  for (const [board, ...parts] of [['ARDUINO-UNO', 'L298N', 'TT-MOTOR', 'TT-MOTOR'], ['ESP32-DEVKITC', 'HC-SR04', 'HC-SR04'], ['RPI-PICO', 'SG90', 'SG90', 'RGB-LED']]) {
    const { said } = fromLink(nothing(catalog), [board, ...parts], catalog);
    const answers = Object.fromEntries(said.parts.map((p) => [p.ref, { labels: catalog.entry(p.part)!.module!.sets[0].id }]));
    const { result } = reopened({ ...said, answers }, catalog);
    const { tiles, extras } = benchOf(result, new Map());
    const shown = [...tiles.flatMap((t) => [t.name, ...t.chips.map((c) => c.label), ...t.places.map((c) => c.label)]), ...extras.flatMap((x) => [x.name, ...x.rows.flatMap((r) => [r.label, r.at])]), ...drawSchematic(result.circuit, catalog).parts.flatMap((g) => [g.name, g.value ?? ''])];
    for (const text of shown) assert.doesNotMatch(text, /(?<![\w-])(?:U|M|R|BT)\d+(?![\w-])/, `${board} ${parts}`);
    assert.equal(new Set(tiles.map((t) => t.name)).size, tiles.length);
  }
});
