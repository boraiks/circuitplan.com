import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createCatalog } from '../src/catalog.ts';
import type { Circuit } from '../src/circuit.ts';
import { electricalChecks } from '../src/checks.ts';
import type { CheckResult } from '../src/checks.ts';
import { expected } from '../src/expect.ts';
import { CHECK_RULES, findingsOf, groupOf, ISSUE_RULES, issueGroupOf, notChecked, rulesChecked, verdictOf } from '../src/findings.ts';
import { supplyIssues, validateCircuit } from '../src/validate.ts';
import type { Issue } from '../src/validate.ts';
import { loadCatalogEntries, loadFixture } from './helpers.ts';

const catalog = createCatalog(loadCatalogEntries(), { minReviews: 2 });
const source = (file: string) => readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8');
const mistake = (name: string): Circuit => JSON.parse(readFileSync(new URL(`../../fixtures/mistakes/${name}.json`, import.meta.url), 'utf8'));
const issuesOf = (c: Circuit) => [...validateCircuit(c, catalog), ...supplyIssues(c, catalog)];
const findings = (c: Circuit) => findingsOf(c, catalog, electricalChecks(c, catalog), issuesOf(c));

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

test('a danger is to fix and a warning worth a look, unless the table knows better', () => {
  const x = (code: string, severity: 'danger' | 'warning', refs = ['U1']) => ({ code, severity, message: '', refs }) as CheckResult;
  assert.equal(groupOf(x('LED_ACROSS_SUPPLY', 'danger')), 'fix');
  assert.equal(groupOf(x('LED_ACROSS_SUPPLY', 'warning')), 'look');
  // A code not in the table yet goes by its severity.
  assert.equal(groupOf(x('SOMETHING_NEW', 'danger')), 'fix');
  assert.equal(groupOf(x('SOMETHING_NEW', 'warning')), 'look');
  // The relay or buzzer may be one the app picked: never more than a look.
  assert.equal(groupOf(x('RELAY_COIL_VOLTAGE', 'danger')), 'look');
  assert.equal(groupOf(x('BUZZER_VOLTAGE', 'danger')), 'look');
  // Certain warnings are to fix.
  assert.equal(groupOf(x('LED_NO_RESISTOR', 'warning')), 'fix');
  assert.equal(groupOf(x('CHIP_UNPOWERED', 'warning')), 'fix');
  assert.equal(groupOf(x('TRANSISTOR_LEG_OPEN', 'warning')), 'reading');
  // An input left open on a chip drawn gate by gate may be wired in a gate not drawn.
  assert.equal(groupOf(x('INPUT_FLOATING', 'warning')), 'fix');
  const gates = { ...loadFixture('first-light'), layout: { parts: {}, units: { U1: [{ unit: 1, gate: 'nand' as const, x: 0, y: 0 }] } } } as Circuit;
  assert.equal(groupOf(x('INPUT_FLOATING', 'warning'), gates), 'look');
  // Every code checks.ts can say as a danger is to fix, but for those two.
  const dangers = [...source('checks.ts').matchAll(/severity:\s*([^,]+?),\s*code:\s*'([A-Z_]+)'/gs)].filter((m) => m[1].includes("'danger'")).map((m) => m[2]);
  assert.ok(dangers.length >= 15, String(dangers.length));
  for (const code of dangers) {
    const group = CHECK_RULES[code as CheckResult['code']]?.group;
    assert.ok(group === 'fix' || group === 'severity' || code === 'RELAY_COIL_VOLTAGE' || code === 'BUZZER_VOLTAGE', `${code}: ${group}`);
  }
  const issue = (code: Issue['code']) => issueGroupOf({ code, message: '' });
  assert.equal(issue('TOO_MANY_SUPPLIES'), 'board');
  assert.equal(issue('TOO_MANY_BOARDS'), 'board');
  assert.equal(issue('NET_TOO_SMALL'), 'reading');
  assert.equal(issue('MISSING_VALUE'), 'reading');
  assert.equal(issue('UNVERIFIED_PART'), 'unchecked');
  assert.equal(issue('BOARD_PINS_JOINED'), 'fix');
});

