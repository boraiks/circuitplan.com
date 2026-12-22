import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createCatalog } from '../src/catalog.ts';
import type { Circuit } from '../src/circuit.ts';
import { electricalChecks } from '../src/checks.ts';
import { expected } from '../src/expect.ts';
import { CHECK_RULES, isPowered, ISSUE_RULES, notChecked, rulesChecked } from '../src/findings.ts';
import { supplyIssues, validateCircuit } from '../src/validate.ts';
import { loadCatalogEntries, loadFixture } from './helpers.ts';

const catalog = createCatalog(loadCatalogEntries(), { minReviews: 2 });
const source = (file: string) => readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8');
const mistake = (name: string): Circuit => JSON.parse(readFileSync(new URL(`../../fixtures/mistakes/${name}.json`, import.meta.url), 'utf8'));
const issuesOf = (c: Circuit) => [...validateCircuit(c, catalog), ...supplyIssues(c, catalog)];
// What the checks find, "danger:CAP_REVERSED", and what is said not to be checked.
const found = (c: Circuit) => electricalChecks(c, catalog).map((x) => `${x.severity}:${x.code}`);
const unchecked = (c: Circuit) => notChecked(c, catalog, issuesOf(c)).map((u) => u.message);

// The codes of a union type as written in the source: `| 'NAME'` lines between two markers.
function unionIn(text: string, from: RegExp, to: RegExp): string[] {
  const start = text.search(from);
  assert.ok(start >= 0, String(from));
  const rest = text.slice(start);
  const body = rest.slice(0, rest.search(to));
  return [...body.matchAll(/\|\s*'([A-Z_]+)'/g)].map((m) => m[1]);
}

