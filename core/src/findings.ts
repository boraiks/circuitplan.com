// What the checks found, said for a student who only wants a schematic checked: each finding
// sorted into what to fix, what is worth a look, and what only matters on a breadboard or is a
// question about the reading; and what could not be checked at all, so that "nothing found" is
// never said of a part we know nothing about.

import { isController, withBoardPower } from './boards.ts';
import type { Catalog } from './catalog.ts';
import { unreadZeners } from './checks.ts';
import type { CheckResult } from './checks.ts';
import type { Circuit } from './circuit.ts';
import { isGenericName, isUnnamed } from './devices.ts';
import { compareRefs } from './mounting.ts';
import { isGateName } from './symbols.ts';
import type { Issue, IssueCode } from './validate.ts';

// fix: a certain problem. look: a hint, or a likely problem. unchecked: we could not check this.
// board: only matters for putting it on a breadboard. reading: a question about the reading, not
// the design. 'severity': a danger is to fix, a warning worth a look.
export type Group = 'fix' | 'look' | 'unchecked' | 'board' | 'reading';
export interface Rule {
  group: Group | 'severity';
  // What the check looks for, in a few plain words, for the list of what we check.
  title: string;
}

export const CHECK_RULES: Record<CheckResult['code'], Rule> = {
  // One the check can't be sure of (`sure: false`) is never more than worth a look: groupOf.
  LED_NO_RESISTOR: { group: 'fix', title: 'An LED with no resistor' },
  LED_ACROSS_SUPPLY: { group: 'severity', title: 'An LED straight across the supply' },
  LED_REVERSED: { group: 'fix', title: 'An LED the wrong way round' },
  CAP_REVERSED: { group: 'severity', title: 'An electrolytic capacitor the wrong way round' },
  RESISTOR_HOT: { group: 'severity', title: 'A resistor that gets too hot' },
  CHIP_UNPOWERED: { group: 'fix', title: 'A chip without power or ground' },
  CHIP_OVERVOLTAGE: { group: 'severity', title: 'A chip given more voltage than it is rated for' },
  CHIP_UNDERVOLTAGE: { group: 'look', title: 'A chip given less voltage than it needs' },
  CHIP_SUPPLY_REVERSED: { group: 'fix', title: 'A chip with its supply the wrong way round' },
  // A chip drawn gate by gate is said to be a look, below: its other gates may be wired elsewhere.
  INPUT_FLOATING: { group: 'fix', title: 'A chip input or a transistor gate with no wire' },
  BASE_NO_RESISTOR: { group: 'fix', title: 'A transistor base with no resistor' },
  TRANSISTOR_UPSIDE_DOWN: { group: 'severity', title: 'A transistor upside down' },
  TRANSISTOR_LEG_OPEN: { group: 'reading', title: 'A transistor leg with no wire' },
  DISPLAY_NO_RESISTOR: { group: 'fix', title: 'A display segment with no resistor' },
  // Its range may be that of a buzzer the app picked, not the one on the schematic: that can't be
  // told apart here, so it is never more than worth a look.
  BUZZER_VOLTAGE: { group: 'look', title: 'A buzzer given the wrong voltage' },
  // Which way round it goes holds for any buzzer with a plus leg.
  BUZZER_REVERSED: { group: 'fix', title: 'A buzzer the wrong way round' },
  // A danger where it surely takes too much current, a warning where its tolerance may let it.
  ZENER_NO_RESISTOR: { group: 'severity', title: 'A Zener diode with no resistor' },
  DIODE_ACROSS_SUPPLY: { group: 'severity', title: 'A diode straight across the supply' },
  REGULATOR_REVERSED: { group: 'fix', title: 'A regulator on the wrong polarity' },
  SUPPLY_ON_OUTPUT: { group: 'fix', title: 'A supply wired straight to a chip output' },
  REGULATORS_JOINED: { group: 'fix', title: 'Two regulators with their outputs on one wire' },
  PULLUP_MISSING: { group: 'look', title: 'An output that needs a pull-up resistor' },
  PIN_OPEN: { group: 'look', title: 'A chip pin it needs left without a wire' },
  // A danger where it shorts the board's supply; a warning where a supply a little lower runs the
  // board in place of USB.
  BOARD_POWER_SHORT: { group: 'severity', title: "A board's power pin shorted to another supply" },
  BOARD_NO_GROUND: { group: 'look', title: "A board's ground not joined to the circuit's ground" },
  BOARD_VIN: { group: 'look', title: "A board's VIN given the wrong voltage" },
  BOARD_RESERVED_PIN: { group: 'fix', title: 'A wire on a pin the board uses itself' },
  BOARD_PIN_VOLTAGE: { group: 'fix', title: 'Too much voltage on a pin of a 3.3 V board' },
  // As with the buzzer: the relay may be one the app picked.
  RELAY_COIL_VOLTAGE: { group: 'look', title: 'A relay coil given the wrong voltage' },
  RELAY_NO_DIODE: { group: 'look', title: 'A relay coil with no diode across it' },
  TRANSISTOR_ACROSS_SUPPLY: { group: 'fix', title: 'A transistor that shorts the supply when it turns on' },
  INDUCTOR_ACROSS_SUPPLY: { group: 'fix', title: 'A coil straight across the supply' },
  LED_TOO_LITTLE_VOLTAGE: { group: 'look', title: 'An LED with too little voltage to light' },
  LED_TOO_MUCH_CURRENT: { group: 'severity', title: 'An LED with too small a resistor' },
  LED_TOO_LITTLE_CURRENT: { group: 'look', title: 'An LED with too big a resistor to light well' },
  OUTPUT_ON_SUPPLY: { group: 'severity', title: 'A chip output wired to a supply' },
  OUTPUTS_JOINED: { group: 'severity', title: 'Two outputs wired together' },
  RELAY_DIODE_REVERSED: { group: 'fix', title: 'A relay diode the wrong way round' },
  TIMER_RESET_LOW: { group: 'fix', title: 'A 555 timer held in reset' },
  DISCHARGE_ON_SUPPLY: { group: 'fix', title: "A 555's discharge pin straight on the supply" },
  SWITCH_INPUT_FLOATING: { group: 'look', title: 'A switch that leaves a chip input with no wire' },
  MAINS: { group: 'fix', title: 'A circuit that runs from mains' },
  HIGH_VOLTAGE: { group: 'fix', title: 'A supply of more than 60 V' },
};

