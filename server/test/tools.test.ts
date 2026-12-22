import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { Circuit } from '../../core/src/circuit.ts';
import { fromShareCode } from '../../core/src/share.ts';
import { catalogInBuild, readCatalogFiles } from '../catalog-files.ts';
import { CATALOG_FILE, callTool, libraryFrom } from '../tools.ts';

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
