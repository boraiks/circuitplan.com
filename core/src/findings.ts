// What the checks look for, each rule by a name in plain words, for the page that lists them; and what
// could not be checked in a circuit, so that "nothing found" is never said of a part we know nothing about.

import { isController, withBoardPower } from './boards.ts';
import type { Catalog } from './catalog.ts';
import { unreadZeners } from './checks.ts';
import type { CheckResult } from './checks.ts';
import type { Circuit } from './circuit.ts';
import { isGenericName, isUnnamed } from './devices.ts';
import { compareRefs } from './mounting.ts';
import { isGateName } from './symbols.ts';
import type { Issue, IssueCode } from './validate.ts';

// Which rules the page lists, and in what order: fix, a certain problem, then look, a hint or a likely
// problem; 'severity' is either, by how bad it is. Not listed: unchecked, we could not check this; board,
// only matters for putting it on a breadboard; reading, a question about the reading, not the design.
export type Group = 'fix' | 'look' | 'unchecked' | 'board' | 'reading';
export interface Rule {
  group: Group | 'severity';
  // What the check looks for, in a few plain words, for the list of what we check.
  title: string;
}

export const CHECK_RULES: Record<CheckResult['code'], Rule> = {
  LED_NO_RESISTOR: { group: 'fix', title: 'An LED with no resistor' },
  LED_ACROSS_SUPPLY: { group: 'severity', title: 'An LED straight across the supply' },
  LED_REVERSED: { group: 'fix', title: 'An LED the wrong way round' },
  CAP_REVERSED: { group: 'severity', title: 'An electrolytic capacitor the wrong way round' },
  RESISTOR_HOT: { group: 'severity', title: 'A resistor that gets too hot' },
  CHIP_UNPOWERED: { group: 'fix', title: 'A chip without power or ground' },
  CHIP_OVERVOLTAGE: { group: 'severity', title: 'A chip given more voltage than it is rated for' },
  CHIP_UNDERVOLTAGE: { group: 'look', title: 'A chip given less voltage than it needs' },
  CHIP_SUPPLY_REVERSED: { group: 'fix', title: 'A chip with its supply the wrong way round' },
  INPUT_FLOATING: { group: 'fix', title: 'A chip input or a transistor gate with no wire' },
  BASE_NO_RESISTOR: { group: 'fix', title: 'A transistor base with no resistor' },
  TRANSISTOR_UPSIDE_DOWN: { group: 'severity', title: 'A transistor upside down' },
  TRANSISTOR_LEG_OPEN: { group: 'reading', title: 'A transistor leg with no wire' },
  DISPLAY_NO_RESISTOR: { group: 'fix', title: 'A display segment with no resistor' },
  // Its range may be that of a buzzer the app picked, not the one on the schematic.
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
  // The student left it open: said, so that a wire the reading missed is not lost with it.
  LEG_OPEN: { group: 'reading', title: 'A leg left without a wire' },
  PIN_OPEN: { group: 'look', title: 'A chip pin it needs left without a wire' },
  // A danger where it shorts the board's supply; a warning where a supply a little lower runs the
  // board in place of USB.
  BOARD_POWER_SHORT: { group: 'severity', title: "A board's power pin shorted to another supply" },
  BOARD_NO_GROUND: { group: 'look', title: "A board's ground not joined to the circuit's ground" },
  BOARD_VIN: { group: 'look', title: "A board's VIN given the wrong voltage" },
  BOARD_RESERVED_PIN: { group: 'fix', title: 'A wire on a pin the board uses itself' },
  BOARD_PIN_VOLTAGE: { group: 'fix', title: 'Too much voltage on a pin of a 3.3 V board' },
  NO_COMMON_GROUND: { group: 'fix', title: 'A motor supply and a board with no common ground' },
  JUMPER_CLASH: { group: 'fix', title: 'A module that gives a voltage onto a supply' },
  MODULE_PIN_VOLTAGE: { group: 'fix', title: 'Too much voltage on an input of a module' },
  MODULE_SIGNAL_LOW: { group: 'look', title: 'A signal that may be too low for a module' },
  MODULE_SUPPLY_LOW: { group: 'look', title: 'A supply that may be too low for a module' },
  MODULE_NO_RESISTOR: { group: 'look', title: 'An RGB LED module with no resistors' },
  INPUT_ONLY_PIN: { group: 'fix', title: 'A module on a pin that can only read' },
  OWN_SUPPLY: { group: 'look', title: "A motor or a servo on a board's own supply pin" },
  MOTOR_ON_PIN: { group: 'fix', title: 'A motor straight on a pin of a board' },
  MOTOR_VOLTAGE: { group: 'severity', title: 'A motor given the wrong voltage' },
  MOTOR_STALL: { group: 'look', title: 'A motor that can draw more than its driver gives' },
  SDA_SCL_PINS: { group: 'fix', title: 'SDA or SCL of a module on the wrong pin of a board' },
  SDA_SCL_SWAPPED: { group: 'fix', title: 'SDA and SCL of a module the wrong way round' },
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
  TOO_MANY_MODULES: { group: 'board', title: 'More modules than fit beside the breadboard' },
  LABELS_NOT_SAID: { group: 'reading', title: 'A module whose labels were not picked' },
  LABELS_NOT_KNOWN: { group: 'board', title: 'A module with labels we do not know' },
  JUMPER_NOT_SAID: { group: 'reading', title: 'A module whose jumper may be on or off' },
  PLUG_ALONE: { group: 'reading', title: 'A plug and a socket that are not wired whole' },
  PIN_STAYS_FREE: { group: 'reading', title: 'A wire on a pin of a module that is never wired' },
  PIN_NOT_ON_BOARD: { group: 'reading', title: 'A wire on a pin the module does not have' },
  BOARD_PINS_JOINED: { group: 'fix', title: "A board's joined pins on two wires" },
};