export const ISSUE_RULES: Record<IssueCode, Rule> = {
  BAD_FORMAT: { group: 'reading', title: 'A circuit in a format we do not know' },
  DUPLICATE_REF: { group: 'reading', title: 'Two parts with the same name' },
  DUPLICATE_NET: { group: 'reading', title: 'Two wires with the same name' },
  BAD_PIN_REF: { group: 'reading', title: 'A pin we cannot read' },
  UNKNOWN_REF: { group: 'reading', title: 'A wire to a part that is not there' },
  UNKNOWN_PIN: { group: 'reading', title: 'A wire to a pin the part does not have' },
  PIN_IN_TWO_NETS: { group: 'reading', title: 'A pin on two wires' },
  NET_TOO_SMALL: { group: 'reading', title: 'A wire with only one end' },
  UNKNOWN_SUPPLY_NET: { group: 'reading', title: 'A supply with no wire' },
  MISSING_VALUE: { group: 'reading', title: 'A part with no value' },
  BAD_VALUE: { group: 'reading', title: 'A value we cannot read' },
  // Said in the list of what was not checked (notChecked).
  UNVERIFIED_PART: { group: 'unchecked', title: 'A part that is not in our parts list' },
  UNCONNECTED_PIN: { group: 'reading', title: 'A leg with no wire' },
  SHORTED_PART: { group: 'reading', title: 'A part with both legs on one wire' },
  BATTERY_CLASH: { group: 'reading', title: 'A battery whose voltage does not fit its wires' },
  LOOSE_BATTERY: { group: 'reading', title: 'A battery joined to nothing' },
  NO_GROUND: { group: 'reading', title: 'No ground, or grounds not joined' },
  TOO_MANY_SUPPLIES: { group: 'board', title: 'More supplies than a breadboard has rails for' },
  TOO_MANY_BOARDS: { group: 'board', title: 'More than one board beside the breadboard' },
  BOARD_PINS_JOINED: { group: 'fix', title: "A board's joined pins on two wires" },
};

export interface Finding {
  group: 'fix' | 'look';
  severity: 'danger' | 'warning';
  code: string;
  message: string;
  refs: string[];
}

export interface Unchecked {
  ref?: string;
  message: string;
}

export interface Findings {
  fix: Finding[];
  look: Finding[];
  unchecked: Unchecked[];
  // Kept as they were, for the screens that show them in their own way.
  board: (CheckResult | Issue)[];
  reading: (CheckResult | Issue)[];
}

// A danger is to fix; a warning worth a look. A code not in the table yet goes by that too.
const bySeverity = (severity: 'danger' | 'warning'): 'fix' | 'look' => (severity === 'danger' ? 'fix' : 'look');

export function groupOf(x: CheckResult, circuit?: Circuit): Group {
  const rule = (CHECK_RULES as Record<string, Rule | undefined>)[x.code];
  if (!rule || rule.group === 'severity') return bySeverity(x.severity);
  // A result the check itself can't be sure of: what decides it can't be told from the drawing.
  if (x.sure === false && rule.group === 'fix') return 'look';
  // A chip drawn gate by gate: an input of a gate not drawn may be wired where we can't see.
  if (x.code === 'INPUT_FLOATING' && x.refs.some((r) => circuit?.layout?.units?.[r]?.some((u) => u.gate))) return 'look';
  return rule.group;
}

export function issueGroupOf(i: Issue): Group {
  const rule = (ISSUE_RULES as Record<string, Rule | undefined>)[i.code];
  return !rule || rule.group === 'severity' ? 'reading' : rule.group;
}