test('findings are grouped, dangers first, then by part', () => {
  const c = loadFixture('first-light');
  const checks: CheckResult[] = [
    { severity: 'warning', code: 'LED_TOO_LITTLE_CURRENT', message: 'look R10', refs: ['R10'] },
    { severity: 'warning', code: 'LED_NO_RESISTOR', message: 'fix D2', refs: ['D2'] },
    { severity: 'danger', code: 'CAP_REVERSED', message: 'fix C9', refs: ['C9'] },
    { severity: 'warning', code: 'PIN_OPEN', message: 'look R2', refs: ['R2'] },
    { severity: 'danger', code: 'LED_ACROSS_SUPPLY', message: 'fix D1', refs: ['D1'] },
    { severity: 'warning', code: 'TRANSISTOR_LEG_OPEN', message: 'reading Q1', refs: ['Q1'] },
  ];
  const issues: Issue[] = [{ code: 'TOO_MANY_SUPPLIES', message: 'board' }, { code: 'NET_TOO_SMALL', message: 'reading', net: 'X' }];
  const f = findingsOf(c, catalog, checks, issues);
  assert.deepEqual(f.fix.map((x) => x.message), ['fix C9', 'fix D1', 'fix D2']);
  assert.deepEqual(f.look.map((x) => x.message), ['look R2', 'look R10']);
  assert.deepEqual(f.board.map((x) => x.message), ['board']);
  assert.deepEqual(f.reading.map((x) => x.message), ['reading Q1', 'reading']);
  assert.equal(verdictOf(f), '3 things to fix, 2 to look at');
});

test('the verdict counts right, in the singular too, and never says ready', () => {
  const n = (k: number) => Array.from({ length: k }, () => ({}) as never);
  assert.equal(verdictOf({ fix: n(0), look: n(0) }), 'Our checks found nothing');
  assert.equal(verdictOf({ fix: n(1), look: n(0) }), '1 thing to fix');
  assert.equal(verdictOf({ fix: n(2), look: n(0) }), '2 things to fix');
  assert.equal(verdictOf({ fix: n(2), look: n(1) }), '2 things to fix, 1 to look at');
  assert.equal(verdictOf({ fix: n(1), look: n(3) }), '1 thing to fix, 3 to look at');
  assert.equal(verdictOf({ fix: n(0), look: n(2) }), 'Nothing to fix, 2 to look at');
  assert.equal(verdictOf({ fix: n(0), look: n(1) }), 'Nothing to fix, 1 to look at');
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
    ["Q1 has no part number, so we couldn't check it.", "U3 (XYZ) isn't in our parts list, so we couldn't check it.", "R1 has no value, so we couldn't check it fully."],
  );
  const unpowered = { ...loadFixture('first-light'), supplies: [{ net: 'GND', volts: 0 }] };
  assert.deepEqual(notChecked(unpowered, catalog, []).map((u) => u.message), ["The circuit has no supply voltage, so we couldn't check voltages or currents."]);
  assert.deepEqual(notChecked(unpowered, catalog, [], { unknownSupplies: ['VCC'] }).map((u) => u.message), ["VCC has no voltage on the schematic, so we couldn't check what it powers."]);
  assert.deepEqual(notChecked(loadFixture('ne555-blinker'), catalog, []), []);
});

test('the two mistake examples each give the one finding they are about, and nothing else', () => {
  const led = findings(mistake('led-no-resistor'));
  assert.deepEqual(led.fix.map((x) => `${x.severity}:${x.code}:${x.refs}`), ['danger:LED_ACROSS_SUPPLY:D1']);
  assert.match(led.fix[0].message, /no resistor/);
  assert.deepEqual([led.look, led.unchecked, led.board, led.reading], [[], [], [], []]);
  assert.equal(verdictOf(led), '1 thing to fix');

  const timer = findings(mistake('ne555-no-ground'));
  assert.deepEqual(timer.fix.map((x) => `${x.code}:${x.refs}`), ['CHIP_UNPOWERED:U1']);
  assert.match(timer.fix[0].message, /GND\) has no wire/);
  assert.deepEqual([timer.look, timer.unchecked, timer.board, timer.reading], [[], [], [], []]);
});

