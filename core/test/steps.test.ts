import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { resistorBands } from '../src/bands.ts';
import { flatLine, holeName, railY } from '../src/board.ts';
import type { RailOrder } from '../src/board.ts';
import { createCatalog } from '../src/catalog.ts';
import { CIRCUIT_FORMAT } from '../src/circuit.ts';
import type { Circuit } from '../src/circuit.ts';
import { MOST_CHECKS } from '../src/faults.ts';
import type { PlacedJumper } from '../src/place.ts';
import { placeCircuit } from '../src/place.ts';
import { buildSteps, groupOrder, STEP_GROUPS, wireOrder } from '../src/steps.ts';
import type { BuildStep, StepGroup } from '../src/steps.ts';
import { loadCatalogEntries, loadFixture } from './helpers.ts';

const catalog = createCatalog(loadCatalogEntries(), { minReviews: 2 });

test('resistor colour bands', () => {
  assert.deepEqual(resistorBands(1000), ['brown', 'black', 'red', 'gold']);
  assert.deepEqual(resistorBands(47000), ['yellow', 'violet', 'orange', 'gold']);
  assert.deepEqual(resistorBands(470), ['yellow', 'violet', 'brown', 'gold']);
  assert.deepEqual(resistorBands(10), ['brown', 'black', 'black', 'gold']);
  assert.deepEqual(resistorBands(2.2), ['red', 'red', 'gold', 'gold']);
  assert.deepEqual(resistorBands(1e6), ['brown', 'black', 'green', 'gold']);
  assert.equal(resistorBands(0), undefined);
});

const steps = () => {
  const circuit = loadFixture('ne555-blinker');
  return buildSteps(circuit, catalog, placeCircuit(circuit, catalog));
};

test('every placed thing gets exactly one step', () => {
  const circuit = loadFixture('ne555-blinker');
  const placement = placeCircuit(circuit, catalog);
  const items = buildSteps(circuit, catalog, placement).flatMap((s) => (s.item ? [`${s.item.type}:${s.item.id}`] : []));
  const expected = [
    ...placement.ics.map((i) => `ic:${i.ref}`),
    ...placement.parts.map((p) => `part:${p.ref}`),
    ...placement.jumpers.map((j) => `jumper:${j.id}`),
  ];
  assert.deepEqual([...items].sort(), [...expected].sort());
});

test('groups come in build order: parts before jumper wires, flat wires before parts', () => {
  const circuit = loadFixture('ne555-blinker');
  const flatPlacement = placeCircuit(circuit, catalog, undefined, { wires: 'flat' });
  assert.equal(flatPlacement.wires, 'flat');
  const jumper = steps();
  const flat = buildSteps(circuit, catalog, flatPlacement);
  const inOrder = (all: BuildStep[], order: readonly StepGroup[]) => {
    const seen = all.map((s) => order.indexOf(s.group));
    assert.deepEqual(seen, [...seen].sort((a, b) => a - b));
  };
  inOrder(jumper, ['Kit', 'Power', 'Chips', 'Parts', 'Wires', 'Check']);
  inOrder(flat, ['Kit', 'Power', 'Chips', 'Wires', 'Parts', 'Check']);
  // The tabs over the steps follow them.
  assert.deepEqual(groupOrder(jumper), ['Kit', 'Power', 'Chips', 'Parts', 'Wires', 'Check']);
  assert.deepEqual(groupOrder(flat), STEP_GROUPS);
  // A wire to a part's strip names it: the part is in already before a jumper wire, not yet
  // before a flat one.
  const notes = (all: BuildStep[]) => all.filter((s) => s.group === 'Wires').flatMap((s) => s.notes).join(' ');
  assert.match(notes(jumper), /the strip of [A-Z]+\d/);
  assert.doesNotMatch(notes(jumper), /the strip for /);
  assert.match(notes(flat), /the strip for [A-Z]+\d/);
});

test('flat parts go in before standing ones', () => {
  const parts = steps().filter((s) => s.group === 'Parts').map((s) => s.title.split(' ')[1]);
  const firstStanding = parts.findIndex((r) => !r.startsWith('R'));
  assert.ok(parts.slice(firstStanding).every((r) => !r.startsWith('R')));
});

test('polarized parts and the chip say which way round they go', () => {
  const all = steps();
  const note = (ref: string) => all.find((s) => s.item?.id === ref)!.notes.join(' ');
  assert.match(note('U1'), /Notch faces left/);
  assert.match(note('D1'), /Long leg \(anode\)/);
  assert.match(note('C1'), /stripe marks the minus leg/);
});