// The first part a finding names, for sorting: findings about no part come first.
const firstRef = (refs: string[]) => [...refs].sort(compareRefs)[0] ?? '';
const inOrder = (a: Finding, b: Finding) => (a.severity === b.severity ? 0 : a.severity === 'danger' ? -1 : 1) || compareRefs(firstRef(a.refs), firstRef(b.refs));

export interface FindingsOptions {
  // Supply wires the schematic names but gives no voltage.
  unknownSupplies?: string[];
}

export function findingsOf(circuit: Circuit, catalog: Catalog, checks: CheckResult[], issues: Issue[], options: FindingsOptions = {}): Findings {
  const out: Findings = { fix: [], look: [], unchecked: [], board: [], reading: [] };
  for (const x of checks) {
    const group = groupOf(x, circuit);
    if (group === 'fix' || group === 'look') out[group].push({ group, severity: x.severity, code: x.code, message: x.message, refs: x.refs });
    else if (group === 'board' || group === 'reading') out[group].push(x);
  }
  for (const i of issues) {
    const group = issueGroupOf(i);
    if (group === 'fix' || group === 'look') out[group].push({ group, severity: 'warning', code: i.code, message: i.message, refs: i.ref ? [i.ref] : [] });
    else if (group === 'board' || group === 'reading') out[group].push(i);
  }
  out.fix.sort(inOrder);
  out.look.sort(inOrder);
  out.unchecked = notChecked(circuit, catalog, issues, options);
  return out;
}

// What the checks could not look at: a chip we have no datasheet for, a supply with no voltage, a
// part with no value.
export function notChecked(circuit: Circuit, catalog: Catalog, issues: Issue[], options: FindingsOptions = {}): Unchecked[] {
  const out: Unchecked[] = [];
  for (const p of [...circuit.parts].sort((a, b) => compareRefs(a.ref, b.ref))) {
    if (p.kind !== 'ic' || (p.part && catalog.entry(p.part))) continue;
    // As validate.ts tells them apart: "transistor", "relay" or a gate's name is no part number.
    const named = !!p.part && !isUnnamed(p.part) && !isGenericName(p.part) && !isGateName(p.part);
    out.push({ ref: p.ref, message: named ? `${p.ref} (${p.part}) isn't in our parts list, so we couldn't check it.` : `${p.ref} has no part number, so we couldn't check it.` });
  }
  for (const ref of unreadZeners(circuit, catalog).sort(compareRefs)) {
    out.push({ ref, message: `${ref} has no zener voltage we can read, so we couldn't check whether it takes too much current.` });
  }
  for (const name of options.unknownSupplies ?? []) out.push({ message: `${name} has no voltage on the schematic, so we couldn't check what it powers.` });
  // Powered as the checks see it: by a supply of some volts, a battery, or a controller board,
  // whose pins hold their wires at its own voltages.
  const board = withBoardPower(circuit, catalog);
  const powered =
    board.supplies.some((s) => s.volts !== 0 && Number.isFinite(s.volts)) ||
    circuit.parts.some((p) => p.kind === 'battery' && p.value) ||
    circuit.parts.some((p) => isController(p.part ? catalog.entry(p.part) : undefined) && circuit.nets.some((n) => n.pins.some((x) => x.startsWith(`${p.ref}.`))));
  if (circuit.parts.length > 0 && !powered && !(options.unknownSupplies ?? []).length) out.push({ message: "The circuit has no supply voltage, so we couldn't check voltages or currents." });
  const said = new Set<string>();
  for (const i of issues.filter((x) => (x.code === 'MISSING_VALUE' || x.code === 'BAD_VALUE') && x.ref)) {
    if (said.has(i.ref!)) continue;
    said.add(i.ref!);
    out.push({ ref: i.ref, message: i.code === 'MISSING_VALUE' ? `${i.ref} has no value, so we couldn't check it fully.` : `We can't read the value of ${i.ref}, so we couldn't check it fully.` });
  }
  return out;
}

// One line for the result: never a tick, never "ready".
export function verdictOf(f: Pick<Findings, 'fix' | 'look'>): string {
  const fix = f.fix.length;
  const look = f.look.length;
  if (!fix && !look) return 'Our checks found nothing';
  const toFix = fix ? `${fix} ${fix === 1 ? 'thing' : 'things'} to fix` : 'Nothing to fix';
  return look ? `${toFix}, ${look} to look at` : toFix;
}

// The rules we check by, each once, for the list of what we check: what is to fix, then what is
// worth a look.
export function rulesChecked(): { group: 'fix' | 'look'; code: string; title: string }[] {
  const all = [...Object.entries(CHECK_RULES), ...Object.entries(ISSUE_RULES)] as [string, Rule][];
  const shown = all.filter(([, r]) => r.group === 'fix' || r.group === 'look' || r.group === 'severity');
  // One that can be either is said with what can be fixed.
  const fixes = shown.filter(([, r]) => r.group !== 'look').map(([code, r]) => ({ group: 'fix' as const, code, title: r.title }));
  const looks = shown.filter(([, r]) => r.group === 'look').map(([code, r]) => ({ group: 'look' as const, code, title: r.title }));
  return [...fixes, ...looks];
}
