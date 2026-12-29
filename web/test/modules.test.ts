// A module in the app: found in the list to draw with, drawn with its labels, and a page of its own
// that names no maker's datasheet.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createCatalog } from '../../core/src/catalog.ts';
import { emptyCircuit } from '../../core/src/circuit.ts';
import { pinsInWords } from '../../core/src/describe.ts';
import { addPart } from '../../core/src/edit.ts';
import { loadCatalogEntries, loadFixture, loadWaiting } from '../../core/test/helpers.ts';
import { drawSchematic } from '../src/check/schematic.ts';
import { answerTo, askWith } from '../src/build/prepare.ts';
import { find, libraryFindable } from '../src/parts/find.ts';
import { countOf, groupsOf, libraryOf } from '../src/parts/library.ts';
import { partPage } from '../src/static-pages.ts';

const catalog = createCatalog(loadCatalogEntries(), { minReviews: 2 });
const basics = JSON.parse(readFileSync(new URL('../../catalog/basics.json', import.meta.url), 'utf8'));
const library = libraryOf(basics, catalog.entries());
const sonar = library.find((i) => i.id === 'HC-SR04')!;
const modules = catalog.entries().filter((e) => e.module);
// With those that wait for their second reading and are not in the app yet.
const early = createCatalog(loadCatalogEntries(), { minReviews: 1 });
const withWaiting = libraryOf(basics, early.entries());

test('the part search finds it by its number and by what it does', () => {
  for (const text of ['HC-SR04', 'hcsr04', 'sr04', 'ultrasonic', 'distance', 'distance sensor']) assert.equal(find(library, text, libraryFindable)[0].id, 'HC-SR04', text);
  assert.deepEqual(groupsOf(library).find((g) => g.name === 'Modules')!.items.map((i) => i.id).sort(), modules.map((e) => e.id).sort());
  assert.ok(find(library, 'module', libraryFindable).slice(0, modules.length).every((i) => i.chip?.module));
});

