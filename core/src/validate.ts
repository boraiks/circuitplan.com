// Structural checks on a circuit before it goes to the placer.
// Every problem here is something a wrong reading or a wrong edit can produce,
// so each one is reported, never silently fixed.

import { batteryIssues } from './battery.ts';
import { boardFed, withBoardPower } from './boards.ts';
import type { Catalog } from './catalog.ts';
import { CIRCUIT_FORMAT, GENERIC_PINS, parsePinRef } from './circuit.ts';
import type { Circuit, Part } from './circuit.ts';
import { pinsInWords } from './describe.ts';
import { isGenericName, isUnnamed } from './devices.ts';
import { listed } from './naming.ts';
import { isBeside } from './packages.ts';
import { isGateName } from './symbols.ts';
import { parseValue } from './values.ts';

export type IssueCode =
  | 'BAD_FORMAT'
  | 'DUPLICATE_REF'
  | 'DUPLICATE_NET'
  | 'BAD_PIN_REF'
  | 'UNKNOWN_REF'
  | 'UNKNOWN_PIN'
  | 'PIN_IN_TWO_NETS'
  | 'NET_TOO_SMALL'
  | 'UNKNOWN_SUPPLY_NET'
  | 'MISSING_VALUE'
  | 'BAD_VALUE'
  | 'UNVERIFIED_PART'
  | 'UNCONNECTED_PIN'
  | 'SHORTED_PART'
  | 'BATTERY_CLASH'
  | 'LOOSE_BATTERY'
  | 'NO_GROUND'
  | 'TOO_MANY_SUPPLIES'
  | 'TOO_MANY_BOARDS'
  | 'BOARD_PINS_JOINED';

export interface Issue {
  code: IssueCode;
  message: string;
  ref?: string;
  pin?: string;
  net?: string;
}

// The verified parts catalog, as seen by the validator: the pin names of a catalog part,
// or undefined when the part is not in the catalog.
export interface PinCatalog {
  pins(partId: string): readonly string[] | undefined;
}

// Can't be built without a value.
export const NEEDS_VALUE: ReadonlySet<string> = new Set(['resistor', 'capacitor', 'capacitor-polarized', 'inductor']);

function pinsOf(part: Part, catalog: PinCatalog): readonly string[] | undefined {
  if (part.kind === 'ic') return part.part ? catalog.pins(part.part) : undefined;
  return GENERIC_PINS[part.kind];
}