test('the guide ends with a checklist, power on, and what to see', () => {
  const all = steps();
  const [check, power, done] = all.slice(-3);
  assert.deepEqual(done.finish?.see, ['D1 blinks about 1.5 times a second.']);
  assert.equal(check.title, 'Before you power on');
  assert.ok(check.checklist!.includes('The supply is switched off.'));
  assert.ok(check.checklist!.includes('The supply is set to +9 V.'));
  assert.equal(power.title, 'Power on');
});

test('signal leads go in before the checks and the power, and are checked too', () => {
  const circuit = loadFixture('ne555-blinker');
  const withNames = (...pins: string[]) => ({ ...circuit, terminals: pins.map((pin, i) => ({ name: `IN${i + 1}`, pin })) });
  const stepsOf = (c: typeof circuit) => buildSteps(c, catalog, placeCircuit(c, catalog));
  const last = (c: typeof circuit) => stepsOf(c).slice(-4);
  const [signals, check, power, done] = last(withNames('R1.1', 'R2.1'));
  assert.deepEqual([signals, check, power, done].map((s) => s.title), ['Connect your signals', 'Before you power on', 'Power on', "It's built!"]);
  assert.deepEqual(signals.notes, ['Use the top blue rail as the ground of your signal and meter.', 'Keep a signal source off until the power is on.']);
  assert.ok(check.checklist!.includes('Every signal lead is in the hole its step says.'));
  assert.ok(last(withNames('R1.1'))[1].checklist!.includes('The signal lead is in the hole its step says.'));
  // A circuit with no names at its wires has no such step, and no such line.
  assert.ok(!stepsOf(circuit).some((s) => s.title === 'Connect your signals' || s.checklist?.some((l) => /signal/.test(l))));
  // On mains nothing more is said about its source.
  const mains = last({ ...withNames('R1.1', 'R2.1'), runsOn: { is: 'mains', words: '230V AC' } });
  assert.equal(mains[0].title, 'Connect your signals');
  assert.deepEqual(mains[0].notes, ['Use the top blue rail as the ground of your signal and meter.']);
  assert.ok(!mains[1].checklist!.some((l) => /signal/.test(l)));
});

test('the guide opens with a counted parts list, like a flat-pack manual', () => {
  const circuit = loadFixture('ne555-blinker');
  const placement = placeCircuit(circuit, catalog);
  const [first] = buildSteps(circuit, catalog, placement);
  assert.equal(first.group, 'Kit');
  const kit = first.kit!;
  const count = (kind: string) => kit.filter((k) => k.kind === kind).reduce((t, k) => t + k.count, 0);
  assert.equal(count('board'), 1);
  assert.equal(count('ic'), 1);
  assert.equal(count('resistor'), 3);
  assert.equal(count('wire'), placement.jumpers.length);
  assert.deepEqual(kit.find((k) => k.label === '1 kΩ')?.bands, ['brown', 'black', 'red', 'gold']);
  assert.ok(kit.some((k) => k.kind === 'supply' && k.label.includes('+9 V')));
});

test('a capacitor value without its unit is listed as written, not as farads', () => {
  const blinker = loadFixture('ne555-blinker');
  const circuit = { ...blinker, parts: blinker.parts.map((p) => (p.ref === 'C2' ? { ...p, value: '0.1' } : p)) };
  const all = buildSteps(circuit, catalog, placeCircuit(circuit, catalog));
  const kit = all[0].kit!.filter((k) => k.kind === 'capacitor' || k.kind === 'capacitor-polarized').map((k) => k.label);
  assert.deepEqual(kit.sort(), ['0.1', '10 µF']);
  assert.ok(all.some((s) => s.title === 'Place C2 (0.1)'));
});

test('every step that puts something in says what it needs', () => {
  const all = steps();
  for (const s of all.filter((x) => x.item)) assert.ok(s.need, s.title);
});