test('a circuit the checks find nothing in says so, and what it should do where that is known', () => {
  const f = findings(loadFixture('ne555-blinker'));
  assert.equal(verdictOf(f), 'Our checks found nothing');
  assert.deepEqual(f.unchecked, []);
  assert.deepEqual(expected(loadFixture('ne555-blinker')).sentences, ['D1 blinks about 1.5 times a second.']);
});

// The third review: findings grouped by how sure they are, and what could not be checked said
// as it is.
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
const grouped = (f: ReturnType<typeof findings>) => ({ fix: f.fix.map((x) => `${x.severity}:${x.code}`), look: f.look.map((x) => `${x.severity}:${x.code}`) });

test('A2: a circuit powered by a controller board is not said to have no supply voltage', () => {
  const blink = loadFixture('arduino-blink');
  assert.deepEqual(findings(blink).unchecked, []);
  // With too small a resistor its current is checked, and nothing says it couldn't be.
  const hot = { ...blink, parts: blink.parts.map((p) => (p.kind === 'resistor' ? { ...p, value: '47' } : p)) };
  const f = findings(hot);
  assert.deepEqual(grouped(f), { fix: [], look: ['warning:LED_TOO_MUCH_CURRENT'] });
  assert.deepEqual(f.unchecked, []);
  // A board with its ground and a pin wired, and no supply drawn.
  const esp = small({}, ['U1 ic ESP32-DEVKITC', 'R1 resistor 330', 'D1 led red'], { P: 'U1.GPIO4 R1.1', L: 'R1.2 D1.A', GND: 'U1.GND D1.K' });
  assert.deepEqual(findings(esp).unchecked, []);
  // A circuit with nothing that gives it a voltage still says so.
  const none = small({ GND: 0 }, ['R1 resistor 330', 'D1 led red'], { L: 'R1.2 D1.A', GND: 'D1.K R1.1' });
  assert.deepEqual(notChecked(none, catalog, []).map((u) => u.message), ["The circuit has no supply voltage, so we couldn't check voltages or currents."]);
});

test('A3: a board powered from a supply a little below its own voltage is worth a look, a short is to fix', () => {
  const battery = small({}, ['U1 ic ARDUINO-UNO', 'B1 battery 4.5V', 'R1 resistor 330', 'D1 led red'], { BP: 'B1.+ U1.5V', GND: 'B1.- U1.GND D1.K', P: 'U1.D13 R1.1', L: 'R1.2 D1.A' });
  assert.deepEqual(grouped(findings(battery)), { fix: [], look: ['warning:BOARD_POWER_SHORT'] });
  const bench = small({ V33: 3.3, GND: 0 }, ['U1 ic ARDUINO-UNO'], { V33: 'U1.5V', GND: 'U1.GND' });
  assert.deepEqual(grouped(findings(bench)), { fix: [], look: ['warning:BOARD_POWER_SHORT'] });
  const five = small({ V5: 5, GND: 0 }, ['U1 ic ESP32-DEVKITC'], { V5: 'U1.3V3', GND: 'U1.GND' });
  assert.deepEqual(grouped(findings(five)).fix, ['danger:BOARD_POWER_SHORT']);
});

test('B2: a buzzer the wrong way round is to fix, with the danger mark', () => {
  const reversed = small({}, ['U1 ic ARDUINO-UNO', 'BZ1 ic AI-1223-TWT-5V-2-R'], { V5: 'U1.5V BZ1.-', GND: 'U1.GND BZ1.+' });
  assert.deepEqual(grouped(findings(reversed)), { fix: ['danger:BUZZER_REVERSED'], look: [] });
  // Its voltage may be that of a buzzer the app picked: still only a look.
  const high = small({ V12: 12, GND: 0 }, ['BZ1 ic AI-1223-TWT-5V-2-R'], { V12: 'BZ1.+', GND: 'BZ1.-' });
  assert.deepEqual(grouped(findings(high)), { fix: [], look: ['danger:BUZZER_VOLTAGE'] });
});

