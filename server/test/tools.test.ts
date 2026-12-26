import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { electricalChecks } from '../../core/src/checks.ts';
import type { Circuit } from '../../core/src/circuit.ts';
import { createCatalog } from '../../core/src/catalog.ts';
import { notChecked } from '../../core/src/findings.ts';
import { readSchematic } from '../../core/src/read-flow.ts';
import { fromShareCode } from '../../core/src/share.ts';
import { supplyIssues, validateCircuit } from '../../core/src/validate.ts';
import { catalogInBuild, readCatalogFiles } from '../catalog-files.ts';
import { DUMMIES, stepper, withFive } from '../../core/test/robot-parts.ts';
import { CATALOG_FILE, callTool, libraryFrom, TOOLS } from '../tools.ts';

const files = readCatalogFiles();
const library = libraryFrom(files);
const root = new URL('../../', import.meta.url);
const fixture = (path: string) => readFileSync(new URL(`fixtures/${path}`, root), 'utf8');
const circuitOf = (name: string): Circuit => JSON.parse(fixture(`circuits/${name}.json`));
const waitingOf = (name: string): Circuit => JSON.parse(fixture(`waiting/${name}.json`));

async function call(name: string, args: Record<string, unknown>): Promise<any> {
  const outcome = await callTool(name, args, { library, site: 'https://circuitplan.com' });
  if ('error' in outcome) throw new Error(outcome.error);
  return outcome.result;
}

async function refused(name: string, args: Record<string, unknown>): Promise<string> {
  const outcome = await callTool(name, args, { library, site: 'https://circuitplan.com' });
  if (!('error' in outcome)) return assert.fail('expected the tool to refuse');
  return outcome.error;
}

