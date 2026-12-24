import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { electricalChecks } from '../../core/src/checks.ts';
import type { Circuit } from '../../core/src/circuit.ts';
import { notChecked } from '../../core/src/findings.ts';
import { readSchematic } from '../../core/src/read-flow.ts';
import { fromShareCode } from '../../core/src/share.ts';
import { supplyIssues, validateCircuit } from '../../core/src/validate.ts';
import { catalogInBuild, readCatalogFiles } from '../catalog-files.ts';
import { CATALOG_FILE, callTool, libraryFrom, TOOLS } from '../tools.ts';

const files = readCatalogFiles();
const library = libraryFrom(files);
const root = new URL('../../', import.meta.url);
const fixture = (path: string) => readFileSync(new URL(`fixtures/${path}`, root), 'utf8');
const circuitOf = (name: string): Circuit => JSON.parse(fixture(`circuits/${name}.json`));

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
  assert.ok(plan.steps.some((s: string) => /^\d+\. Place U1 \(NE555P\)\..*Notch faces left/.test(s)));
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
  assert.ok(jTop.steps.some((s: string) => s.includes(`Notch faces left. The dot marks pin 1, at ${pin(1)}.`)));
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
      assert.match(w.note, /stops in the middle.*can be left out/);
    }
    assert.ok(plan.steps.some((s: string) => /^\d+\. Join the top red rail in the middle\. .*At column 29, column 34\. .*leave this wire out/.test(s)));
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
  assert.ok(notes.includes("A netlist doesn't say which capacitors are electrolytic. If C1 is, make it one in the circuit and check which leg is +."), notes.join('\n'));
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
  assert.ok(plan.steps.some((s: string) => s.includes('[ ] Mains can kill: never plug this board into the wall.')));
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
  assert.match((await call('plan_breadboard', { circuit: arduino })).steps.at(-1), /Compare it with what your lab sheet says\. It doesn't work\? \[ \] Unplug the USB cable first\./);
});

test('the check before power gives the datasheet of each part only AI has read', async () => {
  const { doubts: _, ...arduino } = circuitOf('arduino-blink');
  const before = (await call('plan_breadboard', { circuit: arduino })).steps.find((s: string) => /Before you power on/.test(s));
  const { datasheet } = (await call('find_part', { query: 'ARDUINO-UNO' })).parts[0];
  assert.ok(before.includes(`U1's pins against its datasheet: only AI has checked them. U1 board datasheet: ${datasheet.url}#page=${datasheet.page}`), before);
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

test('a circuit too crowded for flat wires comes with jumper wires, and says so', async () => {
  // Two chips with every pin of one joined to another place on the other.
  const pins = library.catalog.entry('CD4017BE')!.pins.map((p) => p.name);
  const nets = pins.map((name, i) => ({ name: `N${i}`, pins: [`U1.${name}`, `U2.${pins[(i * 7 + 3) % 16]}`] }));
  const circuit = { title: 'Crossed', supplies: [{ net: 'GND', volts: 0 }], parts: ['U1', 'U2'].map((ref) => ({ ref, kind: 'ic', part: 'CD4017BE' })), nets: [...nets, { name: 'GND', pins: [] }] };
  const plan = await call('plan_breadboard', { circuit, wires: 'flat' });
  assert.equal(plan.wireStyle, 'jumper');
  assert.match(plan.note, /too crowded\. This board has jumper wires\./);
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
  assert.match(given.battery.circuit.doubts[0].note, /battery minus and the ground symbol/);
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