// From issue 1: two flat wires cross, and the 3D view laid them the other way round from the steps.
const multivibrator: Circuit = {
  format: CIRCUIT_FORMAT,
  title: 'Monostable/bistable multivibrator with two 2N3904 transistors',
  supplies: [
    { net: '+9V', volts: 9 },
    { net: 'GND', volts: 0 },
  ],
  parts: [
    ...(['1k8', '1k8', '47k', '47k', '100k', '100k', '10k'] as const).map((value, i) => ({ ref: `R${i + 1}`, kind: 'resistor' as const, value })),
    { ref: 'Q1', kind: 'ic', part: '2N3904' },
    { ref: 'Q2', kind: 'ic', part: '2N3904' },
    { ref: 'D1', kind: 'diode' },
    { ref: 'D2', kind: 'diode' },
    { ref: 'C1', kind: 'capacitor', value: '10n' },
    { ref: 'C2', kind: 'capacitor', value: '10n' },
  ],
  nets: [
    { name: '+9V', pins: ['R1.1', 'R2.1'] },
    { name: 'QBAR_OUT', pins: ['R1.2', 'R3.1', 'R5.1', 'Q1.C'] },
    { name: 'Q_OUT', pins: ['R2.2', 'R4.1', 'R6.1', 'Q2.C'] },
    { name: 'N1', pins: ['R3.2', 'Q2.B', 'D2.A'] },
    { name: 'N2', pins: ['R4.2', 'Q1.B', 'D1.A'] },
    { name: 'N3', pins: ['R5.2', 'D1.K', 'C1.1'] },
    { name: 'N4', pins: ['R6.2', 'D2.K', 'C2.1'] },
    { name: 'N5', pins: ['C1.2', 'C2.2', 'R7.1'] },
    { name: 'GND', pins: ['Q1.E', 'Q2.E', 'R7.2'] },
  ],
};

test('the wires across the middle come right after the rails are joined, and say when they can be left out', () => {
  const circuit: Circuit = JSON.parse(readFileSync(new URL('../../fixtures/stress/clock-module.json', import.meta.url), 'utf8'));
  for (const wires of ['jumper', 'flat'] as const) {
    const all = buildSteps(circuit, catalog, placeCircuit(circuit, catalog, undefined, { wires }));
    const at = all.flatMap((s, i) => (s.title.endsWith('in the middle') ? [i] : []));
    assert.deepEqual(
      at.map((i) => all[i].title),
      ['Join the top red rail in the middle', 'Join the top blue rail in the middle', 'Join the bottom red rail in the middle', 'Join the bottom blue rail in the middle'],
    );
    assert.equal(at[3] - at[0], 3);
    assert.equal(all[at[0] - 1].title, 'Join the blue rails');
    for (const i of at) assert.ok(all[i].notes.some((n) => n.includes('leave this wire out')));
    assert.ok(all.find((s) => s.title === 'Power on')!.notes.includes('Any hole along the same rail works.'));
  }
  // A short circuit has no such wire, so only its own half of the rail works.
  assert.ok(!steps().some((s) => s.title.endsWith('in the middle')));
  assert.ok(steps().find((s) => s.title === 'Power on')!.notes.includes('Any hole along the same rail works, on the same half of the board.'));
});

test('flat wires are listed in the order the 3D view lays them, so a wire that crosses another goes in after it', () => {
  const placement = placeCircuit(multivibrator, catalog, undefined, { wires: 'flat' });
  const listed = buildSteps(multivibrator, catalog, placement).flatMap((s) => (s.item?.type === 'jumper' ? [s.item.id] : []));
  assert.deepEqual(listed, wireOrder(placement.jumpers).map((j) => j.id));
  // The case from the issue is on the board of the counter: two wires that cross, which are not in
  // the order the placer made them.
  const counter: Circuit = JSON.parse(readFileSync(new URL('../../fixtures/stress/seven-segment-counter.json', import.meta.url), 'utf8'));
  const crossing = placeCircuit(counter, catalog, undefined, { wires: 'flat' });
  assert.deepEqual(
    buildSteps(counter, catalog, crossing).flatMap((s) => (s.item?.type === 'jumper' ? [s.item.id] : [])),
    wireOrder(crossing.jumpers).map((j) => j.id),
  );
  const lines = (j: PlacedJumper) => {
    const l = flatLine(j.from, j.path ?? [], j.to);
    return l.slice(1).map((q, i) => [l[i], q] as const);
  };
  const inside = (v: number, a: number, b: number) => v > Math.min(a, b) && v < Math.max(a, b);
  const cross = (a: PlacedJumper, b: PlacedJumper) =>
    lines(a).some(([p, q]) =>
      lines(b).some(([c, d]) => (p.y === q.y && c.col === d.col ? inside(c.col, p.col, q.col) && inside(p.y, c.y, d.y) : p.col === q.col && c.y === d.y && inside(p.col, c.col, d.col) && inside(c.y, p.y, q.y))),
    );
  const order = wireOrder(crossing.jumpers);
  const swapped = order.some((a, i) => order.slice(i + 1).some((b) => cross(a, b) && crossing.jumpers.indexOf(a) > crossing.jumpers.indexOf(b)));
  assert.ok(swapped);
});