// The circuit a plan's link opens.
const openedFrom = (plan: { link: string }) => fromShareCode(/#\/c\/([^/]+)/.exec(plan.link)![1], library.catalog);

const LED = (pins: { a: string; k: string }, withResistor = true): Circuit => ({
  format: 'circuitplan/circuit@0',
  title: 'LED',
  supplies: [
    { net: 'VCC', volts: 5 },
    { net: 'GND', volts: 0 },
  ],
  parts: [...(withResistor ? [{ ref: 'R1', kind: 'resistor' as const, value: '330' }] : []), { ref: 'D1', kind: 'led', value: 'red' }],
  nets: withResistor
    ? [
        { name: 'VCC', pins: ['R1.1'] },
        { name: 'LED', pins: ['R1.2', pins.a] },
        { name: 'GND', pins: [pins.k] },
      ]
    : [
        { name: 'VCC', pins: [pins.a] },
        { name: 'GND', pins: [pins.k] },
      ],
});

test('find_part gives the catalog id, every pin by number and name, and where in the datasheet', async () => {
  const { parts } = await call('find_part', { query: 'NE555' });
  const [timer] = parts;
  assert.equal(timer.id, 'NE555P');
  assert.deepEqual(timer.inCircuit, { kind: 'ic', part: 'NE555P' });
  assert.equal(timer.package, 'DIP-8');
  assert.deepEqual(
    timer.pins.map((p: { number: number; name: string }) => `${p.number} ${p.name}`),
    ['1 GND', '2 TRIG', '3 OUT', '4 RESET', '5 CONT', '6 THRES', '7 DISCH', '8 VCC'],
  );
  assert.match(timer.datasheet.url, /^https:\/\//);
  assert.ok(timer.datasheet.page > 0);
  assert.ok(['person', 'ai'].includes(timer.checkedBy));
});

test('find_part finds a part by other makers\' names and by words', async () => {
  assert.equal((await call('find_part', { query: '7805' })).parts[0].id, 'LM7805CT');
  assert.equal((await call('find_part', { query: '555 timer' })).parts[0].id, 'NE555P');
  const npn = await call('find_part', { query: 'npn transistor', limit: 3 });
  assert.equal(npn.parts.length, 3);
  assert.ok(npn.more > 0);
  for (const p of npn.parts) assert.equal(p.polarity, 'npn');
  assert.ok((await call('find_part', { query: 'op-amp' })).parts.every((p: { gate?: string }) => p.gate === 'opamp'));
});

test('find_part gives the legs of a basic part, and says plainly when there is no part', async () => {
  const [led] = (await call('find_part', { query: 'LED' })).parts;
  assert.deepEqual(led.inCircuit, { kind: 'led' });
  assert.deepEqual(
    led.pins.map((p: { name: string }) => p.name),
    ['A', 'K'],
  );
  // A value says nothing about which part; a part number that looks like one still finds its part.
  for (const query of ['10k resistor', '4k7 resistor', '100uF electrolytic capacitor', 'red LED 5V']) {
    assert.ok((await call('find_part', { query })).parts.length > 0, query);
  }
  assert.equal((await call('find_part', { query: '10k resistor' })).parts[0].inCircuit.kind, 'resistor');
  assert.match((await call('find_part', { query: '2N3904' })).parts[0].id, /3904/);
  // A diode by its number is a basic diode, whoever made it.
  for (const [query, kind] of [['1N4148', 'diode'], ['1N4007', 'diode'], ['1N4733A', 'zener'], ['DB3', 'diac']]) {
    assert.deepEqual((await call('find_part', { query })).parts[0].inCircuit, { kind }, query);
  }
  assert.match((await call('find_part', { query: '1N4007' })).note, /kind "diode" with value "1N4007"/);
  assert.equal((await call('find_part', { query: '1N4148' })).note, undefined);
  const none = await call('find_part', { query: 'flux capacitor 3000' });
  assert.deepEqual(none.parts, []);
  assert.match(none.notFound, /can't be built with CircuitPlan yet/);
  assert.match(await refused('find_part', {}), /query/);
});

test('check_circuit finds a reversed LED, an LED without a resistor, and a chip with no power', async () => {
  const codes = async (circuit: unknown) => (await call('check_circuit', { circuit })).checks.map((c: { code: string }) => c.code);
  const good = await call('check_circuit', { circuit: LED({ a: 'D1.A', k: 'D1.K' }) });
  assert.equal(good.ok, true);
  assert.deepEqual(good.issues, []);
  assert.match(good.next, /plan_breadboard/);
  assert.ok((await codes(LED({ a: 'D1.K', k: 'D1.A' }))).includes('LED_REVERSED'));
  assert.ok((await codes(LED({ a: 'D1.A', k: 'D1.K' }, false))).includes('LED_ACROSS_SUPPLY'));

  const blinker = circuitOf('ne555-blinker');
  const straight = {
    ...blinker,
    parts: blinker.parts.filter((p) => p.ref !== 'R3'),
    nets: blinker.nets.filter((n) => n.name !== 'LED').map((n) => (n.name === 'OUT' ? { ...n, pins: ['U1.OUT', 'D1.A'] } : n)),
  };
  assert.ok((await codes(straight)).includes('LED_NO_RESISTOR'));
  const unpowered = { ...blinker, nets: blinker.nets.map((n) => ({ ...n, pins: n.pins.filter((p) => p !== 'U1.VCC') })) };
  assert.ok((await codes(unpowered)).includes('CHIP_UNPOWERED'));
});

test('check_circuit names parts that are not in the catalog and pins a part does not have', async () => {
  const blinker = circuitOf('ne555-blinker');
  const made = {
    ...blinker,
    parts: blinker.parts.map((p) => (p.ref === 'U1' ? { ...p, part: 'XY9000' } : p)),
  };
  const unknown = await call('check_circuit', { circuit: made });
  assert.equal(unknown.ok, false);
  assert.ok(unknown.issues.some((i: { code: string; ref: string }) => i.code === 'UNVERIFIED_PART' && i.ref === 'U1'));

  const wrongPin = { ...blinker, nets: blinker.nets.map((n) => (n.name === 'OUT' ? { ...n, pins: ['U1.Q', 'R3.1'] } : n)) };
  const pin = (await call('check_circuit', { circuit: wrongPin })).issues.find((i: { code: string }) => i.code === 'UNKNOWN_PIN');
  assert.match(pin.message, /U1 has no pin "Q"\. Its pins are GND, TRIG, OUT/);
});

test('check_circuit lists the doubts left to settle', async () => {
  const result = await call('check_circuit', { circuit: circuitOf('ne555-blinker') });
  assert.equal(result.ok, false);
  assert.equal(result.doubts.length, 1);
  assert.match(result.next, /Settle each doubt/);
});

test('a circuit that is not in the format is refused with what to do about it', async () => {
  assert.match(await refused('check_circuit', { circuit: { parts: [{ ref: 'Q1', kind: 'transistor' }], nets: [], supplies: [] } }), /is kind "ic", with its catalog id from find_part/);
  assert.match(await refused('check_circuit', { circuit: { parts: 'R1', nets: [], supplies: [] } }), /parts must be a list/);
  assert.match(await refused('check_circuit', {}), /must be an object/);
  assert.match(await refused('check_circuit', { circuit: { format: 'other@1', parts: [], nets: [], supplies: [] } }), /format/);
  assert.match(await refused('check_circuit', { circuit: { parts: [{ ref: 'R1', kind: 'resistor', value: '1k' }], nets: [], supplies: [{ net: 'VCC', volts: '5V' }] } }), /volts/);
  // As the circuit came as text, and with the format and title left out.
  const plain = LED({ a: 'D1.A', k: 'D1.K' });
  const { format: _, title: __, ...bare } = plain;
  assert.equal((await call('check_circuit', { circuit: JSON.stringify(bare) })).ok, true);
});

test('plan_breadboard lays flat wires when asked, with their lengths, and a link that opens them', async () => {
  const { doubts: _, ...blinker } = circuitOf('ne555-blinker');
  const plan = await call('plan_breadboard', { circuit: blinker, wires: 'flat' });
  assert.equal(plan.wireStyle, 'flat');
  assert.equal(plan.note, undefined);
  assert.ok(plan.wires.length > 0 && plan.wires.every((w: { kind: string }) => w.kind === 'flat'));
  assert.ok(plan.steps.some((s: string) => /Flat wire, [a-z ]+, \d+ mm/.test(s)));
  assert.match(plan.link, /^https:\/\/circuitplan\.com\/#\/c\/[^/]+\/flat$/);
  const jumper = await call('plan_breadboard', { circuit: blinker });
  assert.equal(jumper.wireStyle, 'jumper');
  assert.ok(jumper.wires.every((w: { kind?: string }) => w.kind === undefined));
  assert.doesNotMatch(jumper.link, /\/flat$/);
  assert.match(await refused('plan_breadboard', { circuit: blinker, wires: 'curly' }), /"wires" must be "jumper" or "flat"/);
});

test('plan_breadboard gives a hole for every leg, the steps in words, and a link that opens the same circuit', async () => {
  const { doubts: _, ...blinker } = circuitOf('ne555-blinker');
  const plan = await call('plan_breadboard', { circuit: blinker });
  assert.equal(plan.board, 'Full size, 830 holes');
  const hole = /^[a-j]([1-9]|[1-5]\d|6[0-3])$/;
  assert.equal(plan.chips.length, 1);
  assert.equal(plan.chips[0].pins.length, 8);
  for (const pin of plan.chips[0].pins) assert.match(pin.hole, hole);
  assert.deepEqual(plan.parts.map((p: { ref: string }) => p.ref).sort(), ['C1', 'C2', 'D1', 'R1', 'R2', 'R3']);
  for (const part of plan.parts) for (const leg of part.legs) assert.match(leg.hole, hole);
  assert.ok(plan.wires.length > 0);
  assert.match(plan.steps[0], /^1\. Get your parts ready\..*1 x NE555P/);
  assert.ok(plan.steps.some((s: string) => /^\d+\. Place U1 \(NE555P\)\..*The notch or dot faces left/.test(s)));
  assert.match(plan.steps.at(-1), /blinks/);
  // The check before power is a list to tick off.
  assert.match(plan.steps.find((s: string) => /Before you power on/.test(s)), /\[ \] U1 notch faces left\./);
  assert.deepEqual(plan.supplies, [
    { net: 'VCC', volts: 9, rail: 'top red rail (+9 V)' },
    { net: 'GND', volts: 0, rail: 'top blue rail (ground)' },
  ]);

  const code = /^https:\/\/circuitplan\.com\/#\/c\/(.+)$/.exec(plan.link)![1];
  const opened = await fromShareCode(code, library.catalog);
  assert.deepEqual(opened.nets, blinker.nets);
  assert.deepEqual(opened.parts, blinker.parts);
  assert.deepEqual(opened.layout?.sides, blinker.layout?.sides);

  // The same circuit, the same board.
  assert.deepEqual(await call('plan_breadboard', { circuit: blinker }), plan);
});

test('plan_breadboard names the holes by the letters of the user\'s board, and says which lettering it used', async () => {
  const { doubts: _, ...blinker } = circuitOf('ne555-blinker');
  const assumed = await call('plan_breadboard', { circuit: blinker });
  const aTop = await call('plan_breadboard', { circuit: blinker, lettering: 'a-top' });
  const jTop = await call('plan_breadboard', { circuit: blinker, lettering: 'j-top' });
  assert.equal(assumed.lettering, 'a-top');
  assert.match(assumed.rows, /^No "lettering" was given, so it is assumed\..*rows a to e above the center channel.*ask the user whether row a or row j is at the top.*"lettering": "j-top"/);
  assert.equal(aTop.rows, 'Holes are named as on a board with rows a to e above the center channel and f to j below it, held so that its numbers grow from left to right.');
  assert.equal(jTop.lettering, 'j-top');
  assert.equal(jTop.rows, 'Holes are named as on a board with rows j to f above the center channel and e to a below it, held so that its numbers grow from left to right.');
  // The same board and the same link: only the letters differ, a and j, b and i and so on
  // changing places. The columns are the same.
  const rest = ({ rows: _r, lettering: _l, ...plan }: any) => plan;
  assert.deepEqual(rest(aTop), rest(assumed));
  assert.equal(jTop.link, aTop.link);
  const flip = (hole: string) => `${'jihgfedcba'['abcdefghij'.indexOf(hole[0])]}${hole.slice(1)}`;
  const pins = (plan: any) => plan.chips[0].pins.map((p: { hole: string }) => p.hole);
  assert.deepEqual(pins(jTop), pins(aTop).map(flip));
  // Pin 1 of the chip, notch to the left, at the bottom left: in row e, below the channel, and
  // the numbers of its row going up from it.
  const pin = (n: number) => jTop.chips[0].pins.find((p: { number: number }) => p.number === n).hole;
  assert.match(pin(1), /^e\d+$/);
  assert.ok(jTop.steps.some((s: string) => s.includes(`The notch or dot faces left, with pin 1 in ${pin(1)}.`)));
  assert.equal(Number(pin(2).slice(1)), Number(pin(1).slice(1)) + 1);
  assert.ok(aTop.wires.some((w: { from: string; to: string }) => [w.from, w.to].some((end) => / by column \d+$/.test(end))));
  for (const [a, j] of aTop.wires.map((w: { from: string; to: string }, i: number) => [w, jTop.wires[i]])) {
    for (const end of ['from', 'to'] as const) assert.equal(j[end], /^[a-j]\d+$/.test(a[end]) ? flip(a[end]) : a[end]);
  }
  // Asked the way it was before, by which end column 1 is at with row a at the top.
  assert.deepEqual(await call('plan_breadboard', { circuit: blinker, numbering: 'left' }), aTop);
  assert.deepEqual(await call('plan_breadboard', { circuit: blinker, numbering: 'right' }), jTop);
  assert.match(await refused('plan_breadboard', { circuit: blinker, lettering: 'middle' }), /"lettering" must be "a-top" or "j-top"/);
  assert.match(await refused('plan_breadboard', { circuit: blinker, numbering: 'middle' }), /"lettering" must be "a-top" or "j-top"/);
});

test('plan_breadboard joins the two halves of a rail used on both sides of the middle, and says when that wire can be left out', async () => {
  const long = JSON.parse(fixture('stress/clock-module.json'));
  for (const lettering of ['a-top', 'j-top']) {
    const plan = await call('plan_breadboard', { circuit: long, lettering });
    const joins = plan.wires.filter((w: { note?: string }) => w.note);
    assert.equal(joins.length, 4);
    for (const w of joins) {
      assert.match(w.from, /^(top|bottom) (red|blue) rail .* by column 29$/);
      assert.equal(w.to, w.from.replace(/29$/, '34'));
      assert.match(w.note, /^Joins the two halves of a rail\. Skip it/);
    }
    assert.ok(plan.steps.some((s: string) => /^\d+\. Join the top red rail in the middle\. .*At column 29, column 34\. .*Skip these wires/.test(s)));
  }
  const { doubts: _, ...blinker } = circuitOf('ne555-blinker');
  assert.ok(!(await call('plan_breadboard', { circuit: blinker })).wires.some((w: { note?: string }) => w.note));
});

test('plan_breadboard leaves out a drawing the site could not read, and keeps the link', async () => {
  const circuit = { ...LED({ a: 'D1.A', k: 'D1.K' }), layout: { parts: { R1: { x: 'left' } } } };
  const plan = await call('plan_breadboard', { circuit });
  const opened = await fromShareCode(/#\/c\/(.+)$/.exec(plan.link)![1], library.catalog);
  assert.equal(opened.layout, undefined);
});

test('plan_breadboard gives a link that opens whatever the title says', async () => {
  for (const title of ['Fig 3\n\tLED test', 'x'.repeat(260), '🎛️ '.repeat(80), '"<b>" 100% #1 / + & ?', '\u0000']) {
    const circuit = { ...LED({ a: 'D1.A', k: 'D1.K' }), title };
    const plan = await call('plan_breadboard', { circuit });
    const opened = await fromShareCode(/#\/c\/(.+)$/.exec(plan.link)![1], library.catalog);
    assert.deepEqual([opened.parts, opened.nets, opened.supplies], [circuit.parts, circuit.nets, circuit.supplies]);
    assert.ok(opened.title.length > 0 && opened.title.length <= 200);
  }
});

test('plan_breadboard takes no circuit with issues or doubts', async () => {
  assert.match(await refused('plan_breadboard', { circuit: circuitOf('ne555-blinker') }), /still has a doubt/);
  assert.match(await refused('plan_breadboard', { circuit: LED({ a: 'D1.A', k: 'D1.X' }) }), /issues to fix first.*D1 has no pin "X"/);
});

test('a circuit the board has no rails for is an issue in check_circuit, not a failed plan_breadboard', async () => {
  const led = LED({ a: 'D1.A', k: 'D1.K' });
  // Its cathode goes to a named end for a meter, and nothing goes to ground.
  const floating = { ...led, supplies: led.supplies.filter((s) => s.volts !== 0), nets: led.nets.filter((n) => n.name !== 'GND'), terminals: [{ name: 'OUT', pin: 'D1.K' }] };
  const result = await call('check_circuit', { circuit: floating });
  assert.equal(result.ok, false);
  assert.deepEqual(result.issues.map((i: { code: string }) => i.code), ['NO_GROUND']);
  assert.match(await refused('plan_breadboard', { circuit: floating }), /issues to fix first.*Nothing goes to ground/);
});

test('import_schematic reads LTspice and KiCad files without AI', async () => {
  const asc = await call('import_schematic', { name: 'led-resistor.asc', text: fixture('files/led-resistor.asc') });
  assert.equal(asc.from, 'LTspice');
  assert.deepEqual(asc.circuit.parts.map((p: { ref: string }) => p.ref).sort(), ['D1', 'R1']);
  assert.equal((await call('check_circuit', { circuit: asc.circuit })).issues.length, 0);

  const sch = await call('import_schematic', { name: 'ne555-blinker.kicad_sch', text: fixture('files/ne555-blinker.kicad_sch') });
  assert.equal(sch.from, 'KiCad');
  assert.ok(sch.circuit.parts.some((p: { part?: string }) => p.part === 'NE555P'));
  // Sent without its name.
  assert.equal((await call('import_schematic', { text: fixture('files/ne555-blinker.kicad_sch') })).from, 'KiCad');
  assert.match(await refused('import_schematic', { name: 'board.kicad_pcb', text: '(kicad_pcb)' }), /\.asc, a KiCad \.kicad_sch or a SPICE netlist/);
  assert.match(await refused('import_schematic', {}), /"text".*"reading"/);
});

test('import_schematic reads a SPICE netlist, with the model files its chips need', async () => {
  const blinker = await call('import_schematic', { name: 'ne555-astable.cir', text: fixture('files/ne555-astable.cir') });
  assert.equal(blinker.from, 'SPICE');
  assert.ok(blinker.circuit.parts.some((p: { part?: string }) => p.part === 'NE555P'));
  // Sent without its name.
  assert.equal((await call('import_schematic', { text: fixture('files/rc-lowpass.net') })).from, 'SPICE');

  const text = fixture('files/opamp-inverting.cir');
  const alone = await call('import_schematic', { name: 'opamp-inverting.cir', text });
  assert.ok(!alone.circuit.parts.some((p: { ref: string }) => p.ref === 'U1'));
  assert.ok(alone.left.some((n: string) => n.includes('uA741.lib')));
  assert.match(alone.next, /left out/);
  const withModel = await call('import_schematic', { name: 'opamp-inverting.cir', text, models: [{ name: 'uA741.lib', text: fixture('files/uA741.lib') }] });
  assert.ok(withModel.circuit.parts.some((p: { part?: string }) => p.part === 'UA741CP'));
  assert.equal((await call('check_circuit', { circuit: withModel.circuit })).issues.length, 0);
  assert.match(await refused('import_schematic', { name: 'opamp-inverting.cir', text, models: [{ name: 'uA741.txt', text: '' }] }), /not a model file/);
});

test('import_schematic speaks of the circuit, not of a next screen, which only the site has', async () => {
  const { notes } = await call('import_schematic', { name: 'ne555-astable.cir', text: fixture('files/ne555-astable.cir') });
  assert.ok(notes.includes('C1 is usually electrolytic at this size. If so, change it in the circuit and check the + leg.'), notes.join('\n'));
  const { left } = await call('import_schematic', { name: 'opamp-inverting.cir', text: fixture('files/opamp-inverting.cir') });
  assert.doesNotMatch([...notes, ...left].join(' '), /screen/);
});

test('import_schematic turns a reading of a photo into a circuit, with the catalog deciding the pins', async () => {
  const reading = JSON.parse(fixture('readings/ne555-blinker.json'));
  const result = await call('import_schematic', { reading });
  assert.equal(result.from, 'photo');
  assert.equal(result.circuit.parts.find((p: { ref: string }) => p.ref === 'U1').part, 'NE555P');
  assert.ok(result.notes.length > 0);
  assert.match(result.next, /check_circuit/);
  assert.match(await refused('import_schematic', { reading: { schematic: false, parts: [], nets: [], supplies: [] } }), /.+/);
  assert.match(await refused('import_schematic', { reading, text: 'x' }), /not both/);
});

test('the build puts the whole catalog into one file of the site, for the worker', () => {
  const emitted: { fileName: string; source: string }[] = [];
  const plugin = catalogInBuild();
  (plugin.generateBundle as unknown as (this: unknown) => void).call({ emitFile: (file: { fileName: string; source: string }) => emitted.push(file) });
  assert.equal(emitted.length, 1);
  assert.equal(emitted[0].fileName, CATALOG_FILE);
  const sent = libraryFrom(JSON.parse(emitted[0].source));
  assert.equal(sent.catalog.entries().length, library.catalog.entries().length);
  assert.equal(sent.basics.length, files.basics.length);
});

// --- as the site does it ---

test('check_circuit finds what the Check screen does, in its words, for every test circuit', async () => {
  const names = ['circuits', 'mistakes', 'stress'].flatMap((dir) => readdirSync(new URL(`fixtures/${dir}`, root)).map((f: string) => `${dir}/${f}`));
  assert.ok(names.length > 10);
  for (const f of names) {
    const circuit: Circuit = JSON.parse(fixture(f));
    const result = await call('check_circuit', { circuit });
    assert.deepEqual(result.checks, electricalChecks(circuit, library.catalog), f);
    for (const x of [...result.checks, ...result.issues, ...result.unchecked]) assert.ok(x.message.length <= 90, x.message);
    // None of them leaves out what a chip runs from, or which wire is ground.
    assert.equal(result.questions, undefined, f);
  }
});

test('check_circuit says what could not be checked, but not of a part that has an issue already', async () => {
  const led = LED({ a: 'D1.A', k: 'D1.K' });
  // A divider named VIN at its top: nothing says how many volts that is.
  const dead = { ...led, supplies: led.supplies.filter((s) => s.volts === 0), nets: led.nets.filter((n) => n.name !== 'VCC'), terminals: [{ name: 'VIN', pin: 'R1.1' }] };
  const result = await call('check_circuit', { circuit: dead });
  assert.deepEqual(result.issues, []);
  assert.deepEqual(result.unchecked, [{ message: 'The circuit has no supply voltage.' }]);
  assert.match(result.next, /Tell the user what was found first/);
  assert.deepEqual((await call('plan_breadboard', { circuit: dead })).unchecked, result.unchecked);

  const blinker = circuitOf('ne555-blinker');
  const made = { ...blinker, parts: blinker.parts.map((p) => (p.ref === 'U1' ? { ...p, part: 'XY9000' } : p)) };
  assert.ok(notChecked(made, library.catalog, [...validateCircuit(made, library.catalog), ...supplyIssues(made, library.catalog)]).some((u) => u.ref === 'U1'));
  assert.deepEqual((await call('check_circuit', { circuit: made })).unchecked, []);
});

test('a circuit on mains is warned about from the file to the link, also where only a note on the sheet says so', async () => {
  const text = `${fixture('files/led-resistor.asc')}\nTEXT 0 96 Left 2 ;230V AC\n`;
  const { circuit } = await call('import_schematic', { name: 'lamp.asc', text });
  assert.deepEqual(circuit.runsOn, { is: 'mains', words: '230V AC' });
  const result = await call('check_circuit', { circuit });
  assert.equal(result.ok, false);
  assert.deepEqual(result.checks[0], { severity: 'danger', code: 'MAINS', message: 'Mains can kill ("230V AC"). Keep it off the breadboard.', refs: [] });
  assert.match(result.next, /hurt someone/);
  const plan = await call('plan_breadboard', { circuit });
  assert.equal(plan.checks[0].code, 'MAINS');
  assert.ok(plan.steps.some((s: string) => s.includes('[ ] Mains can kill. Never plug this board into the wall.')));
  assert.deepEqual((await openedFrom(plan)).runsOn, circuit.runsOn);

  const high = await call('check_circuit', { circuit: { ...LED({ a: 'D1.A', k: 'D1.K' }), runsOn: { is: 'high', words: '100 V' } } });
  assert.equal(high.checks[0].message, '100 V can hurt you. Stay under 60 V on a breadboard.');
  assert.match(await refused('check_circuit', { circuit: { ...circuit, runsOn: { is: 'wall', words: '' } } }), /"mains" or "high"/);
});

test('a supply of thousands of volts gets the warning, not a word about its number', async () => {
  const led = LED({ a: 'D1.A', k: 'D1.K' });
  const at = (volts: number) => ({ ...led, supplies: [{ net: 'VCC', volts }, { net: 'GND', volts: 0 }] });
  assert.equal((await call('check_circuit', { circuit: at(1500) })).checks[0].message, '1500 V can hurt you. Stay under 60 V on a breadboard.');
  assert.match(await refused('check_circuit', { circuit: at(1e9) }), /more volts than/);
});

test('a leg left open on purpose is no issue, and stays open in the plan and its link', async () => {
  const led = LED({ a: 'D1.A', k: 'D1.K' });
  const loose = { ...led, parts: [...led.parts, { ref: 'R9', kind: 'resistor', value: '1k' }], nets: led.nets.map((n) => (n.name === 'VCC' ? { ...n, pins: [...n.pins, 'R9.1'] } : n)) };
  const before = await call('check_circuit', { circuit: loose });
  assert.deepEqual(before.issues.map((i: { code: string }) => i.code), ['UNCONNECTED_PIN']);
  assert.match(before.next, /put that leg in "open"/);
  const circuit = { ...loose, open: ['R9.2'] };
  const result = await call('check_circuit', { circuit });
  assert.deepEqual(result.issues, []);
  assert.deepEqual(result.checks.map((x: { message: string }) => x.message), ['R9 has an open leg. No current goes through it.']);
  const plan = await call('plan_breadboard', { circuit });
  assert.ok(plan.steps.some((s: string) => /Place R9 .*joins nothing, as on your schematic\./.test(s)));
  assert.deepEqual((await openedFrom(plan)).open, ['R9.2']);
});

test('check_circuit asks what a chip runs from and which wire is ground, as the site does', async () => {
  const { doubts: _, ...blinker } = circuitOf('ne555-blinker');
  const dead = { ...blinker, supplies: blinker.supplies.filter((s) => s.volts === 0), nets: blinker.nets.map((n) => ({ ...n, pins: n.pins.filter((p) => p !== 'U1.VCC') })) };
  const power = await call('check_circuit', { circuit: dead });
  assert.equal(power.ok, false);
  assert.equal(power.questions.length, 1);
  assert.equal(power.questions[0].ask, 'What does U1 run from?');
  assert.deepEqual(power.questions[0].choices, ['+9 V', '+5 V', '+12 V']);
  assert.deepEqual(power.questions[0].pins, [{ pin: 'U1.VCC', to: 'plus' }]);
  assert.match(power.next, /^Ask the user the questions/);
  // Answered as it says, nothing is asked any more.
  const fed = { ...dead, supplies: [...dead.supplies, { net: 'VCC', volts: 9 }], nets: dead.nets.map((n) => (n.name === 'VCC' ? { ...n, pins: [...n.pins, 'U1.VCC'] } : n)) };
  const done = await call('check_circuit', { circuit: fed });
  assert.equal(done.questions, undefined);
  assert.equal(done.ok, true);

  const led = LED({ a: 'D1.A', k: 'D1.K' });
  const floating = { ...led, supplies: led.supplies.filter((s) => s.volts !== 0) };
  const ground = await call('check_circuit', { circuit: floating });
  assert.equal(ground.questions[0].ask, 'Which wire is ground?');
  assert.deepEqual(ground.questions[0].choices[0], { pin: 'D1.K', wire: 'D1 cathode' });
  assert.equal((await call('check_circuit', { circuit: led })).questions, undefined);
});

test('what import_schematic gives goes into the other tools, however long its names are', async () => {
  const name = 'OUTPUT_OF_THE_FIRST_STAGE_TO_THE_SPEAKER_AND_BACK';
  const { circuit } = await call('import_schematic', { name: 'long.cir', text: `* long\nV1 ${name} 0 9\nR1 ${name} a 470\nD1 a 0 LED\n.model LED D\n.end\n` });
  assert.ok(circuit.nets.some((n: { name: string }) => n.name === name));
  assert.equal((await call('check_circuit', { circuit })).ok, true);
  assert.deepEqual((await openedFrom(await call('plan_breadboard', { circuit }))).nets, circuit.nets);
  assert.match(await refused('check_circuit', { circuit: { ...circuit, nets: [{ name: 'x'.repeat(1001), pins: [] }] } }), /too long/);
});

test('every link plan_breadboard gives opens the circuit it was given', async () => {
  for (const f of ['circuits/two-led-flasher', 'circuits/arduino-blink', 'stress/clock-module', 'stress/seven-segment-counter', 'stress/decoupled-chips']) {
    const { doubts: _, ...circuit } = JSON.parse(fixture(`${f}.json`)) as Circuit;
    const opened = await openedFrom(await call('plan_breadboard', { circuit }));
    assert.deepEqual([opened.title, opened.parts, opened.nets, opened.supplies, opened.terminals], [circuit.title, circuit.parts, circuit.nets, circuit.supplies, circuit.terminals], f);
  }
});

test('the last step says what to look at in this circuit, each line with its step, once', async () => {
  const { doubts: _, ...blinker } = circuitOf('ne555-blinker');
  const plan = await call('plan_breadboard', { circuit: blinker });
  const last: string = plan.steps.at(-1);
  assert.match(last, /D1 blinks about 1\.5 times a second\. It doesn't do that\? \[ \] Switch the supply off first\./);
  const [, step] = /\[ \] D1: long leg in [a-j]\d+, short leg in [a-j]\d+\. \(step (\d+)\)/.exec(last)!;
  assert.match(plan.steps[Number(step) - 1], new RegExp(`^${step}\\. Place D1`));
  const lines = last.split('[ ] ').slice(1);
  assert.equal(new Set(lines).size, lines.length);
  // Where nothing can be said of what it does, the lab sheet has to, as on the site.
  const { doubts: __, ...arduino } = circuitOf('arduino-blink');
  assert.match((await call('plan_breadboard', { circuit: arduino })).steps.at(-1), /Compare it with your lab sheet\. It doesn't work\? \[ \] Unplug the USB cable first\./);
});

test('the check before power gives the datasheet of each part only AI has read', async () => {
  const { doubts: _, ...arduino } = circuitOf('arduino-blink');
  const before = (await call('plan_breadboard', { circuit: arduino })).steps.find((s: string) => /Before you power on/.test(s));
  const { datasheet } = (await call('find_part', { query: 'ARDUINO-UNO' })).parts[0];
  assert.ok(before.includes(`Compare U1's pins with its datasheet, as only AI has so far. U1 board datasheet: ${datasheet.url}#page=${datasheet.page}`), before);
});

test('plan_breadboard names no rail that nothing is on', async () => {
  const { doubts: _, ...arduino } = circuitOf('arduino-blink');
  // Its ground pin goes straight to the one leg on ground.
  const plan = await call('plan_breadboard', { circuit: arduino });
  assert.ok(plan.wires.every((w: { from: string; to: string }) => !/rail/.test(w.from + w.to)));
  assert.deepEqual(plan.supplies, [{ net: 'GND', volts: 0, from: 'U1, over USB' }]);
  // With more on ground, the rail its wire goes to.
  const more = {
    ...arduino,
    parts: [...arduino.parts, { ref: 'R9', kind: 'resistor', value: '1k' }, { ref: 'D9', kind: 'led' }],
    nets: [...arduino.nets.map((n) => (n.name === 'GND' ? { ...n, pins: [...n.pins, 'D9.K'] } : n)), { name: 'D12', pins: ['U1.D12', 'R9.1'] }, { name: 'A9', pins: ['R9.2', 'D9.A'] }],
  };
  const [ground] = (await call('plan_breadboard', { circuit: more })).supplies;
  assert.match(ground.rail, /^(top|bottom) blue rail \(ground\)$/);
});

test('a wire goes into a socket of an Uno, and onto a pin of an ESP32 board', async () => {
  const { doubts: _, ...arduino } = circuitOf('arduino-blink');
  const uno = await call('plan_breadboard', { circuit: arduino });
  assert.match(uno.beside[0].note, /into its sockets/);
  assert.ok(uno.wires.some((w: { from: string }) => w.from === 'U1 socket 13'));
  const esp = {
    ...LED({ a: 'D1.A', k: 'D1.K' }),
    supplies: [{ net: 'GND', volts: 0 }],
    parts: [...LED({ a: 'D1.A', k: 'D1.K' }).parts, { ref: 'U1', kind: 'ic', part: 'ESP32-DEVKITC' }],
    nets: [{ name: 'OUT', pins: ['U1.GPIO23', 'R1.1'] }, { name: 'LED', pins: ['R1.2', 'D1.A'] }, { name: 'GND', pins: ['D1.K', 'U1.GND'] }],
  };
  const plan = await call('plan_breadboard', { circuit: esp });
  assert.match(plan.beside[0].note, /onto its pins/);
  assert.ok(plan.wires.some((w: { from: string }) => /^U1 pin /.test(w.from)));
});

test('a module is found by what it does, with labels instead of pin numbers, and no datasheet', async () => {
  for (const query of ['HC-SR04', 'HCSR04', 'ultrasonic distance']) {
    const { parts } = await call('find_part', { query });
    assert.equal(parts[0].id, 'HC-SR04', query);
    assert.deepEqual(parts[0].inCircuit, { kind: 'ic', part: 'HC-SR04' });
    assert.deepEqual(parts[0].pins, [
      { name: 'VCC', label: 'VCC', type: 'supply' },
      { name: 'Trig', label: 'Trig', type: 'input' },
      { name: 'Echo', label: 'Echo', type: 'output' },
      { name: 'GND', label: 'GND', type: 'ground' },
    ]);
    assert.equal(parts[0].datasheet, undefined);
    assert.match(parts[0].guide.url, /^https:/);
    assert.equal(parts[0].labelsSeenOn.length, 3);
  }
});

test('the other modules are found by everyday words, checked and planned', async () => {
  const words: Record<string, string[]> = { 'KY-023': ['joystick', 'KY-023'], 'HC-SR501': ['pir', 'motion', 'motion sensor'], 'FC-51': ['obstacle', 'obstacle sensor'], 'WATER-LEVEL': ['water', 'water level'], 'KY-040': ['encoder', 'rotary encoder', 'knob'] };
  for (const [id, queries] of Object.entries(words)) for (const query of queries) assert.equal((await call('find_part', { query })).parts[0]?.id, id, query);
  const [pir] = (await call('find_part', { query: 'pir' })).parts;
  assert.equal(pir.tell, 'Lift the white dome to read the labels.');
  assert.equal('page' in pir.guide, false);
  assert.equal((await call('find_part', { query: 'joystick' })).parts[0].pins.at(-1).needsPullUp, true);
  for (const name of ['joystick-arduino', 'pir-arduino', 'ir-obstacle-arduino', 'water-level-arduino', 'rotary-encoder-arduino', 'six-modules-arduino']) {
    const circuit = circuitOf(name);
    const checked = await call('check_circuit', { circuit });
    assert.deepEqual([checked.ok, checked.checks], [true, []], name);
    const plan = await call('plan_breadboard', { circuit });
    assert.equal(plan.beside.length, circuit.parts.length, name);
    assert.deepEqual((await openedFrom(plan)).nets, circuit.nets, name);
  }
});

test('a module whose boards print different labels: which are on this one is asked, and is in the plan', async () => {
  const [found] = (await call('find_part', { query: 'flame sensor' })).parts;
  const sets = [{ id: 'ao-g-plus-do', labels: 'AO G + DO' }, { id: 'vcc-gnd-do-ao', labels: 'VCC GND DO AO' }];
  assert.deepEqual([found.id, found.labelSets], ['KY-026', sets]);
  assert.deepEqual(found.pins.map((p: { name: string; labels: string[] }) => [p.name, p.labels]), [['AO', ['AO']], ['G', ['G', 'GND']], ['+', ['+', 'VCC']], ['DO', ['DO']]]);
  const flame = circuitOf('flame-arduino');
  const on = (labels?: string) => ({ ...flame, parts: flame.parts.map(({ labels: _, ...p }) => (p.ref === 'U2' && labels ? { ...p, labels } : p)) });

  const open = await call('check_circuit', { circuit: on() });
  assert.equal(open.ok, false);
  assert.deepEqual(open.questions, [
    {
      ask: 'Which labels are on your board?',
      ref: 'U2',
      choices: [...sets.map((s) => ({ labels: s.id, printed: s.labels })), { labels: 'other', printed: 'Other' }],
      answer: 'Any order is fine. Give U2 in parts the "labels" of the choice the user picks.',
    },
  ]);
  assert.match(open.next, /^Ask the user the questions\./);
  assert.match((await callTool('plan_breadboard', { circuit: on() }, { library, site: 'https://circuitplan.com' }) as any).error, /Say which labels are on U2 first\./);

  const other = await call('check_circuit', { circuit: on('other') });
  assert.deepEqual([other.ok, other.questions, other.issues], [false, undefined, [{ code: 'LABELS_NOT_KNOWN', message: "We can't wire U2 safely yet. Its labels are not ones we know.", ref: 'U2' }]]);
  assert.match((await callTool('plan_breadboard', { circuit: on('other') }, { library, site: 'https://circuitplan.com' }) as any).error, /We can't wire U2 safely yet\./);

  for (const [labels, ground] of [['ao-g-plus-do', 'G'], ['vcc-gnd-do-ao', 'GND'], ['GND, VCC, AO, DO', 'GND']]) {
    // By the labels themselves too, at the pins as well.
    const circuit = { ...on(labels), nets: flame.nets.map((n) => ({ ...n, pins: n.pins.map((p) => (p === 'U2.G' ? `U2.${ground}` : p)) })) };
    assert.equal((await call('check_circuit', { circuit })).ok, true, labels);
    const plan = await call('plan_breadboard', { circuit });
    assert.ok(plan.steps.some((s: string) => s.includes(`At U2 ${ground}, `)), labels);
    assert.ok(plan.wires.some((w: { from: string }) => w.from === `U2 pin ${ground}`));
    assert.equal((await fromShareCode(/#\/c\/([^/]+)/.exec(plan.link)![1], library.catalog)).parts[1].labels, ground === 'G' ? 'ao-g-plus-do' : 'vcc-gnd-do-ao');
  }
});

// With those that wait for their second reading.
const waiting = { ...library, catalog: createCatalog(files.parts, { minReviews: 1 }) };
const early = (name: string, args: Record<string, unknown>) => callTool(name, args, { library: waiting, site: 'https://circuitplan.com' }) as Promise<any>;

test('the flame and sound sensors are found, checked and planned', async () => {
  for (const [id, queries] of Object.entries({ 'KY-037': ['sound sensor', 'KY-038'], 'KY-026': ['flame', 'fire'] })) for (const query of queries) assert.equal((await call('find_part', { query })).parts[0]?.id, id, query);
  for (const name of ['sound-arduino', 'flame-arduino', 'flame-esp32', 'eight-modules-arduino']) {
    const circuit = circuitOf(name);
    const result = await call('check_circuit', { circuit });
    assert.deepEqual([result.ok, result.checks], [true, []], name);
    assert.equal((await call('plan_breadboard', { circuit })).beside.length, circuit.parts.filter((p) => p.kind === 'ic').length, name);
  }
  // With the digit 0 for the letter O.
  const sound = circuitOf('sound-arduino');
  const digits = { ...sound, nets: sound.nets.map((n) => ({ ...n, pins: n.pins.map((p) => ({ 'U2.AO': 'U2.A0', 'U2.DO': 'U2.D0' })[p] ?? p) })) };
  assert.equal((await call('check_circuit', { circuit: digits })).ok, true);
  assert.deepEqual((await openedFrom(await call('plan_breadboard', { circuit: digits }))).nets, sound.nets);
});

test('the MQ-2 is not offered while it waits for its second reading, and works once it has it', async () => {
  for (const query of ['MQ-2', 'MQ2', 'gas', 'gas sensor', 'smoke']) assert.ok(!(await call('find_part', { query })).parts.some((p: { id: string }) => p.id === 'MQ-2'), query);
  assert.equal((await call('check_circuit', { circuit: waitingOf('gas-arduino') })).ok, false);

  for (const query of ['gas', 'smoke', 'MQ2']) assert.equal((await early('find_part', { query })).result.parts[0]?.id, 'MQ-2', query);
  const [gas] = (await early('find_part', { query: 'MQ-2' })).result.parts;
  assert.equal(gas.tell, 'Do not touch the metal can, as it gets hot. The labels are on the underside. Its first warm-up can take up to 48 hours.');
  for (const name of ['gas-arduino', 'gas-esp32', 'nine-modules-arduino', 'fourteen-modules-arduino']) {
    const circuit = waitingOf(name);
    const { result } = await early('check_circuit', { circuit });
    assert.deepEqual([result.ok, result.checks], [true, []], name);
    assert.equal((await early('plan_breadboard', { circuit })).result.beside.length, circuit.parts.filter((p) => p.kind === 'ic').length, name);
  }
});

test('so is the soil sensor', async () => {
  for (const query of ['soil', 'moisture', 'plant']) {
    assert.ok(!(await call('find_part', { query })).parts.some((p: { id: string }) => p.id === 'SOIL-MOISTURE'), query);
    assert.equal((await early('find_part', { query })).result.parts[0]?.id, 'SOIL-MOISTURE', query);
  }
  const [soil] = (await early('find_part', { query: 'soil' })).result.parts;
  assert.equal(soil.tell, 'Two wires join the fork to the other two pins, either way round. The labels may be under the pins.');
  for (const name of ['soil-moisture-arduino', 'soil-moisture-esp32']) {
    const circuit = waitingOf(name);
    assert.equal((await call('check_circuit', { circuit })).ok, false, name);
    const { result } = await early('check_circuit', { circuit });
    assert.deepEqual([result.ok, result.checks], [true, []], name);
    const { result: plan } = await early('plan_breadboard', { circuit });
    assert.equal(plan.beside.length, 2, name);
    assert.deepEqual((await fromShareCode(/#\/c\/([^/]+)/.exec(plan.link)![1], waiting.catalog)).parts[1], circuit.parts[1], name);
  }
});

test('the displays, the clock, the gyroscope, the line and the touch sensor are found, checked and planned', async () => {
  const words: Record<string, string[]> = { 'LCD1602-I2C': ['lcd', 'LCD 1602'], 'OLED-SSD1306': ['oled', 'SSD1306'], TM1637: ['TM1637'], DS3231: ['rtc', 'real time clock', 'DS3231'], 'MPU-6050': ['gyro', 'accelerometer', 'GY-521'], 'LINE-SENSOR': ['line sensor', 'TCRT5000'], TTP223: ['touch', 'touch sensor'] };
  for (const [id, queries] of Object.entries(words)) for (const query of queries) assert.equal((await call('find_part', { query })).parts[0]?.id, id, query);
  const part = async (query: string) => (await call('find_part', { query })).parts[0];
  const clock = await part('DS3231');
  assert.deepEqual(clock.pins.map((p: { name: string; optional?: true; goesTo?: string }) => [p.name, p.optional ?? p.goesTo]), [['32K', true], ['SQW', true], ['SCL', 'SCL'], ['SDA', 'SDA'], ['VCC', undefined], ['GND', undefined]]);
  assert.equal(clock.tell, 'Use a rechargeable LIR2032 in it, not a CR2032.');
  // All but one guide of it allow 5 V too, and none more than 5.5 V.
  assert.deepEqual(clock.limits, { supplyVolts: { min: 3.3, max: 5 }, absoluteMaxSupplyVolts: 5.5 });
  // What holds for one kind of board alone goes with its labels.
  assert.deepEqual((await part('line sensor')).labelSets, [
    { id: 'vcc-gnd-do-ao', labels: 'VCC GND DO AO', tell: 'The labels are on the side with the sensor.' },
    { id: 's-vplus-g', labels: 'S V+ G' },
  ]);
  for (const name of ['lcd-arduino', 'oled-esp32', 'four-digits-arduino', 'clock-pico', 'gyro-arduino', 'line-arduino', 'line-three-arduino', 'touch-arduino', 'oled-clock-arduino']) {
    const circuit = circuitOf(name);
    const result = await call('check_circuit', { circuit });
    assert.deepEqual([result.ok, result.checks], [true, []], name);
    const plan = await call('plan_breadboard', { circuit });
    assert.equal(plan.beside.length, circuit.parts.filter((p) => p.part !== 'RPI-PICO').length, name);
    assert.deepEqual((await fromShareCode(/#\/c\/([^/]+)/.exec(plan.link)![1], library.catalog)).parts, circuit.parts, name);
  }
  // By the labels on the board, and AD0 as many boards seem to print it.
  const three = circuitOf('line-three-arduino');
  const printed = { ...three, parts: [three.parts[0], { ...three.parts[1], labels: 'G V+ S' }], nets: three.nets.map((n) => ({ ...n, pins: n.pins.map((p) => ({ 'U2.VCC': 'U2.V+', 'U2.DO': 'U2.S', 'U2.GND': 'U2.G' })[p] ?? p) })) };
  assert.equal((await call('check_circuit', { circuit: printed })).ok, true);
  const gyro = circuitOf('gyro-arduino');
  const address = { ...gyro, nets: gyro.nets.map((n) => (n.name === 'GND' ? { ...n, pins: [...n.pins, 'U2.ADO'] } : n)) };
  const checked = await call('check_circuit', { circuit: address });
  assert.deepEqual([checked.ok, checked.checks], [true, []]);
  const wrong = { ...gyro, nets: gyro.nets.map((n) => ({ ...n, pins: n.pins.map((p) => (p === 'U1.A4' ? 'U1.D7' : p)) })) };
  assert.deepEqual((await call('check_circuit', { circuit: wrong })).checks.map((c: { message: string }) => c.message), ['U2 SDA is on U1 pin D7. Move it to SDA (A4).']);
});

test('the DHT11 is asked about with its two sets of labels, as boards with others are known', async () => {
  for (const query of ['dht11', 'humidity']) assert.equal((await call('find_part', { query })).parts[0]?.id, 'DHT11', query);
  assert.ok((await call('find_part', { query: 'temperature' })).parts.some((p: { id: string }) => p.id === 'DHT11'));
  const [found] = (await call('find_part', { query: 'dht11' })).parts;
  assert.deepEqual(found.labelSets, [{ id: 'plus-out-minus', labels: '+ out -' }, { id: 'vcc-data-gnd', labels: 'VCC DATA GND' }]);
  for (const name of ['dht11-arduino', 'dht11-esp32']) {
    const circuit = circuitOf(name);
    const result = await call('check_circuit', { circuit });
    assert.deepEqual([result.ok, result.checks], [true, []], name);
    const plan = await call('plan_breadboard', { circuit });
    assert.ok(plan.steps.some((s: string) => s.includes('At U2 out, ')), name);
    // Its labels go along in the link.
    assert.deepEqual((await fromShareCode(/#\/c\/([^/]+)/.exec(plan.link)![1], library.catalog)).parts[1], circuit.parts[1], name);
  }
  const dht = circuitOf('dht11-arduino');
  const on = (labels?: string) => ({ ...dht, parts: dht.parts.map(({ labels: _, ...p }) => (p.ref === 'U2' && labels ? { ...p, labels } : p)) });
  const open = await call('check_circuit', { circuit: on() });
  assert.equal(open.ok, false);
  assert.deepEqual(open.questions[0].choices.map((c: { printed: string }) => c.printed), ['+ out -', 'VCC DATA GND', 'Other']);
  const plan = (labels?: string) => callTool('plan_breadboard', { circuit: on(labels) }, { library, site: 'https://circuitplan.com' }) as Promise<any>;
  assert.match((await plan()).error, /Say which labels are on U2 first\./);
  assert.match((await plan('other')).error, /We can't wire U2 safely yet\./);
});

test('check_circuit and plan_breadboard take a module by its labels', async () => {
  const circuit = circuitOf('hcsr04-arduino');
  assert.deepEqual([(await call('check_circuit', { circuit })).ok, (await call('check_circuit', { circuit })).checks], [true, []]);
  const plan = await call('plan_breadboard', { circuit });
  assert.deepEqual(plan.chips, []);
  assert.deepEqual(plan.beside.map((b: { ref: string; note: string }) => [b.ref, b.note]).at(-1), ['U2', 'Lies flat above the breadboard; its wires go onto its pins, by the label printed at each.']);
  assert.deepEqual(
    plan.wires.filter((w: { from: string }) => w.from.startsWith('U2')).map((w: { from: string }) => w.from).sort(),
    ['U2 pin Echo', 'U2 pin GND', 'U2 pin Trig', 'U2 pin VCC'],
  );
  assert.ok(plan.steps.some((s: string) => s.includes('At U2 Trig, ')));
  assert.ok(plan.steps.some((s: string) => s.includes('[ ] On U2, VCC goes to + and GND to -.')));
  assert.ok(plan.steps.at(-1).includes('U2: VCC wire on +, GND wire on -.'));
  assert.deepEqual((await openedFrom(plan)).nets, circuit.nets);
  // Echo straight into a 3.3 V board.
  const esp = circuitOf('hcsr04-esp32');
  const straight = { ...esp, parts: esp.parts.slice(0, 2), nets: [...esp.nets.slice(0, 2), { name: 'ECHO', pins: ['U2.Echo', 'U1.GPIO18'] }, { name: 'GND', pins: ['U2.GND', 'U1.GND'] }] };
  const checked = await call('check_circuit', { circuit: straight });
  assert.equal(checked.ok, false);
  assert.deepEqual(checked.checks.map((c: { message: string }) => c.message), ['U2 Echo gives 5 V, too much for U1 pin GPIO18. Add a divider.']);
});

test('a circuit too crowded for flat wires comes with jumper wires, and says so', async () => {
  // Two chips with every pin of one joined to another place on the other.
  const pins = library.catalog.entry('CD4017BE')!.pins.map((p) => p.name);
  const nets = pins.map((name, i) => ({ name: `N${i}`, pins: [`U1.${name}`, `U2.${pins[(i * 7 + 3) % 16]}`] }));
  const circuit = { title: 'Crossed', supplies: [{ net: 'GND', volts: 0 }], parts: ['U1', 'U2'].map((ref) => ({ ref, kind: 'ic', part: 'CD4017BE' })), nets: [...nets, { name: 'GND', pins: [] }] };
  const plan = await call('plan_breadboard', { circuit, wires: 'flat' });
  assert.equal(plan.wireStyle, 'jumper');
  assert.match(plan.note, /too crowded for flat wires\. This board has jumper wires\./);
  assert.equal(plan.lengths, undefined);
  assert.ok(!plan.steps.some((s: string) => /Flat wire/.test(s)));
  assert.doesNotMatch(plan.link, /\/flat$/);
  // One that has them says which board the lengths are for.
  const { doubts: _, ...blinker } = circuitOf('ne555-blinker');
  assert.match((await call('plan_breadboard', { circuit: blinker, wires: 'flat' })).lengths, /red rail above its blue rail/);
});

test('a board that fails the second check is a fault of ours, not of the circuit', async () => {
  const check = () => [{ code: 'X', message: 'R1 is loose.' }] as any;
  const outcome = await callTool('plan_breadboard', { circuit: LED({ a: 'D1.A', k: 'D1.K' }) }, { library, site: 'https://circuitplan.com', check });
  assert.match((outcome as { error: string }).error, /a mistake in CircuitPlan, not in the circuit.*R1 is loose\./);
});

test('a reading by the client is asked about as the site asks about its own', async () => {
  const part = (ref: string, kind: string, x: number, more = {}) => ({ ref, kind, x, y: 300, ...more });
  const volts = [{ label: 'VCC', volts: 5 }, { label: 'GND', volts: 0 }];
  const readings: Record<string, any> = {
    // An LED that can never light as read.
    turn: {
      parts: [part('R1', 'resistor', 200, { value: '330' }), part('D1', 'led', 500)],
      nets: [{ label: 'VCC', pins: [{ ref: 'R1' }] }, { pins: [{ ref: 'R1' }, { ref: 'D1', label: 'K' }] }, { label: 'GND', pins: [{ ref: 'D1', label: 'A' }] }],
      supplies: volts,
    },
    // A switch whose middle leg isn't marked.
    legs: {
      parts: [part('S1', 'switch', 200), part('R1', 'resistor', 400, { value: '330' }), part('R2', 'resistor', 500, { value: '330' }), part('D1', 'led', 600), part('D2', 'led', 800)],
      nets: [
        { pins: [{ ref: 'S1' }, { ref: 'R1' }] },
        { label: 'VCC', pins: [{ ref: 'S1' }] },
        { pins: [{ ref: 'S1' }, { ref: 'R2' }] },
        { pins: [{ ref: 'R1' }, { ref: 'D1', label: 'A' }] },
        { pins: [{ ref: 'R2' }, { ref: 'D2', label: 'A' }] },
        { label: 'GND', pins: [{ ref: 'D1', label: 'K' }, { ref: 'D2', label: 'K' }] },
      ],
      supplies: volts,
    },
    // A battery whose minus was read apart from the ground symbol.
    battery: {
      parts: [part('BT1', 'battery', 100, { value: '9V' }), part('R1', 'resistor', 300, { value: '330' }), part('D1', 'led', 500), part('C1', 'capacitor', 700, { value: '100n' }), part('R2', 'resistor', 800, { value: '1k' })],
      nets: [
        { pins: [{ ref: 'BT1', label: '+' }, { ref: 'R1' }, { ref: 'C1' }] },
        { pins: [{ ref: 'R1' }, { ref: 'D1', label: 'A' }] },
        { pins: [{ ref: 'BT1', label: '-' }, { ref: 'D1', label: 'K' }, { ref: 'R2' }] },
        { label: 'GND', pins: [{ ref: 'C1' }, { ref: 'R2' }] },
      ],
      supplies: [{ label: 'GND', volts: 0 }],
    },
    // A supply with no voltage printed.
    bare: {
      parts: [part('R1', 'resistor', 200, { value: '330' }), part('D1', 'led', 500), part('C1', 'capacitor', 700, { value: '100n' })],
      nets: [{ label: 'VCC', pins: [{ ref: 'R1' }, { ref: 'C1' }] }, { pins: [{ ref: 'R1' }, { ref: 'D1', label: 'A' }] }, { label: 'GND', pins: [{ ref: 'D1', label: 'K' }, { ref: 'C1' }] }],
      supplies: [{ label: 'GND', volts: 0 }],
    },
  };
  const given: Record<string, any> = {};
  for (const [name, reading] of Object.entries(readings)) {
    const site = await readSchematic({ first: async () => reading }, library.catalog);
    given[name] = await call('import_schematic', { reading });
    assert.deepEqual([given[name].circuit, given[name].notes], [site.circuit, site.notes], name);
    // What it asks is still there in the next tool.
    const checked = await call('check_circuit', { circuit: given[name].circuit });
    assert.deepEqual(checked.doubts, site.circuit.doubts ?? [], name);
  }
  assert.ok(given.turn.circuit.doubts[0].turn);
  assert.match(given.turn.next, /swap its two pins/);
  assert.equal(given.legs.circuit.doubts[0].legs.length, 3);
  assert.match(given.legs.next, /as its "take" says/);
  assert.match(given.battery.circuit.doubts[0].note, /^The battery minus is joined to ground here/);
  assert.match(given.battery.next, /"away" list/);
  assert.ok(given.bare.notes.includes('VCC has no voltage on the schematic. Give the one you use.'));

  // The LED turned round, as the answer says to.
  const { doubts: _, ...circuit } = given.turn.circuit;
  const other: Record<string, string> = { 'D1.A': 'D1.K', 'D1.K': 'D1.A' };
  const turned = { ...circuit, nets: circuit.nets.map((n: { name: string; pins: string[] }) => ({ ...n, pins: n.pins.map((p) => other[p] ?? p) })) };
  assert.equal((await call('check_circuit', { circuit: turned })).ok, true);

  // A page that lies on its side is turned by the site; here only the client can.
  const lying = await call('import_schematic', { reading: { ...readings.bare, turn: 90 } });
  assert.match(lying.notes[0], /turn it 90 degrees clockwise and read it again/);
});

test('a file of KiCad 5 is told what to do, with its name or without', async () => {
  const text = 'EESchema Schematic File Version 4\nEELAYER 30 0\n';
  assert.match(await refused('import_schematic', { name: 'old.sch', text }), /KiCad 5 or older/);
  assert.match(await refused('import_schematic', { text }), /KiCad 5 or older/);
});

test('the circuit format in the descriptions names every field, and its example checks out', async () => {
  const check = TOOLS.find((t) => t.name === 'check_circuit')!;
  const fields = Object.keys((check.inputSchema.properties as any).circuit.properties);
  for (const field of ['open', 'runsOn', 'doubts', 'terminals']) assert.ok(fields.includes(field), field);
  for (const field of ['parts', 'nets', 'supplies', 'open', 'runsOn']) assert.match(check.description, new RegExp(`^- ${field}: `, 'm'));
  const example = /^Example: (.+)$/m.exec(check.description)![1];
  assert.equal((await call('check_circuit', { circuit: JSON.parse(example) })).ok, true);
});

test('connect_parts gives the wires between a board and its modules, what is asked, and a circuit that can be planned', async () => {
  const tool = TOOLS.find((t) => t.name === 'connect_parts')!;
  assert.ok(tool.description.length < 4096);
  const first = await call('connect_parts', { board: 'Uno', parts: ['HC-SR04', 'SG90', 'OLED display'] });
  const row = (r: { wires: { ref: string; wires: { label: string; to: string }[] }[] }, ref: string) => r.wires.find((g) => g.ref === ref)!.wires.map((w) => `${w.label} -> ${w.to}`);
  assert.deepEqual(row(first, 'U2'), ['VCC -> 5V', 'GND -> GND', 'Trig -> 7', 'Echo -> 8']);
  assert.deepEqual([row(first, 'M1'), row(first, 'U3')], [[], []]);
  assert.deepEqual(first.questions.map((q: { ref: string; ask: string }) => [q.ref, q.ask]), [['M1', 'Which colours are its wires?'], ['U3', 'Which labels are on your board?']]);
  assert.match(first.next, /Ask the user the questions/);

  // With the answers, one by its id and one as it is printed there.
  const parts = [{ part: 'HC-SR04', ref: 'U2' }, { part: 'SG90', ref: 'M1', labels: first.questions[0].choices[0].labels }, { part: 'OLED-SSD1306', ref: 'U3', labels: 'GND VCC SCL SDA' }];
  const result = await call('connect_parts', { board: 'ARDUINO-UNO', parts });
  assert.deepEqual([row(result, 'U2'), row(result, 'M1')], [row(first, 'U2'), ['red -> 5V', 'brown -> GND', 'orange -> 9']]);
  assert.deepEqual([result.problems, result.checks.map((c: { code: string }) => c.code), result.added, result.need], [[], ['OWN_SUPPLY'], undefined, [{ name: 'Female-to-male jumper wire', count: 8 }]]);
  assert.deepEqual(result.questions, [{ ask: 'What does the micro servo run from?', ref: 'M1', choices: [{ place: 'board', says: '5V pin' }, { place: 'battery', says: 'Battery' }], now: 'board', answer: 'Give M1 in parts "jumpers": { "power": the "place" of the choice the user picks }.', name: 'Micro servo' }]);
  assert.match(result.next, /^It is wired by the choice named in "now"/);
  assert.equal(result.moved, undefined);
  const battery = await call('connect_parts', { board: 'ARDUINO-UNO', parts: parts.map((p) => (p.ref === 'M1' ? { ...p, jumpers: { power: 'battery' } } : p)), kept: result.kept });
  assert.deepEqual([row(battery, 'M1')[0], battery.checks, battery.questions, battery.added], ['red -> 6 V battery +', [], undefined, [{ ref: 'BT1', name: '6 V battery', kind: 'battery', value: '6V' }]]);
  assert.deepEqual(battery.need, [{ name: '6 V battery', count: 1 }, { name: 'Female-to-male jumper wire', count: 8 }]);
  assert.equal(result.pins, 'const int TRIG_PIN = 7;\nconst int ECHO_PIN = 8;\nconst int SERVO_PIN = 9;\n// SDA is A4, SCL is A5');
  assert.equal((await call('check_circuit', { circuit: result.circuit })).ok, true);
  const plan = await call('plan_breadboard', { circuit: result.circuit });
  assert.doesNotMatch(JSON.stringify(plan), /undefined/);
  // What is said has the names of the parts, and the data their refs.
  assert.deepEqual(result.wires.map((g: { ref: string; name: string }) => [g.ref, g.name]), [['U2', 'HC-SR04'], ['M1', 'Micro servo'], ['U3', 'OLED display']]);
  assert.deepEqual([plan.beside.map((b: { ref: string; name: string }) => [b.ref, b.name])[0], plan.wires.some((w: { from: string }) => w.from === 'HC-SR04 pin Trig')], [['U1', 'Uno'], true]);
  for (const said of [plan.steps, plan.checks.map((c: { message: string }) => c.message), plan.wires.flatMap((w: { from: string; to: string }) => [w.from, w.to])]) assert.doesNotMatch(JSON.stringify(said), /\b(?:U|M|R|BT)\d+\b/);
  assert.deepEqual(await openedFrom(result), result.circuit);

  // Without the first part, the others stay where they were.
  const less = await call('connect_parts', { board: 'Uno', parts: parts.slice(1), kept: result.kept, pins: { 'M1.PWM': 'D9' } });
  assert.deepEqual([row(less, 'M1'), row(less, 'U3')], [row(result, 'M1'), row(result, 'U3')]);
});

test('connect_parts says what it can not wire, and refuses what is no list of parts', async () => {
  const esp = await call('connect_parts', { board: 'ESP32-DEVKITC', parts: ['HC-SR04'] });
  assert.deepEqual(esp.wires[0].wires.find((w: { label: string }) => w.label === 'Echo').through, ['1 kΩ resistor', '2 kΩ resistor']);
  // As the screen's "You also need": each once, with how many.
  assert.deepEqual(esp.need, [{ name: '1 kΩ resistor', count: 1 }, { name: '2 kΩ resistor', count: 1 }, { name: 'Female-to-male jumper wire', count: 8 }]);
  assert.deepEqual((await call('connect_parts', { board: 'Uno', parts: [{ part: 'ULN2003-BOARD', labels: 'in1-in4-minus-plus' }, '28BYJ-48'] })).need[0], { name: '5 V supply', count: 1 });
  const said = async (args: Record<string, unknown>) => (await call('connect_parts', args)).problems.map((p: { message: string }) => p.message);
  assert.deepEqual(await said({ board: 'ESP32 DevKit V1', parts: ['HC-SR04'] }), ['The HC-SR04 needs 5 V. This board has no steady 5 V pin.']);
  assert.deepEqual(await said({ board: 'toaster', parts: ['HC-SR04'] }), ['Connect needs a board, such as an Uno.']);
  assert.deepEqual(await said({ board: 'Pico', parts: ['frobnicator'] }), ['We don\'t know "frobnicator" yet.']);
  assert.deepEqual(await said({ board: 'Uno', parts: ['HC-SR04'], pins: { 'U2.Trig': 'D0' } }), ['Pin 0 is for the USB cable. Pick another pin.']);
  // Nothing is built yet, so the wires may go where all the parts fit.
  const full = await call('connect_parts', { board: 'Uno', parts: ['LCD1602-I2C', { part: 'DS3231', labels: '32k-sqw-scl-sda-vcc-gnd' }] });
  assert.ok(full.wires.every((g: { wires: unknown[] }) => g.wires.length) && !full.canMove);
  assert.match(await refused('connect_parts', { parts: ['HC-SR04'] }), /board must be text/);
  assert.match(await refused('connect_parts', { board: 'Uno', parts: 'HC-SR04' }), /parts must be a list/);
  assert.match(await refused('connect_parts', { board: 'Uno', parts: [] }), /at least one part/);
  assert.match(await refused('connect_parts', { board: 'Uno', parts: [7] }), /Part 1 must be an object/);
  assert.match(await refused('connect_parts', { board: 'Uno', parts: ['HC-SR04'], kept: 3 }), /kept must be an object/);
});

test('motors, servos and their drivers are found by everyday words, asked about, checked and planned', async () => {
  const words: Record<string, string[]> = { SG90: ['SG90', 'MG90S', 'micro servo'], 'TT-MOTOR': ['DC motor', 'TT motor', 'gear motor'], L298N: ['L298N'], L9110S: ['L9110S'], 'ULN2003-BOARD': ['stepper driver'], '28BYJ-48': ['28BYJ-48'], 'HC-05': ['HC-05'], 'HC-06': ['HC-06'], 'SPEED-SENSOR': ['speed sensor', 'HC-020K'], PCA9685: ['PCA9685', 'servo driver'] };
  for (const [id, queries] of Object.entries(words)) for (const query of queries) assert.equal((await call('find_part', { query })).parts[0]?.id, id, query);
  assert.ok((await call('find_part', { query: 'bluetooth' })).parts.some((p: { id: string }) => p.id === 'HC-05'));
  const [driver] = (await call('find_part', { query: 'L298N' })).parts;
  const pin = (p: { pins: { name: string }[] }, name: string) => p.pins.find((x) => x.name === name);
  assert.deepEqual(pin(driver, 'ENA'), { name: 'ENA', labels: ['ENA'], type: 'terminal', optional: true, neverWired: 'its jumper stays on it' });
  assert.deepEqual(pin((await call('find_part', { query: 'HC-06' })).parts[0], 'RXD'), { name: 'RXD', label: 'RXD', type: 'input', maxVolts: 3.3 });

  for (const name of ['motors-l298n-arduino', 'motors-l9110s-arduino', 'servo-arduino', 'stepper-arduino', 'bluetooth-arduino', 'bluetooth-esp32', 'bluetooth-hc06-arduino', 'speed-arduino', 'speed-esp32', 'servos-pca9685-arduino', 'robot-car-arduino']) {
    const circuit = circuitOf(name);
    const result = await call('check_circuit', { circuit });
    assert.equal(result.ok, true, name);
    const plan = await call('plan_breadboard', { circuit });
    assert.doesNotMatch(JSON.stringify(plan), /undefined/, name);
    const back = await fromShareCode(/#\/c\/([^/]+)/.exec(plan.link)![1], library.catalog);
    assert.deepEqual([back.parts, back.nets], [circuit.parts, circuit.nets], name);
  }

  const l298n = circuitOf('motors-l298n-arduino');
  const open = await call('check_circuit', { circuit: { ...l298n, parts: l298n.parts.map(({ labels: _, ...p }) => p) } });
  assert.deepEqual(open.questions.map((q: { ref: string; choices: { printed: string }[]; answer: string }) => [q.ref, q.choices.map((c) => c.printed), q.answer]), [['U2', ['+12V GND +5V', 'Other'], 'Look on the underside. Any order is fine. Give U2 in parts the "labels" of the choice the user picks.']]);
  const plan = await call('plan_breadboard', { circuit: l298n });
  assert.deepEqual(plan.straight.map((d: { joins: { from: string; to: string }[] }) => [d.joins[0].from, d.joins[0].to]).slice(-2), [['BT1 red wire', 'U2 terminal +12V'], ['BT1 black wire', 'U2 terminal GND']]);
  const servos = await call('plan_breadboard', { circuit: circuitOf('servos-pca9685-arduino') });
  const plug = servos.straight.find((d: { joins: unknown[] }) => d.joins.length === 3);
  assert.deepEqual([plug.joins.map((j: { from: string; to: string }) => [j.from, j.to]), plug.note], [[['M1 orange wire', 'U2 number 0, row PWM'], ['M1 red wire', 'U2 number 0, row V+'], ['M1 brown wire', 'U2 number 0, row GND']], 'The plug of M1 goes onto the three pins of number 0 on U2 as a whole.']);
});

test('the relay, the buzzer, the lamps, the reader, the matrix and the switches are found, checked and planned', async () => {
  const words: Record<string, string[]> = {
    'RELAY-MODULE': ['relay module'], 'BUZZER-MODULE': ['buzzer module'], 'WS2812-STRIP': ['led strip', 'neopixel', 'WS2812B'], RC522: ['rfid', 'RC522', 'nfc'], 'MAX7219-MATRIX': ['matrix', 'MAX7219', '8x8'],
    'RGB-LED': ['rgb led', 'KY-016', 'KY-009'], 'SW-420': ['vibration', 'SW-420', 'shake'], DS1302: ['DS1302'], 'IR-RECEIVER': ['ir receiver', 'KY-022', 'remote control'], 'KY-020': ['tilt', 'tilt switch', 'KY-020'],
  };
  for (const [id, queries] of Object.entries(words)) for (const query of queries) assert.ok((await call('find_part', { query })).parts.slice(0, 2).some((p: { id: string }) => p.id === id), query);
  for (const name of ['relay-arduino', 'buzzer-esp32', 'led-strip-arduino', 'rfid-esp32', 'matrix-arduino', 'rgb-led-arduino', 'vibration-arduino', 'ds1302-pico', 'ir-receiver-esp32', 'tilt-arduino']) {
    const circuit = circuitOf(name);
    const result = await call('check_circuit', { circuit });
    assert.deepEqual([result.ok, result.checks], [true, []], name);
    const plan = await call('plan_breadboard', { circuit });
    assert.doesNotMatch(JSON.stringify(plan), /undefined/, name);
    assert.deepEqual((await openedFrom(plan)).nets, circuit.nets, name);
  }
  // A pin by the symbol printed at it, and one with nothing: in the question, at the pin and in the plan.
  const tilt = circuitOf('tilt-arduino');
  const open = await call('check_circuit', { circuit: { ...tilt, parts: tilt.parts.map(({ labels: _, ...p }) => p) } });
  assert.deepEqual(open.questions[0].choices.map((c: { printed: string }) => c.printed), ['S - and one blank', 'Other']);
  const plan = await call('plan_breadboard', { circuit: { ...tilt, parts: tilt.parts.map((p) => (p.ref === 'U2' ? { ...p, labels: 'S - and one blank' } : p)) } });
  assert.ok(plan.wires.some((w: { from: string }) => w.from === 'U2 pin with no label'));
  assert.ok(plan.steps.some((s: string) => s.includes('At U2 pin with no label, ')));
  assert.deepEqual((await call('connect_parts', { board: 'Uno', parts: ['RC522'] })).problems.map((p: { message: string }) => p.message), ['The RFID reader takes 3.3 V signals and the Uno sends 5 V. Use an ESP32 or a Pico.']);
});

test('connect_parts says which wires of a built circuit move first, when a second servo or a motor comes and when it goes', async () => {
  const description = TOOLS.find((t) => t.name === 'connect_parts')!.description;
  assert.match(description, /"moved" says which wires a user who built it has to move first/);
  assert.doesNotMatch(description, /without moving a wire/);
  const servo = (ref: string) => ({ part: 'SG90', ref, labels: 'brown-red-orange' });
  for (const [board, pin] of [['Uno', '5V'], ['Pico', 'VBUS']]) {
    const one = await call('connect_parts', { board, parts: [{ ...servo('M1'), jumpers: { power: 'board' } }, 'HC-SR04'] });
    assert.deepEqual([one.moved, one.questions, one.kept.feeds['M1.VCC']], [undefined, undefined, `U1.${pin}`]);
    // As an assistant gives it back.
    const kept = JSON.parse(JSON.stringify(one.kept));
    const parts = [{ ...servo('M1'), jumpers: { power: 'board' } }, { part: 'HC-SR04', ref: 'U2' }];
    const two = await call('connect_parts', { board, parts: [...parts, servo('M2')], kept });
    assert.deepEqual(two.moved, ['Micro servo 1 now runs from the 6 V battery. Its red wire moves.', 'The rails changed. Take the old wires off first.']);
    assert.deepEqual([two.notes, two.questions], [[`The ${pin} pin can run one servo only.`], undefined]);
    assert.match(two.next, /^First tell the user each line of "moved"/);
    const back = await call('connect_parts', { board, parts, kept: two.kept });
    assert.deepEqual(back.moved, [`The micro servo now runs from the ${pin} pin. Its red wire moves.`, 'The rails changed. Take the old wires off first.']);
    const motor = await call('connect_parts', { board, parts: [...parts, { part: 'L9110S', labels: 'xx' }, 'TT-MOTOR'], kept });
    assert.equal(motor.moved.length, 2);
    // Where nothing that was built changes, nothing is said.
    assert.equal((await call('connect_parts', { board, parts, kept })).moved, undefined);
  }
});

// Test dummies of robotics parts (core/test/robot-parts.ts), which the server never has.
const robotics = { ...library, catalog: createCatalog([...files.parts, ...DUMMIES], { minReviews: 2 }) };
const robot = (name: string, args: Record<string, unknown>) => callTool(name, args, { library: robotics, site: 'https://circuitplan.com' }) as Promise<any>;

test('a servo is asked about by its colours, a motor driver by its jumper, and the plan has the answers', async () => {
  const [servo] = (await robot('find_part', { query: 'test servo' })).result.parts;
  assert.deepEqual(servo.pins, [
    { name: 'GND', colours: ['brown', 'black'], type: 'ground', end: 'wire with a contact at its end' },
    { name: 'VCC', colours: ['red'], type: 'supply', end: 'wire with a contact at its end' },
    { name: 'PWM', colours: ['orange', 'white'], type: 'input', end: 'wire with a contact at its end' },
  ]);
  const [driver] = (await robot('find_part', { query: 'test motor driver' })).result.parts;
  assert.deepEqual(driver.pins.find((p: { name: string }) => p.name === 'VS'), { name: 'VS', label: 'VS', type: 'supply', end: 'screw terminal', takes: { min: 5, max: 12 } });
  assert.equal(driver.jumpers[0].id, '5v-en');

  const servoToo = { ...withFive(), parts: [...withFive().parts, { ref: 'M3', kind: 'ic' as const, part: 'TEST-SERVO' }], nets: withFive().nets.map((n) => ({ ...n, pins: [...n.pins, ...({ GND: ['M3.GND'], '5V': ['M3.VCC'], IN1: ['M3.PWM'] }[n.name] ?? [])] })) };
  const open = (await robot('check_circuit', { circuit: servoToo })).result;
  assert.equal(open.ok, false);
  assert.deepEqual(open.questions, [
    {
      ask: 'Which colours are its wires?',
      ref: 'M3',
      choices: [{ labels: 'brown-red-orange', printed: 'brown red orange' }, { labels: 'black-red-white', printed: 'black red white' }, { labels: 'other', printed: 'Other' }],
      answer: 'Any order is fine. Give M3 in parts the "labels" of the choice the user picks.',
    },
    {
      ask: 'Is the 5V-EN jumper on U2 in place?',
      ref: 'U2',
      choices: [{ place: 'on', says: 'In place' }, { place: 'off', says: 'Taken off' }],
      answer: 'Give U2 in parts "jumpers": { "5v-en": the "place" of the choice the user picks }.',
    },
  ]);
  assert.match((await robot('plan_breadboard', { circuit: servoToo })).error, /Say which colours the wires of M3 are first\. Say where the 5V-EN jumper on U2 is first\./);

  const said = { ...servoToo, parts: servoToo.parts.map((p) => (p.ref === 'M3' ? { ...p, labels: 'black red white' } : p.ref === 'U2' ? { ...p, jumpers: { '5v-en': 'off' } } : p)) };
  assert.deepEqual((await robot('check_circuit', { circuit: said })).result.checks, []);
  const plan = (await robot('plan_breadboard', { circuit: said })).result;
  assert.deepEqual(plan.straight.map((d: { joins: { from: string; to: string }[] }) => d.joins.map((j) => [j.from, j.to])), [[['M1 wire 1', 'U2 terminal OUT1']], [['M1 wire 2', 'U2 terminal OUT2']], [['BT1 red wire', 'U2 terminal VS']]]);
  assert.ok(plan.wires.some((w: { from: string }) => w.from === 'M3 white wire') && plan.wires.some((w: { from: string }) => w.from === 'U2 terminal GND'));
  assert.ok(plan.supplies.every((s: { from?: string }) => s.from === 'U1, over USB'));
  assert.ok(plan.steps.some((s: string) => s.includes('Plug in the USB cable, upload your program, then put the batteries in.')));
  const back = await fromShareCode(/#\/c\/([^/]+)/.exec(plan.link)![1], robotics.catalog);
  assert.deepEqual([back.parts.find((p) => p.ref === 'M3')!.labels, back.parts.find((p) => p.ref === 'U2')!.jumpers], ['black-red-white', { '5v-en': 'off' }]);
  // In place, the two 5 V would meet.
  const on = { ...said, parts: said.parts.map((p) => (p.ref === 'U2' ? { ...p, jumpers: { '5v-en': 'on' } } : p)) };
  assert.deepEqual((await robot('check_circuit', { circuit: on })).result.checks.map((c: { severity: string; message: string }) => [c.severity, c.message]), [['danger', 'U2 5V and U1 5V both feed one wire. Take the 5V-EN jumper off.']]);

  const plug = (await robot('plan_breadboard', { circuit: stepper() })).result;
  assert.deepEqual([plug.straight.length, plug.straight[0].joins.length, plug.straight[0].note], [1, 5, 'The plug of M1 goes into the socket on U2 as a whole.']);
});