test('the others are found by the words people use for them', () => {
  const words: Record<string, string[]> = {
    'KY-023': ['joystick', 'KY-023', 'ky023', 'thumbstick'],
    'HC-SR501': ['pir', 'motion', 'motion sensor', 'HC-SR501', 'sr501', 'movement'],
    'FC-51': ['obstacle', 'ir obstacle', 'fc-51', 'fc51', 'proximity'],
    'WATER-LEVEL': ['water', 'water sensor', 'water level', 'liquid'],
    'KY-040': ['encoder', 'rotary', 'KY-040', 'ky040'],
    'KY-037': ['sound sensor', 'KY-037', 'ky038', 'clap', 'noise'],
    'KY-026': ['flame', 'fire', 'flame sensor', 'KY-026', 'ky026'],
    'DHT11': ['dht11', 'DHT 11', 'humidity', 'temperature and humidity'],
    'LCD1602-I2C': ['lcd', 'lcd 1602', '1602', '16x2', 'character display', 'liquid crystal'],
    'OLED-SSD1306': ['oled', 'ssd1306', 'oled display', 'oled screen'],
    'TM1637': ['tm1637', '4 digit display', 'four digits'],
    'DS3231': ['ds3231', 'rtc', 'real time clock', 'date', 'calendar', 'zs-042'],
    'MPU-6050': ['mpu6050', 'gy-521', 'gyro', 'gyroscope', 'accelerometer'],
    'LINE-SENSOR': ['line', 'line sensor', 'line follower', 'tcrt5000', 'line tracking'],
    'TTP223': ['touch', 'touch sensor', 'ttp223'],
    'TT-MOTOR': ['motor', 'wheel', 'gear motor', 'dc motor', 'tt motor', 'tt', 'robot motor'],
    'SG90': ['servo', 'sg90', 'mg90', 'mg90s', 'servo motor', 'micro servo'],
    'L298N': ['l298n', 'l298', 'motor driver', 'h-bridge', 'driver'],
    'L9110S': ['l9110s', 'l9110'],
    'ULN2003-BOARD': ['stepper', 'stepper driver'],
    '28BYJ-48': ['28byj-48', '28byj'],
    'HC-05': ['bluetooth', 'hc-05', 'hc05', 'wireless'],
    'HC-06': ['hc-06', 'hc06'],
    'SPEED-SENSOR': ['speed', 'speed sensor', 'hc-020k', 'rpm'],
    'PCA9685': ['pca9685', 'servo driver', '16 channel'],
    'RELAY-MODULE': ['relay module', '5v relay module'],
    'BUZZER-MODULE': ['buzzer module', 'active buzzer module'],
    'WS2812-STRIP': ['led strip', 'neopixel', 'ws2812', 'ws2812b', 'strip'],
    'RC522': ['rfid', 'rc522', 'nfc', 'mfrc522', 'card reader'],
    'MAX7219-MATRIX': ['matrix', 'max7219', 'led matrix', 'dot matrix', '8x8'],
    'RGB-LED': ['rgb', 'rgb led', 'ky-016', 'ky009'],
    'SW-420': ['vibration', 'sw-420', 'sw420', 'shake'],
    'DS1302': ['ds1302'],
    'IR-RECEIVER': ['ir receiver', 'ky-022', 'remote control'],
    'KY-020': ['tilt', 'tilt switch', 'ky-020'],
    'MQ-2': ['gas', 'smoke', 'MQ-2', 'mq2', 'gas sensor'],
    'SOIL-CAPACITIVE': ['soil', 'moisture', 'plant', 'soil moisture', 'soil sensor', 'capacitive', 'capacitive soil moisture sensor', 'hw-390'],
    'DS1307': ['ds1307', 'tiny rtc'],
    'DS18B20': ['ds18b20', 'ky-001', 'one-wire'],
    'KY-004': ['ky-004', 'push button module', 'key switch module'],
    'KY-010': ['ky-010', 'photo interrupter', 'light barrier'],
    'KY-018': ['ky-018', 'photoresistor module', 'ldr module'],
    'KY-021': ['ky-021', 'mini reed switch'],
    'KY-024': ['ky-024', 'hall', 'hall sensor'],
    'KY-025': ['ky-025', 'reed switch', 'reed'],
    'KY-028': ['ky-028', 'thermistor sensor'],
    'KY-036': ['ky-036', 'metal touch'],
  };
  for (const [id, texts] of Object.entries(words)) for (const text of texts) assert.equal(find(library, text, libraryFindable)[0]?.id, id, text);
  const later: Record<string, string[]> = {
    'SOIL-MOISTURE': ['soil moisture sensor', 'fork', 'YL-69'],
  };
  for (const [id, texts] of Object.entries(later)) for (const text of texts) {
    assert.ok(!find(library, text, libraryFindable).some((i) => i.id === id), text);
    assert.equal(find(withWaiting, text, libraryFindable)[0]?.id, id, text);
  }
  const all = (text: string) => find(library, text, libraryFindable).map((i) => i.id);
  for (const id of ['TT-MOTOR', 'SG90', 'L298N', 'L9110S', 'HC-05', 'LINE-SENSOR']) assert.ok(all('robot').includes(id), id);
  // Whoever looks for a display gets the one that goes in the breadboard first, then the modules.
  for (const text of ['display', '7 segment', 'seven segment']) assert.equal(library.find((i) => i.id === all(text)[0])?.chip?.family, 'display', text);
  for (const [text, ids] of [['display', ['LCD1602-I2C', 'OLED-SSD1306', 'TM1637']], ['screen', ['LCD1602-I2C', 'OLED-SSD1306', 'TM1637']], ['7 segment', ['TM1637']], ['clock', ['DS3231', 'NE555P']], ['time', ['DS3231', 'NE555P', 'TM1637']], ['i2c', ['LCD1602-I2C', 'OLED-SSD1306', 'DS3231', 'MPU-6050']]] as const) {
    for (const id of ids) assert.ok(all(text).includes(id), `${text}: ${id}`);
  }
  // A button comes before what is touched.
  assert.equal(library.find((i) => i.id === all('button')[0])?.chip?.family, 'button');
  // Beside the parts that only measure how warm it is.
  assert.ok(find(library, 'temperature', libraryFindable).some((i) => i.id === 'DHT11'));
  // A microphone by itself comes first.
  for (const text of ['microphone', 'mic', 'sound']) assert.ok(find(library, text, libraryFindable).some((i) => i.id === 'KY-037'), text);
  // A potentiometer has a knob too, and comes first.
  assert.deepEqual(find(library, 'knob', libraryFindable).map((i) => i.chip?.family).slice(0, 2).sort(), ['module', 'potentiometer']);
});