test('a flat wire to a rail is as long as it is on a board with its rails the other way round', () => {
  const circuit = loadFixture('ne555-blinker');
  const placement = placeCircuit(circuit, catalog, undefined, { wires: 'flat' });
  const swapped: RailOrder = { top: 'blue-red', bottom: 'blue-red' };
  const lengths = (s: BuildStep[]) => s.filter((x) => x.detail.startsWith('Flat wire')).map((x) => x.detail);
  const usual = lengths(buildSteps(circuit, catalog, placement));
  const other = lengths(buildSteps(circuit, catalog, placement, swapped));
  assert.equal(usual.length, other.length);
  assert.notDeepEqual(usual, other);
  // Each length is what the wire's line measures on that board.
  const toRail = placement.jumpers.find((j) => j.path && j.to.kind === 'rail' && j.to.rail === 'top+')!;
  const step = buildSteps(circuit, catalog, placement, swapped).find((s) => s.item?.id === toRail.id)!;
  const line = flatLine(toRail.from, toRail.path!, toRail.to, swapped);
  const mm = Math.round(line.slice(1).reduce((sum, c, i) => sum + Math.abs(c.col - line[i].col) + Math.abs(c.y - line[i].y), 0) * 2.54);
  assert.ok(step.detail.endsWith(`, ${mm} mm`), step.detail);
  assert.notEqual(railY('top+', swapped), railY('top+'));
});

test('a minus supply on a red rail is said to be minus, in its wire step, the checklist and power on', () => {
  const circuit: Circuit = {
    format: CIRCUIT_FORMAT,
    title: 'Divider between +12 V and -12 V',
    supplies: [
      { net: 'VPOS', volts: 12 },
      { net: 'GND', volts: 0 },
      { net: 'VNEG', volts: -12 },
    ],
    parts: [
      { ref: 'R1', kind: 'resistor', value: '10k' },
      { ref: 'R2', kind: 'resistor', value: '10k' },
      { ref: 'D1', kind: 'diode', value: '1N4148' },
    ],
    nets: [
      { name: 'VPOS', pins: ['R1.1'] },
      { name: 'MID', pins: ['R1.2', 'R2.1'] },
      { name: 'VNEG', pins: ['R2.2', 'D1.A'] },
      { name: 'GND', pins: ['D1.K'] },
    ],
  };
  const placement = placeCircuit(circuit, catalog);
  const all = buildSteps(circuit, catalog, placement);
  const said = 'The bottom red rail carries -12 V, the minus supply, not plus. It is not the blue rail next to it, which is ground.';
  const wire = all.find((s) => s.title === 'Wire to the bottom red rail')!;
  assert.ok(wire.notes.includes(said));
  assert.ok(!all.find((s) => s.title === 'Wire to the top red rail')!.notes.some((n) => n.includes('minus')));
  const [check, power, done] = all.slice(-3);
  assert.ok(check.checklist!.includes(said));
  assert.ok(power.notes.includes('The -12 V lead goes to the bottom red rail, not to the blue rail next to it: on this board that red rail is the minus supply.'));
  // The diode's stripe is checked before power on too.
  const d1 = placement.parts.find((p) => p.ref === 'D1')!;
  assert.ok(check.checklist!.includes(`D1 stripe (cathode) is in ${holeName(d1.legs.find((l) => l.pin === 'K')!.hole)}.`));
  // And after it, with each lead of the supply on a rail of its own.
  assert.deepEqual(done.finish!.look.slice(0, 3), [
    'Switch the supply off first.',
    'Supply set to +12 V: plus to top red rail, ground to top blue rail.',
    'Supply set to -12 V: minus to bottom red rail.',
  ]);
  assert.ok(done.finish!.look.includes(`D1: stripe (cathode) in ${holeName(d1.legs.find((l) => l.pin === 'K')!.hole)}.`));
});