export interface Unchecked {
  ref?: string;
  message: string;
}

// Whether anything gives the circuit a voltage, as the checks see it: a supply of some volts, a battery,
// or a controller board, whose pins hold their wires at its own voltages.
export function isPowered(circuit: Circuit, catalog: Catalog): boolean {
  return (
    withBoardPower(circuit, catalog).supplies.some((s) => s.volts !== 0 && Number.isFinite(s.volts)) ||
    circuit.parts.some((p) => p.kind === 'battery' && p.value) ||
    circuit.parts.some((p) => isController(p.part ? catalog.entry(p.part) : undefined) && circuit.nets.some((n) => n.pins.some((x) => x.startsWith(`${p.ref}.`))))
  );
}

// What the checks could not look at: a chip we have no datasheet for, a supply with no voltage, a
// part with no value. Shown as "Not checked", so only the reason is said.
export function notChecked(circuit: Circuit, catalog: Catalog, issues: Issue[]): Unchecked[] {
  const out: Unchecked[] = [];
  for (const p of [...circuit.parts].sort((a, b) => compareRefs(a.ref, b.ref))) {
    if (p.kind !== 'ic' || (p.part && catalog.entry(p.part))) continue;
    // As validate.ts tells them apart: "transistor", "relay" or a gate's name is no part number.
    const named = !!p.part && !isUnnamed(p.part) && !isGenericName(p.part) && !isGateName(p.part);
    out.push({ ref: p.ref, message: named ? `${p.ref} (${p.part}) isn't in our parts list.` : `${p.ref} has no part number.` });
  }
  for (const ref of unreadZeners(circuit, catalog).sort(compareRefs)) {
    out.push({ ref, message: `${ref} has no zener voltage we can read.` });
  }
  if (circuit.parts.length > 0 && !isPowered(circuit, catalog)) out.push({ message: 'The circuit has no supply voltage.' });
  const said = new Set<string>();
  for (const i of issues.filter((x) => (x.code === 'MISSING_VALUE' || x.code === 'BAD_VALUE') && x.ref)) {
    if (said.has(i.ref!)) continue;
    said.add(i.ref!);
    out.push({ ref: i.ref, message: i.code === 'MISSING_VALUE' ? `${i.ref} has no value.` : `We can't read the value of ${i.ref}.` });
  }
  return out;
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