export function validateCircuit(circuit: Circuit, catalog: PinCatalog): Issue[] {
  const issues: Issue[] = [];

  if (circuit.format !== CIRCUIT_FORMAT) {
    issues.push({ code: 'BAD_FORMAT', message: `Expected format ${CIRCUIT_FORMAT}, got ${String(circuit.format)}.` });
  }

  const parts = new Map<string, Part>();
  for (const part of circuit.parts) {
    if (parts.has(part.ref)) {
      issues.push({ code: 'DUPLICATE_REF', ref: part.ref, message: `${part.ref} is used for more than one part.` });
      continue;
    }
    parts.set(part.ref, part);

    if (NEEDS_VALUE.has(part.kind)) {
      if (!part.value) {
        issues.push({ code: 'MISSING_VALUE', ref: part.ref, message: `${part.ref} has no value.` });
      } else if (parseValue(part.value) === undefined) {
        issues.push({ code: 'BAD_VALUE', ref: part.ref, message: `${part.ref} value "${part.value}" can't be read.` });
      }
    }

    if (part.kind === 'ic' && pinsOf(part, catalog) === undefined) {
      issues.push({
        code: 'UNVERIFIED_PART',
        ref: part.ref,
        message: !part.part || isUnnamed(part.part) || isGenericName(part.part) || isGateName(part.part) ? `${part.ref} has no part number.` : `${part.ref} (${part.part}) is not in our parts list.`,
      });
    }
  }

  const netNames = new Set<string>();
  const pinToNet = new Map<string, string>();
  for (const net of circuit.nets) {
    if (netNames.has(net.name)) {
      issues.push({ code: 'DUPLICATE_NET', net: net.name, message: `Net ${net.name} is defined twice.` });
    }
    netNames.add(net.name);

    const isSupply = circuit.supplies.some((s) => s.net === net.name);
    if (net.pins.length < 2 && !isSupply) {
      issues.push({ code: 'NET_TOO_SMALL', net: net.name, message: `Net ${net.name} connects fewer than two pins.` });
    }

    for (const text of net.pins) {
      const pinRef = parsePinRef(text);
      if (!pinRef) {
        issues.push({ code: 'BAD_PIN_REF', net: net.name, message: `"${text}" is not a pin like R1.1 or U1.VCC.` });
        continue;
      }
      const part = parts.get(pinRef.ref);
      if (!part) {
        issues.push({ code: 'UNKNOWN_REF', net: net.name, ref: pinRef.ref, message: `${text} refers to a part that doesn't exist.` });
        continue;
      }
      const known = pinsOf(part, catalog);
      if (known && !known.includes(pinRef.pin)) {
        issues.push({
          code: 'UNKNOWN_PIN',
          net: net.name,
          ref: pinRef.ref,
          pin: pinRef.pin,
          message: `${part.ref} has no pin "${pinRef.pin}". Its pins are ${known.join(', ')}.`,
        });
        continue;
      }
      const other = pinToNet.get(text);
      if (other !== undefined) {
        issues.push({
          code: 'PIN_IN_TWO_NETS',
          net: net.name,
          ref: pinRef.ref,
          pin: pinRef.pin,
          message: `${text} is in both ${other} and ${net.name}.`,
        });
      } else {
        pinToNet.set(text, net.name);
      }
    }
  }

  for (const supply of circuit.supplies) {
    if (!netNames.has(supply.net)) {
      issues.push({ code: 'UNKNOWN_SUPPLY_NET', net: supply.net, message: `Supply ${supply.net} has no net.` });
    }
  }

  // A two-terminal part with a free leg is almost always a reading mistake, unless the
  // schematic has a name there (VIN).
  const named = new Map(circuit.terminals?.map((t) => [t.pin, t.name]));
  // Unused IC pins are allowed here; the electrical checks decide which ones matter.
  for (const part of parts.values()) {
    const generic = GENERIC_PINS[part.kind];
    if (!generic) continue;
    for (const pin of generic) {
      const name = named.get(`${part.ref}.${pin}`);
      if (pinToNet.has(`${part.ref}.${pin}`)) continue;
      // A battery gives its voltage only between two wires: a name at its leg (a meter drawn in
      // its lead, say) is not one.
      if (name !== undefined && part.kind === 'battery') {
        issues.push({ code: 'UNCONNECTED_PIN', ref: part.ref, pin, message: `${part.ref} ${pin === '+' ? 'plus' : 'minus'} has no wire, only the name "${name}". Join it to the wire it goes on to.` });
      } else if (name === undefined) {
        issues.push({ code: 'UNCONNECTED_PIN', ref: part.ref, pin, message: `${part.ref} pin ${pin} is not connected.` });
      }
    }
  }

  // A two-terminal part with both legs on one wire does nothing and can't go on a board
  // (its legs would share a strip). Almost always a misread wire.
  for (const part of parts.values()) {
    const generic = GENERIC_PINS[part.kind];
    if (!generic) continue;
    const [a, b] = generic.map((pin) => pinToNet.get(`${part.ref}.${pin}`));
    if (a !== undefined && a === b) {
      issues.push({ code: 'SHORTED_PART', ref: part.ref, net: a, message: `Both legs of ${part.ref} are on the same wire, so it does nothing. Check its wires.` });
    }
  }

  // A battery left in the circuit is one that couldn't be turned into supplies (battery.ts).
  issues.push(...batteryIssues(circuit));

  return issues;
}