test('modules are counted apart from the parts', () => {
  const parts = library.length - modules.length;
  assert.equal(countOf(library), `${parts} parts and ${modules.length} modules`);
  assert.equal(countOf([sonar]), '1 module');
  assert.equal(countOf(library.filter((i) => !i.chip?.module)), `${parts} parts`);
});

test('each module is drawn as a box with its labels, and its page says where they and its facts are from', () => {
  // Those with wires of their own or a socket have a test of their own.
  for (const e of early.entries().filter((x) => x.module && !x.pins.some((p) => p.end))) {
    const { circuit, ref } = addPart(emptyCircuit('Mine'), 'ic', undefined, e.id, e.family);
    const box = drawSchematic(circuit, early).parts.find((g) => g.name === ref)!;
    assert.deepEqual(box.pins.map((p) => p.name).sort(), e.pins.map((p) => p.labels![0]).sort(), e.id);
    assert.ok(box.pins.every((p) => p.number === undefined), e.id);
    const said = partPage(withWaiting.find((i) => i.id === e.id)!).html.replace(/<[^>]+>/g, '').replaceAll('&#39;', "'").replace(/\s+/g, ' ');
    assert.ok(said.includes("It has no maker's datasheet. Its pins are the labels on your board."), e.id);
    assert.ok(said.includes(e.note!), e.id);
    assert.doesNotMatch(said, /undefined|page NaN|with the datasheet/, e.id);
  }
  const page = (id: string) => partPage(withWaiting.find((i) => i.id === id)!).html.replace(/<[^>]+>/g, '').replaceAll('&#39;', "'").replace(/\s+/g, ' ');
  assert.ok(page('KY-023').includes("The voltages are from a seller's guide: ProtoSupplies' page on the board it sells."));
  assert.ok(page('HC-SR501').includes("The voltages are from a guide on the web: Last Minute Engineers' guide to the HC-SR501."));
  // Only the most it takes.
  assert.ok(page('KY-040').includes("The voltages are from a seller's guide: ProtoSupplies' page on the board it sells."));
  for (const id of ['KY-023', 'WATER-LEVEL', 'KY-040', 'KY-037', 'DHT11', 'LCD1602-I2C', 'TM1637', 'LINE-SENSOR']) assert.ok(page(id).includes('Up to 5 V supply'), id);
  assert.ok(page('MQ-2').includes('5 V supply') && !page('MQ-2').includes('5 to 5'));
  // What each kind of board prints at a pin.
  assert.ok(page('DHT11').includes('boards from Last Minute Engineers, SunFounder, Components101, ProtoSupplies and City Tech OpenLab.'));
  assert.match(page('DHT11'), /out DATA/);
  assert.ok(page('SOIL-MOISTURE').includes('3.3 to 5 V supply'));
  assert.match(page('KY-026'), /G GND ?Ground/);
  assert.match(page('KY-026'), /\+ VCC ?Power/);
  assert.ok(page('KY-026').includes('boards from ProtoSupplies, Joy-IT, arduinomodules.info, ShillehTek, Elegoo, SunFounder and Robocraze.'));
  // What goes to a pin of its own, what can stay open, and what only one kind of board has.
  assert.match(page('DS3231'), /32K ?Output\. It can stay open/);
  assert.match(page('DS3231'), /SDA ?Goes to your board's SDA pin/);
  assert.match(page('LINE-SENSOR'), /AO ?Output\. Not on every board/);
  assert.ok(page('LINE-SENSOR').includes("The voltages are from the board's maker: SunFounder's page on its line tracking module."));
  // What every guide of them allows, and not what only some do.
  assert.ok(page('RC522').includes('3.3 V supply') && page('RC522').includes('The voltages are from a'));
  for (const id of ['DS3231', 'MPU-6050']) assert.ok(page(id).includes('3.3 to 5 V supply') && page(id).includes('The voltages are from a'), id);
  // An RGB LED has no supply pin. And the pins with a symbol, or with nothing printed there.
  assert.ok(page('RGB-LED').includes("What its pins do is from the board's maker") && !/\d V supply/.test(page('RGB-LED')));
  assert.match(page('SW-420'), /ground symbol ?Ground/);
  assert.match(page('KY-020'), /no label ?Power/);
  assert.ok(page('KY-040').includes('A switch to ground. Turn on the pull-up in your code'));
  assert.doesNotMatch(partPage(library.find((i) => i.id === 'KY-040')!).html, /#page=/);
});

test('it can be drawn: a box with its labels and no pin numbers', () => {
  const entry = catalog.entry('HC-SR04')!;
  const { circuit, ref } = addPart(emptyCircuit('Mine'), 'ic', undefined, entry.id, entry.family);
  assert.equal(ref, 'U1');
  const box = drawSchematic(circuit, catalog).parts.find((g) => g.name === ref)!;
  assert.deepEqual(box.pins.map((p) => p.name).sort(), ['Echo', 'GND', 'Trig', 'VCC']);
  assert.ok(box.chip && box.pins.every((p) => p.number === undefined));
  const words = pinsInWords(loadFixture('hcsr04-arduino'), catalog, ['U2.Trig', 'U1.D9']);
  assert.deepEqual([words[0].name, words[0].number, words[0].to], ['Trig', undefined, ['U1 D9']]);
});

test('a kind of board with fewer pins is drawn with those, and with another only while it has a wire', () => {
  const c = loadFixture('line-arduino');
  const drawn = (labels: string | undefined, without?: string) => {
    const parts = c.parts.map(({ labels: _, ...p }) => (p.ref === 'U2' && labels ? { ...p, labels } : p));
    return drawSchematic({ ...c, parts, nets: c.nets.filter((n) => n.name !== without) }, catalog).parts.find((g) => g.name === 'U2')!.pins.map((p) => p.name).sort();
  };
  assert.deepEqual(drawn(undefined), ['AO', 'DO', 'GND', 'VCC']);
  assert.deepEqual(drawn('vcc-gnd-do-ao', 'LINE'), ['AO', 'DO', 'GND', 'VCC']);
  assert.deepEqual(drawn('s-vplus-g', 'LINE'), ['G', 'S', 'V+']);
  assert.deepEqual(drawn('s-vplus-g'), ['AO', 'G', 'S', 'V+']);
});

test('it is laid out in the worker, which gets the catalog entry from the page', () => {
  for (const wires of ['jumper', 'flat'] as const) {
    for (const name of ['hcsr04-esp32', 'six-modules-arduino', 'eight-modules-arduino', 'flame-esp32', 'water-level-pico', 'dht11-arduino', 'dht11-esp32', 'oled-clock-arduino', 'line-three-arduino', 'lcd-arduino', 'four-digits-esp32', 'gyro-pico', 'touch-arduino', 'nine-modules-arduino', 'soil-capacitive-pico', 'ds1307-five-holes-arduino', 'hall-esp32']) {
      const laid = answerTo(structuredClone(askWith(catalog, loadFixture(name), wires)));
      assert.equal(laid.kind, 'fits', `${name}, ${wires}`);
    }
    for (const name of ['soil-moisture-arduino', 'soil-moisture-esp32', 'fourteen-modules-arduino']) assert.equal(answerTo(structuredClone(askWith(early, loadWaiting(name), wires))).kind, 'fits', `${name}, ${wires}`);
  }
});

test('its page says there is no datasheet, that its pins are labels, and where the voltages are from', () => {
  assert.equal(sonar.about, 'Measures how far away something is, by sound. Its pins are the labels on your board.');
  const { html } = partPage(sonar);
  const said = html.replace(/<[^>]+>/g, '').replaceAll('&#39;', "'").replace(/\s+/g, ' ');
  assert.ok(said.includes("It has no maker's datasheet. Its pins are the labels on your board."));
  assert.ok(said.includes('The labels were seen on boards from Elecfreaks, Cytron Technologies and Adafruit.'));
  assert.ok(said.includes("The voltages are from a seller's guide: Cytron Technologies' manual for the board it sells, page 6."));
  assert.ok(said.includes('Only AI has compared its labels with photos so far.'));
  assert.doesNotMatch(said, /with the datasheet|from the maker's datasheet/);
  assert.match(html, /<tr><td><strong>Trig<\/strong><\/td>/);
  assert.doesNotMatch(html, /<th>Pin<\/th>/);
});