test('a battery that gives the minus supply is said to go on the red rail too', () => {
  const circuit: Circuit = {
    format: CIRCUIT_FORMAT,
    title: 'Split supply from two batteries',
    supplies: [{ net: 'GND', volts: 0 }],
    parts: [
      { ref: 'BT1', kind: 'battery', value: '9V' },
      { ref: 'BT2', kind: 'battery', value: '9V' },
      { ref: 'R1', kind: 'resistor', value: '10k' },
      { ref: 'R2', kind: 'resistor', value: '10k' },
    ],
    nets: [
      { name: 'VPOS', pins: ['BT1.+', 'R1.1'] },
      { name: 'GND', pins: ['BT1.-', 'BT2.+', 'R1.2', 'R2.1'] },
      { name: 'VNEG', pins: ['BT2.-', 'R2.2'] },
    ],
  };
  const power = buildSteps(circuit, catalog, placeCircuit(circuit, catalog)).find((s) => s.title === 'Power on')!;
  assert.ok(power.at.includes('BT2 minus to bottom red rail'), power.at.join('; '));
  assert.ok(power.notes.includes('The -9 V lead goes to the bottom red rail, not to the blue rail next to it: on this board that red rail is the minus supply.'));
});

// What to check when it doesn't work (faults.ts).
const root = new URL('../../fixtures/', import.meta.url);
const fixtures = ['circuits', 'stress', 'mistakes'].flatMap((dir) =>
  readdirSync(new URL(`${dir}/`, root)).map((file): { file: string; circuit: Circuit } => ({ file, circuit: JSON.parse(readFileSync(new URL(`${dir}/${file}`, root), 'utf8')) })),
);

test('the checks for a circuit that does not work name its own parts and holes, the likeliest fault first', () => {
  const circuit = loadFixture('ne555-blinker');
  const placement = placeCircuit(circuit, catalog);
  const all = buildSteps(circuit, catalog, placement);
  const at = (ref: string, pin: string) => holeName(placement.parts.find((p) => p.ref === ref)!.legs.find((l) => l.pin === pin)!.hole);
  const pin1 = holeName(placement.ics[0].pins.find((p) => p.number === 1)!.hole);
  const { checks, look } = all.at(-1)!.finish!;
  assert.deepEqual(
    checks.map((c) => [c.text, c.step === undefined ? undefined : all[c.step].title]),
    [
      ['Switch the supply off first.', undefined],
      ['Supply set to +9 V: plus to top red rail, ground to top blue rail.', 'Power on'],
      ['Wire: top red rail to bottom red rail.', 'Join the red rails'],
      ['Wire: top blue rail to bottom blue rail.', 'Join the blue rails'],
      [`D1: long leg in ${at('D1', 'A')}, short leg in ${at('D1', 'K')}.`, 'Place D1 (red)'],
      [`C1: stripe (minus) in ${at('C1', '-')}, plus in ${at('C1', '+')}.`, 'Place C1 (10u)'],
      [`U1: notch faces left, pin 1 in ${pin1}.`, 'Place U1 (NE555P)'],
      ['Every wire is pushed all the way in, and in the right hole.', undefined],
    ],
  );
  assert.deepEqual(look, checks.map((c) => c.text));
});

test('a small circuit has each of its wires in the checks, and a board its program', () => {
  const circuit = loadFixture('arduino-blink');
  const all = buildSteps(circuit, catalog, placeCircuit(circuit, catalog));
  const { look, checks } = all.at(-1)!.finish!;
  assert.deepEqual(look.slice(0, 2), ['Unplug the USB cable first.', 'U1: your program is uploaded.']);
  assert.match(look[2], /^D1: long leg in [a-j]\d+, short leg in [a-j]\d+\.$/);
  assert.match(look[3], /^Wire: U1 pin GND to [a-j]\d+\.$/);
  assert.match(look[4], /^Wire: U1 pin 13 to [a-j]\d+\.$/);
  assert.deepEqual(look.slice(5), ['Every wire is pushed all the way in.']);
  // Each points at the step that says the same holes.
  for (const c of checks.slice(2, 5)) for (const hole of c.text.match(/\b[a-j]\d+\b/g)!) assert.ok(all[c.step!].at.includes(hole), c.text);
});