// What a controller board allows. There is room for one board beside the breadboard (place.ts):
// two of them can't be built together. And pins a board joins inside (its GND pins, an Uno's A4
// and SDA) are one wire whatever is drawn: on two wires the board would join them, and no layout
// passes its second check (verify.ts). Both are certain, not a judgement, so they stop the build.
function boardIssues(c: Circuit, catalog: Catalog): Issue[] {
  const issues: Issue[] = [];
  const boards = c.parts.flatMap((part) => {
    const entry = part.kind === 'ic' && part.part ? catalog.entry(part.part) : undefined;
    return entry ? [{ part, entry }] : [];
  });
  const beside = boards.filter((b) => isBeside(b.entry.package.type));
  if (beside.length > 1) {
    issues.push({
      code: 'TOO_MANY_BOARDS',
      ref: beside[1].part.ref,
      message: `${listed(beside.map((b) => `${b.part.ref} (${b.entry.partNumber})`))} each sit beside the breadboard, and there is room there for one. Remove one of them, or build them as two circuits.`,
    });
  }
  const netOf = (pin: string) => c.nets.find((n) => n.pins.includes(pin))?.name;
  for (const { part, entry } of boards) {
    // Each set of joined pins, by the pin the others are joined to. GND itself may be left free
    // while two of the others go to two wires.
    const sets = new Map<string, string[]>();
    for (const p of entry.pins.filter((x) => x.joined)) sets.set(p.joined!, [...(sets.get(p.joined!) ?? [p.joined!]), p.name]);
    for (const names of sets.values()) {
      // The first of them on each wire.
      const onWires = new Map<string, string>();
      for (const name of names) {
        const net = netOf(`${part.ref}.${name}`);
        if (net !== undefined && !onWires.has(net)) onWires.set(net, name);
      }
      if (onWires.size < 2) continue;
      const pins = [...onWires.values()];
      const to = pinsInWords(c, catalog, pins.map((p) => `${part.ref}.${p}`)).map((w) => (w.to.length ? listed(w.to) : 'nothing else'));
      const said = pins.map((p, i) => (i === 0 ? `${p} goes to ${to[i]}` : `${p} to ${to[i]}`));
      issues.push({
        code: 'BOARD_PINS_JOINED',
        ref: part.ref,
        pin: pins[0],
        message: `${part.ref} pins ${listed(pins)} are joined inside the board, so they are one wire. Here ${said.slice(0, -1).join(', ')}, and ${said.at(-1)}. Put them on one wire, or use other pins.`,
      });
    }
  }
  return issues;
}

// What the breadboard has room for: one ground, and two supplies besides it, of which one may be
// minus (place.ts), and one board beside it; and what a controller board's pins allow
// (boardIssues). A lower supply a controller board gives next to its 5 V takes no rail. A battery
// that is still a part is one its own issues are about.
export function supplyIssues(drawn: Circuit, catalog: Catalog): Issue[] {
  if (drawn.parts.length === 0) return [];
  const boards = boardIssues(drawn, catalog);
  const c = withBoardPower(drawn, catalog);
  if (c.parts.some((p) => p.kind === 'battery')) return boards;
  const fed = boardFed(c, catalog);
  const say = (list: { volts: number }[]) => listed(list.map((s) => `${s.volts > 0 ? '+' : ''}${s.volts} V`));
  const pos = c.supplies
    .filter((s) => s.volts > 0)
    .sort((a, b) => b.volts - a.volts)
    .filter((s, i) => i === 0 || !fed.has(s.net));
  const gnd = c.supplies.filter((s) => s.volts === 0);
  const neg = c.supplies.filter((s) => s.volts < 0);
  const issues: Issue[] = [...boards];
  if (gnd.length === 0) issues.push({ code: 'NO_GROUND', message: 'Nothing goes to ground (0 V), and the board needs it. Wire what goes to 0 V on your schematic to ground.' });
  if (gnd.length > 1) issues.push({ code: 'NO_GROUND', message: `${listed(gnd.map((s) => s.net))} are each ground (0 V), on wires that are not joined. Join them into one ground.` });
  if (neg.length > 1) issues.push({ code: 'TOO_MANY_SUPPLIES', message: `The board has room for one minus supply, and this circuit has ${say(neg)}. Change it so it needs one of them.` });
  else if (pos.length + neg.length > 2) {
    issues.push({ code: 'TOO_MANY_SUPPLIES', message: `The board has room for two supplies besides ground, and this circuit has ${say([...pos, ...neg])}. Change it so it needs two of them: a regulator can make one voltage from another.` });
  }
  return issues;
}