test('every check code and every validate issue code has a group and a title', () => {
  const checkCodes = unionIn(source('checks.ts'), /export interface CheckResult \{/, /\n\s+message: string;/);
  assert.ok(checkCodes.length >= 30, String(checkCodes.length));
  const missing = checkCodes.filter((c) => !(c in CHECK_RULES));
  assert.deepEqual(missing, [], `checks.ts has codes the findings table doesn't: ${missing.join(', ')}`);
  assert.deepEqual(Object.keys(CHECK_RULES).filter((c) => !checkCodes.includes(c)), []);

  const issueCodes = unionIn(source('validate.ts'), /export type IssueCode =/, /;\n/);
  assert.ok(issueCodes.length >= 15, String(issueCodes.length));
  assert.deepEqual(issueCodes.filter((c) => !(c in ISSUE_RULES)), []);
  assert.deepEqual(Object.keys(ISSUE_RULES).filter((c) => !issueCodes.includes(c)), []);

  for (const rule of [...Object.values(CHECK_RULES), ...Object.values(ISSUE_RULES)]) {
    assert.ok(rule.title.length > 5 && !/[.!—–]$/.test(rule.title) && !/[—–]/.test(rule.title), rule.title);
  }
});

test('what could not be checked is said, so that nothing found is honest', () => {
  const c: Circuit = {
    ...loadFixture('first-light'),
    parts: [
      { ref: 'U3', kind: 'ic', part: 'XYZ' },
      { ref: 'Q1', kind: 'ic', part: 'transistor' },
      { ref: 'R1', kind: 'resistor' },
      { ref: 'D1', kind: 'led', value: 'green' },
      { ref: 'U1', kind: 'ic', part: 'NE555P' },
    ],
  };
  assert.deepEqual(
    notChecked(c, catalog, issuesOf(c)).map((u) => u.message),
    ['Q1 has no part number.', "U3 (XYZ) isn't in our parts list.", 'R1 has no value.'],
  );
  const unpowered = { ...loadFixture('first-light'), supplies: [{ net: 'GND', volts: 0 }] };
  assert.deepEqual(notChecked(unpowered, catalog, []).map((u) => u.message), ['The circuit has no supply voltage.']);
  assert.deepEqual(notChecked(loadFixture('ne555-blinker'), catalog, []), []);
});

test('the two mistake examples each give the one finding they are about, and nothing else', () => {
  const all = (name: string) => electricalChecks(mistake(name), catalog).map((x) => `${x.severity}:${x.code}:${x.refs}: ${x.message}`);
  assert.deepEqual(all('led-no-resistor'), ['danger:LED_ACROSS_SUPPLY:D1: D1 has no resistor. Add one in series.']);
  assert.deepEqual(all('ne555-no-ground'), ['warning:CHIP_UNPOWERED:U1: U1 pin 1 (GND) has no wire. Join it to ground.']);
  for (const name of ['led-no-resistor', 'ne555-no-ground']) assert.deepEqual([issuesOf(mistake(name)), unchecked(mistake(name))], [[], []], name);
});

test('a circuit the checks find nothing in says so, and what it should do where that is known', () => {
  assert.deepEqual([found(loadFixture('ne555-blinker')), unchecked(loadFixture('ne555-blinker'))], [[], []]);
  assert.deepEqual(expected(loadFixture('ne555-blinker')).sentences, ['D1 blinks about 1.5 times a second.']);
});

// The third review: how bad each finding is, and what could not be checked said as it is.
const parts = (lines: string[]): Circuit['parts'] =>
  lines.map((line) => {
    const [ref, kind, ...rest] = line.split(' ');
    const value = rest.join(' ');
    return kind === 'ic' ? { ref, kind, part: value } : { ref, kind: kind as Circuit['parts'][number]['kind'], ...(value ? { value } : {}) };
  });
const small = (supplies: Record<string, number>, lines: string[], nets: Record<string, string>, more: Partial<Circuit> = {}): Circuit => ({
  format: 'circuitplan/circuit@0',
  title: 'Test',
  supplies: Object.entries(supplies).map(([net, volts]) => ({ net, volts })),
  parts: parts(lines),
  nets: Object.entries(nets).map(([name, pins]) => ({ name, pins: pins.split(' ') })),
  ...more,
});

test('A2: a circuit powered by a controller board is not said to have no supply voltage', () => {
  const blink = loadFixture('arduino-blink');
  assert.deepEqual(unchecked(blink), []);
  // With too small a resistor its current is checked, and nothing says it couldn't be.
  const hot = { ...blink, parts: blink.parts.map((p) => (p.kind === 'resistor' ? { ...p, value: '47' } : p)) };
  assert.deepEqual(found(hot), ['warning:LED_TOO_MUCH_CURRENT']);
  assert.deepEqual(unchecked(hot), []);
  // A board with its ground and a pin wired, and no supply drawn.
  const esp = small({}, ['U1 ic ESP32-DEVKITC', 'R1 resistor 330', 'D1 led red'], { P: 'U1.GPIO4 R1.1', L: 'R1.2 D1.A', GND: 'U1.GND D1.K' });
  assert.deepEqual(unchecked(esp), []);
  // A circuit with nothing that gives it a voltage still says so.
  const none = small({ GND: 0 }, ['R1 resistor 330', 'D1 led red'], { L: 'R1.2 D1.A', GND: 'D1.K R1.1' });
  assert.deepEqual(notChecked(none, catalog, []).map((u) => u.message), ['The circuit has no supply voltage.']);
});

test('a circuit has power from a supply, a battery with a voltage or a wired board, and not from ground alone', () => {
  const lines = ['R1 resistor 330', 'D1 led red'];
  const nets = { L: 'R1.2 D1.A' };
  assert.equal(isPowered(small({ VCC: 5, GND: 0 }, lines, { ...nets, VCC: 'R1.1', GND: 'D1.K' }), catalog), true);
  assert.equal(isPowered(small({ VEE: -9, GND: 0 }, lines, { ...nets, VEE: 'D1.K', GND: 'R1.1' }), catalog), true);
  assert.equal(isPowered(small({}, [...lines, 'B1 battery 9V'], { ...nets, P: 'B1.+ R1.1', N: 'B1.- D1.K' }), catalog), true);
  assert.equal(isPowered(small({}, [...lines, 'B1 battery'], { ...nets, P: 'B1.+ R1.1', N: 'B1.- D1.K' }), catalog), false);
  assert.equal(isPowered(loadFixture('arduino-blink'), catalog), true);
  assert.equal(isPowered(small({ GND: 0 }, lines, { ...nets, GND: 'D1.K' }, { terminals: [{ name: 'IN', pin: 'R1.1' }] }), catalog), false);
});

test('A3: a board powered from a supply a little below its own voltage is something to check, a short a danger', () => {
  const battery = small({}, ['U1 ic ARDUINO-UNO', 'B1 battery 4.5V', 'R1 resistor 330', 'D1 led red'], { BP: 'B1.+ U1.5V', GND: 'B1.- U1.GND D1.K', P: 'U1.D13 R1.1', L: 'R1.2 D1.A' });
  assert.deepEqual(found(battery), ['warning:BOARD_POWER_SHORT']);
  const bench = small({ V33: 3.3, GND: 0 }, ['U1 ic ARDUINO-UNO'], { V33: 'U1.5V', GND: 'U1.GND' });
  assert.deepEqual(found(bench), ['warning:BOARD_POWER_SHORT']);
  const five = small({ V5: 5, GND: 0 }, ['U1 ic ESP32-DEVKITC'], { V5: 'U1.3V3', GND: 'U1.GND' });
  assert.deepEqual(found(five).filter((x) => x.startsWith('danger')), ['danger:BOARD_POWER_SHORT']);
});

test('B2: a buzzer the wrong way round is a danger, and so is one given too much voltage', () => {
  const reversed = small({}, ['U1 ic ARDUINO-UNO', 'BZ1 ic AI-1223-TWT-5V-2-R'], { V5: 'U1.5V BZ1.-', GND: 'U1.GND BZ1.+' });
  assert.deepEqual(found(reversed), ['danger:BUZZER_REVERSED']);
  const high = small({ V12: 12, GND: 0 }, ['BZ1 ic AI-1223-TWT-5V-2-R'], { V12: 'BZ1.+', GND: 'BZ1.-' });
  assert.deepEqual(found(high), ['danger:BUZZER_VOLTAGE']);
});

test('a result the check is not sure of is something to check; the plain certain case is a danger', () => {
  const sure = (c: Circuit) => electricalChecks(c, catalog).map((x) => x.sure !== false);
  // An LED on the collector of a transistor: the transistor may set its current.
  const switched = small({ V5: 5, GND: 0 }, ['Q1 ic BC547', 'R1 resistor 1k', 'D1 led red'], { V5: 'D1.A', K: 'D1.K Q1.C', GND: 'Q1.E', IN: 'R1.1', B: 'R1.2 Q1.B' }, { terminals: [{ name: 'IN', pin: 'R1.1' }] });
  assert.deepEqual([found(switched), sure(switched)], [['warning:LED_NO_RESISTOR'], [false]]);
  // An LED straight from the supply into a chip's output, with nothing else in its path.
  const output = small({ VCC: 5, GND: 0 }, ['U1 ic SN74HC04N', 'D1 led red'], { VCC: 'U1.VCC D1.A', GND: 'U1.GND', K: 'D1.K U1.1Y', IN: 'U1.1A' }, { terminals: [{ name: 'IN', pin: 'U1.1A' }] });
  assert.deepEqual([found(output), sure(output)], [['warning:LED_NO_RESISTOR'], [true]]);
  // An LED straight across the supply.
  assert.deepEqual(found(mistake('led-no-resistor')), ['danger:LED_ACROSS_SUPPLY']);
  // A zener that only may conduct is something to check; one that surely takes too much a danger.
  const zener = (volts: number) => small({ VCC: volts, GND: 0 }, ['Z1 zener 5V1'], { VCC: 'Z1.K', GND: 'Z1.A' });
  assert.deepEqual(found(zener(5)), ['warning:ZENER_NO_RESISTOR']);
  assert.deepEqual(found(zener(9)), ['danger:ZENER_NO_RESISTOR']);
  // Two regulators fighting over one wire are a mistake for certain.
  const two = small({ V15: 15, GND: 0 }, ['U1 ic LM7805CT', 'U2 ic LM7812CT'], { V15: 'U1.IN U2.IN', GND: 'U1.GND U2.GND', OUT: 'U1.OUT U2.OUT' });
  assert.deepEqual(found(two), ['warning:REGULATORS_JOINED']);
});

test('E4: a zener across the supply whose voltage we cannot read is said as not checked', () => {
  const across = (value?: string) => small({ V9: 9, GND: 0 }, [`Z1 zener${value ? ` ${value}` : ''}`], { V9: 'Z1.K', GND: 'Z1.A' });
  const message = 'Z1 has no zener voltage we can read.';
  assert.deepEqual(unchecked(across()), [message]);
  assert.deepEqual(unchecked(across('ZD')), [message]);
  assert.deepEqual(unchecked(across('12V')), []);
  // With a resistor in series there is nothing its voltage was needed for.
  const fed = small({ V9: 9, GND: 0 }, ['R1 resistor 1k', 'Z1 zener'], { V9: 'R1.1', Z: 'R1.2 Z1.K', GND: 'Z1.A' });
  assert.deepEqual(unchecked(fed), []);
});

test('a relay or buzzer with no part number is said to have none, not to be missing from our list', () => {
  const relay = small({ V12: 12, GND: 0 }, ['K1 ic relay', 'BZ1 ic Buzzer', 'U3 ic XYZ123'], { V12: 'K1.COIL1 BZ1.+', GND: 'K1.COIL2 BZ1.-', X: 'U3.1 U3.2' });
  assert.deepEqual(notChecked(relay, catalog, issuesOf(relay)).map((u) => u.message), [
    'BZ1 has no part number.',
    'K1 has no part number.',
    "U3 (XYZ123) isn't in our parts list.",
  ]);
  assert.deepEqual(
    issuesOf(relay).filter((i) => i.code === 'UNVERIFIED_PART').map((i) => i.message),
    ['K1 has no part number.', 'BZ1 has no part number.', 'U3 (XYZ123) is not in our parts list.'],
  );
});

test('the list of what we check has every rule that can find something, once', () => {
  const rules = rulesChecked();
  const codes = rules.map((r) => r.code);
  assert.equal(new Set(codes).size, codes.length);
  for (const [code, rule] of [...Object.entries(CHECK_RULES), ...Object.entries(ISSUE_RULES)]) {
    assert.equal(codes.includes(code), rule.group === 'fix' || rule.group === 'look' || rule.group === 'severity', code);
  }
  assert.ok(rules.findIndex((r) => r.group === 'look') > rules.findLastIndex((r) => r.group === 'fix'));
  assert.ok(rules.some((r) => r.title === 'An LED with no resistor'));
});