test('the checks stay short: few lines, none long, each once', () => {
  for (const { file, circuit } of fixtures) {
    if (file === 'shorted-part.json') continue; // It is never placed.
    for (const wires of ['jumper', 'flat'] as const) {
      const placement = placeCircuit(circuit, catalog, undefined, { wires });
      for (const lettering of ['a-top', 'j-top'] as const) {
        const all = buildSteps(circuit, catalog, placement, undefined, lettering);
        const { checks, look } = all.at(-1)!.finish!;
        assert.ok(checks.length >= 3 && checks.length <= MOST_CHECKS, `${file}: ${checks.length} checks`);
        assert.equal(new Set(look).size, look.length, file);
        for (const c of checks) {
          assert.ok(c.text.length <= 80, `${file}: "${c.text}" is ${c.text.length} long`);
          assert.match(c.text, /^[A-Z][^!\u2012-\u2015]*[^.]\.$/, file);
          if (c.step !== undefined) assert.ok(all[c.step].item || all[c.step].power, `${file}: ${c.text}`);
        }
      }
    }
  }
});

test('parts of a kind that do not fit in the checks share one line, and name no single step', () => {
  const circuit = fixtures.find((f) => f.file === 'clock-module.json')!.circuit;
  const { checks } = buildSteps(circuit, catalog, placeCircuit(circuit, catalog)).at(-1)!.finish!;
  assert.equal(checks.length, MOST_CHECKS);
  for (const text of ['Each rail with a gap in the middle has a wire across it.', 'C1 and C3: each stripe (minus) is in the hole its step says.', 'U1 to U6: each notch faces left.']) {
    assert.deepEqual(checks.find((c) => c.text === text), { text });
  }
});

test('each kind of part with a way round is checked by its own mark, however long its name', () => {
  const supplies = [
    { net: 'V', volts: 5 },
    { net: 'GND', volts: 0 },
  ];
  const only = (part: Circuit['parts'][number], pins: [string, string]): string[] => {
    const circuit: Circuit = {
      format: CIRCUIT_FORMAT,
      title: 'One part',
      supplies,
      parts: [part, { ref: 'R1', kind: 'resistor', value: '1k' }],
      nets: [
        { name: 'V', pins: ['R1.1'] },
        { name: 'N', pins: ['R1.2', `${part.ref}.${pins[0]}`] },
        { name: 'GND', pins: [`${part.ref}.${pins[1]}`] },
      ],
    };
    return buildSteps(circuit, catalog, placeCircuit(circuit, catalog)).at(-1)!.finish!.look;
  };
  const has = (look: string[], line: RegExp) => assert.ok(look.some((l) => line.test(l)), look.join(' '));
  has(only({ ref: 'D1', kind: 'photodiode' }, ['K', 'A']), /^D1: short leg \(flat side\) in \w+, long leg in \w+\.$/);
  has(only({ ref: 'Q1', kind: 'phototransistor' }, ['C', 'E']), /^Q1: short leg \(flat side\) in \w+, long leg in \w+\.$/);
  has(only({ ref: 'MK1', kind: 'microphone' }, ['+', '-']), /^MK1: pin joined to the metal case in \w+, the other in \w+\.$/);
  has(only({ ref: 'Q1', kind: 'ic', part: '2N3904' }, ['C', 'E']), /^Q1: flat side faces you, legs in \w+, \w+, \w+\.$/);
  has(only({ ref: 'Q1', kind: 'ic', part: 'IRFZ44N' }, ['D', 'S']), /^Q1: printed side faces you, metal tab at the back, legs in \w+, \w+, \w+\.$/);
  has(only({ ref: 'K1', kind: 'ic', part: 'G5V-2' }, ['COIL1', 'COIL2']), /^K1: coil end \(pins further apart\) on the left, in \w+ and \w+\.$/);
  const long = only({ ref: 'LAMP'.repeat(20), kind: 'led' }, ['A', 'K']);
  has(long, /^LEDs: each long leg is in the hole its step says\.$/);
  assert.ok(long.every((l) => l.length <= 80));
});

test('a battery is checked by its own leads', () => {
  const circuit: Circuit = {
    format: CIRCUIT_FORMAT,
    title: 'LED on a battery',
    supplies: [],
    parts: [
      { ref: 'BT1', kind: 'battery', value: '9V' },
      { ref: 'R1', kind: 'resistor', value: '1k' },
      { ref: 'D1', kind: 'led', value: 'red' },
    ],
    nets: [
      { name: 'P', pins: ['BT1.+', 'R1.1'] },
      { name: 'N', pins: ['R1.2', 'D1.A'] },
      { name: 'M', pins: ['D1.K', 'BT1.-'] },
    ],
  };
  const { look } = buildSteps(circuit, catalog, placeCircuit(circuit, catalog)).at(-1)!.finish!;
  assert.deepEqual(look.slice(0, 2), ['Take the battery off first.', 'BT1: plus to top red rail, minus to top blue rail.']);
});