test('a result the check is not sure of is never to fix; the plain certain case still is', () => {
  const x = (code: string, sure?: false) => ({ code, severity: 'warning', message: '', refs: ['D1'], ...(sure === false ? { sure } : {}) }) as CheckResult;
  assert.equal(groupOf(x('LED_NO_RESISTOR')), 'fix');
  assert.equal(groupOf(x('LED_NO_RESISTOR', false)), 'look');
  assert.equal(groupOf(x('DISPLAY_NO_RESISTOR')), 'fix');
  assert.equal(groupOf(x('DISPLAY_NO_RESISTOR', false)), 'look');
  // An LED on the collector of a transistor: the transistor may set its current.
  const switched = small({ V5: 5, GND: 0 }, ['Q1 ic BC547', 'R1 resistor 1k', 'D1 led red'], { V5: 'D1.A', K: 'D1.K Q1.C', GND: 'Q1.E', IN: 'R1.1', B: 'R1.2 Q1.B' }, { terminals: [{ name: 'IN', pin: 'R1.1' }] });
  assert.deepEqual(grouped(findings(switched)), { fix: [], look: ['warning:LED_NO_RESISTOR'] });
  // An LED straight from the supply into a chip's output, with nothing else in its path.
  const output = small({ VCC: 5, GND: 0 }, ['U1 ic SN74HC04N', 'D1 led red'], { VCC: 'U1.VCC D1.A', GND: 'U1.GND', K: 'D1.K U1.1Y', IN: 'U1.1A' }, { terminals: [{ name: 'IN', pin: 'U1.1A' }] });
  assert.deepEqual(grouped(findings(output)), { fix: ['warning:LED_NO_RESISTOR'], look: [] });
  // An LED straight across the supply.
  assert.deepEqual(grouped(findings(mistake('led-no-resistor'))).fix, ['danger:LED_ACROSS_SUPPLY']);
  // A zener that only may conduct is worth a look; one that surely takes too much is to fix.
  const zener = (volts: number) => small({ VCC: volts, GND: 0 }, ['Z1 zener 5V1'], { VCC: 'Z1.K', GND: 'Z1.A' });
  assert.deepEqual(grouped(findings(zener(5))), { fix: [], look: ['warning:ZENER_NO_RESISTOR'] });
  assert.deepEqual(grouped(findings(zener(9))), { fix: ['danger:ZENER_NO_RESISTOR'], look: [] });
  // Two regulators fighting over one wire are a mistake for certain.
  const two = small({ V15: 15, GND: 0 }, ['U1 ic LM7805CT', 'U2 ic LM7812CT'], { V15: 'U1.IN U2.IN', GND: 'U1.GND U2.GND', OUT: 'U1.OUT U2.OUT' });
  assert.deepEqual(grouped(findings(two)), { fix: ['warning:REGULATORS_JOINED'], look: [] });
});

test('E4: a zener across the supply whose voltage we cannot read is said as not checked', () => {
  const across = (value?: string) => small({ V9: 9, GND: 0 }, [`Z1 zener${value ? ` ${value}` : ''}`], { V9: 'Z1.K', GND: 'Z1.A' });
  const message = "Z1 has no zener voltage we can read, so we couldn't check whether it takes too much current.";
  assert.deepEqual(findings(across()).unchecked.map((u) => u.message), [message]);
  assert.deepEqual(findings(across('ZD')).unchecked.map((u) => u.message), [message]);
  assert.deepEqual(findings(across('12V')).unchecked, []);
  // With a resistor in series there is nothing its voltage was needed for.
  const fed = small({ V9: 9, GND: 0 }, ['R1 resistor 1k', 'Z1 zener'], { V9: 'R1.1', Z: 'R1.2 Z1.K', GND: 'Z1.A' });
  assert.deepEqual(findings(fed).unchecked, []);
});

test('a relay or buzzer with no part number is said to have none, not to be missing from our list', () => {
  const relay = small({ V12: 12, GND: 0 }, ['K1 ic relay', 'BZ1 ic Buzzer', 'U3 ic XYZ123'], { V12: 'K1.COIL1 BZ1.+', GND: 'K1.COIL2 BZ1.-', X: 'U3.1 U3.2' });
  assert.deepEqual(notChecked(relay, catalog, issuesOf(relay)).map((u) => u.message), [
    "BZ1 has no part number, so we couldn't check it.",
    "K1 has no part number, so we couldn't check it.",
    "U3 (XYZ123) isn't in our parts list, so we couldn't check it.",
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
