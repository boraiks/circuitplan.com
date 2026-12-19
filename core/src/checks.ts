// Electrical sanity checks: not a simulator, just the mistakes that burn parts or leave a
// lab circuit dead, caught from the netlist and the verified catalog alone.
//
// danger:  likely to damage a part the moment power goes on
// warning: likely not to work, or worth a second look

import { withBoardPower } from './boards.ts';
import { GENERIC_PINS } from './circuit.ts';
import type { Circuit, PartKind } from './circuit.ts';
import type { Catalog, CatalogEntry, Family } from './catalog.ts';
import { parseValue } from './values.ts';

export interface CheckResult {
  severity: 'danger' | 'warning';
  code:
    | 'LED_NO_RESISTOR'
    | 'LED_ACROSS_SUPPLY'
    | 'LED_REVERSED'
    | 'CAP_REVERSED'
    | 'RESISTOR_HOT'
    | 'CHIP_UNPOWERED'
    | 'CHIP_OVERVOLTAGE'
    | 'CHIP_UNDERVOLTAGE'
    | 'INPUT_FLOATING'
    | 'BASE_NO_RESISTOR'
    | 'TRANSISTOR_UPSIDE_DOWN'
    | 'TRANSISTOR_LEG_OPEN'
    | 'DISPLAY_NO_RESISTOR'
    | 'BUZZER_VOLTAGE'
    | 'ZENER_NO_RESISTOR'
    | 'REGULATOR_REVERSED'
    | 'SUPPLY_ON_OUTPUT'
    | 'PULLUP_MISSING'
    | 'PIN_OPEN'
    | 'BOARD_POWER_SHORT'
    | 'BOARD_NO_GROUND'
    | 'BOARD_VIN'
    | 'BOARD_PINS_JOINED'
    | 'BOARD_RESERVED_PIN'
    | 'BOARD_PIN_VOLTAGE'
    | 'RELAY_COIL_VOLTAGE'
    | 'RELAY_NO_DIODE'
    | 'TRANSISTOR_ACROSS_SUPPLY'
    | 'INDUCTOR_ACROSS_SUPPLY'
    | 'LED_TOO_LITTLE_VOLTAGE'
    // Said by the Check screen of a file that runs from mains (import.ts), not by the checks here.
    | 'MAINS';
  message: string;
  refs: string[];
}

// Parts a steady current flows through, from one leg to the other.
const PASSES = new Set<PartKind>(['resistor', 'photoresistor', 'thermistor', 'inductor', 'lamp']);
const THROUGH = new Set<Family>(['switch', 'button', 'dipswitch', 'potentiometer']);

// The size of resistor found in lab kits.
const LAB_RESISTOR_WATTS = 0.25;

// About the least voltage an LED of this colour needs before it lights. Blue, white, violet and UV
// ones need about 3 V; red, yellow and the others less than 2 V.
const LED_VOLTS: Record<string, number> = { blue: 3, white: 3, 'warm white': 3, uv: 3, violet: 3, purple: 3, pink: 3, ir: 1.1, infrared: 1.1 };
const ledVolts = (colour: string | undefined): number => LED_VOLTS[(colour ?? '').trim().toLowerCase()] ?? 1.8;

// A zener's voltage as written: "12V", "5.1 V", "5V1", "BZX55C5V1", or just "12".
export function zenerVolts(value: string | undefined): number | undefined {
  const text = (value ?? '').trim().replace(',', '.');
  const split = /(\d+)V(\d+)$/i.exec(text);
  if (split) return Number(`${split[1]}.${split[2]}`);
  const m = /^(\d+(?:\.\d+)?)\s*V?$/i.exec(text);
  return m ? Number(m[1]) : undefined;
}

// The two legs a switching transistor passes current between.
const SWITCHED: Partial<Record<Family, Record<string, string>>> = { transistor: { C: 'E', E: 'C' }, mosfet: { D: 'S', S: 'D' } };

type NetOf = (pin: string) => Circuit['nets'][number] | undefined;

// The supply voltages a leg reaches through resistors, switches and pots, or undefined when
// anything else is on the way (a chip, a transistor, a board pin). `besides`: one leg of a part
// whose other leg is followed, for asking which way round the part goes. Then a relay's coil passes
// current too, an output that only pulls down (an open collector) leads to its chip's ground pin,
// and the wire of that leg is not followed: what reaches it there is the part's own other side.
function reachFrom(c: Circuit, catalog: Catalog, netOf: NetOf, voltsOf: (pin: string) => number | undefined, start: string, besides?: string): number[] | undefined {
  const seen = new Set<string>();
  const volts = new Set<number>();
  const other = besides ? netOf(besides) : undefined;
  if (other) seen.add(other.name);
  const walk = (from: string): boolean => {
    const net = netOf(from);
    if (!net || seen.has(net.name)) return true;
    seen.add(net.name);
    const v = voltsOf(from);
    if (v !== undefined) {
      volts.add(v);
      return true;
    }
    return net.pins.every((p) => {
      if (p === from) return true;
      const part = c.parts.find((x) => x.ref === p.slice(0, p.indexOf('.')));
      // A capacitor passes no steady current.
      if (part?.kind === 'capacitor' || part?.kind === 'capacitor-polarized') return true;
      const entry = part?.part ? catalog.entry(part.part) : undefined;
      const leg = p.slice(p.indexOf('.') + 1);
      if (besides && entry) {
        const pin = entry.pins.find((x) => x.name === leg);
        const ground = entry.pins.find((x) => x.type === 'ground');
        if (entry.openOutput && pin?.type === 'output') return !!ground && walk(`${part!.ref}.${ground.name}`);
        if (entry.family === 'relay' && /^COIL[12]$/.test(leg)) return walk(`${part!.ref}.${leg === 'COIL1' ? 'COIL2' : 'COIL1'}`);
      }
      const legs = part && PASSES.has(part.kind) ? GENERIC_PINS[part.kind]! : entry?.family && THROUGH.has(entry.family) ? entry.pins.map((x) => x.name) : undefined;
      return !!legs && legs.every((l) => `${part!.ref}.${l}` === p || walk(`${part!.ref}.${l}`));
    });
  };
  return walk(start) && volts.size ? [...volts] : undefined;
}

// LEDs that can never light as they are drawn and could turned round: whatever their anode leads to
// is never higher than what their cathode leads to, and the other way round it can be (cw1-13: an
// LED whose anode goes through a resistor to an open-collector output, and its cathode to a relay
// coil on +12 V, read the wrong way round). A plain diode is left alone: one across a relay coil is
// meant to stand the other way.
export function unlitLeds(drawn: Circuit, catalog: Catalog): { ref: string; anode: number; cathode: number }[] {
  const c = withBoardPower(drawn, catalog);
  const netOf: NetOf = (pin) => c.nets.find((n) => n.pins.includes(pin));
  const voltsOf = (pin: string) => {
    const net = netOf(pin);
    return net ? c.supplies.find((s) => s.net === net.name)?.volts : undefined;
  };
  return c.parts.flatMap((p) => {
    if (p.kind !== 'led') return [];
    const [a, k] = [`${p.ref}.A`, `${p.ref}.K`];
    const up = reachFrom(c, catalog, netOf, voltsOf, a, k);
    const down = reachFrom(c, catalog, netOf, voltsOf, k, a);
    if (!up || !down || Math.max(...up) > Math.min(...down) || Math.max(...down) <= Math.min(...up)) return [];
    return [{ ref: p.ref, anode: Math.max(...up), cathode: Math.min(...down) }];
  });
}

export function electricalChecks(drawn: Circuit, catalog: Catalog): CheckResult[] {
  // A wire joined to a controller board's 5 V or ground pin is a supply, drawn as one or not.
  const c = withBoardPower(drawn, catalog);
  const out: CheckResult[] = [];
  const netOf = (pin: string) => c.nets.find((n) => n.pins.includes(pin));
  // What a regulator puts on its wire: volts, or undefined for one that can be set.
  const made = new Map<string, number | undefined>();
  for (const p of c.parts) {
    const entry = p.part ? catalog.entry(p.part) : undefined;
    const net = entry?.family === 'regulator' ? netOf(`${p.ref}.${entry.pins.find((x) => x.type === 'output')?.name}`) : undefined;
    if (net && !c.supplies.some((s) => s.net === net.name)) made.set(net.name, entry!.outputVolts);
  }
  const voltsOf = (pin: string) => {
    const net = netOf(pin);
    return net ? (c.supplies.find((s) => s.net === net.name)?.volts ?? made.get(net.name)) : undefined;
  };
  // On a supply itself, not on a regulator's output.
  const supplyAt = (pin: string) => {
    const net = netOf(pin);
    return net ? c.supplies.find((s) => s.net === net.name)?.volts : undefined;
  };
  // On a supply, on a regulator's output, or fed through a switch or the like.
  const isFed = (pin: string): boolean => {
    const net = netOf(pin);
    if (!net) return false;
    return voltsOf(pin) !== undefined || made.has(net.name) || net.pins.some((p) => p !== pin && feeds(p));
  };
  const feeds = (pin: string): boolean => {
    const part = c.parts.find((x) => x.ref === pin.slice(0, pin.indexOf('.')));
    if (part?.kind === 'diode' || part?.kind === 'inductor') return true;
    const family = part?.part ? catalog.entry(part.part)?.family : undefined;
    return family === 'switch' || family === 'dipswitch' || family === 'button' || family === 'transistor' || family === 'mosfet' || family === 'controller';
  };
  const signed = (v: number) => `${v > 0 ? '+' : ''}${v} V`;
  const hasResistor = (pin: string) => {
    const net = netOf(pin);
    if (!net) return false;
    return net.pins.some((p) => {
      const ref = p.split('.')[0];
      return c.parts.find((x) => x.ref === ref)?.kind === 'resistor';
    });
  };
  const partOf = (pin: string) => c.parts.find((x) => x.ref === pin.slice(0, pin.indexOf('.')));
  const legOf = (pin: string) => pin.slice(pin.indexOf('.') + 1);
  const openEnds = new Set(c.terminals?.map((t) => t.pin));
  // A pin that pushes current into its wire by itself: a chip's output that drives both ways, or a
  // controller board's pin. An output that only pulls down (a comparator's, a 555's discharge pin)
  // passes on what a resistor lets through.
  const drives = (pin: string): boolean => {
    const entry = partOf(pin)?.part ? catalog.entry(partOf(pin)!.part!) : undefined;
    const type = entry?.pins.find((x) => x.name === legOf(pin))?.type;
    if (entry?.family === 'controller') return type === 'input-output' || type === 'output';
    return !!entry && !entry.family && !entry.openOutput && type === 'output' && !/^DIS(CH)?\d*$/i.test(legOf(pin));
  };
  // The legs at the far end of a part the same current flows through: another LED or diode in a
  // row, a switch, or a transistor between its collector and emitter.
  const farLegs = (pin: string): string[] => {
    const part = partOf(pin);
    if (!part) return [];
    const leg = legOf(pin);
    if (part.kind === 'led' || part.kind === 'diode' || part.kind === 'zener' || part.kind === 'photodiode' || part.kind === 'lamp' || part.kind === 'inductor') {
      return GENERIC_PINS[part.kind]!.filter((x) => x !== leg).map((x) => `${part.ref}.${x}`);
    }
    const entry = part.part ? catalog.entry(part.part) : undefined;
    if (entry?.family && THROUGH.has(entry.family)) return entry.pins.filter((x) => x.name !== leg).map((x) => `${part.ref}.${x.name}`);
    const other = entry?.family ? SWITCHED[entry.family]?.[leg] : undefined;
    return other ? [`${part.ref}.${other}`] : [];
  };
  // Does the current through this leg have to go through a resistor? Its wire has one (a
  // photoresistor or thermistor too), and nothing there drives the wire straight, or the wire
  // leads on through parts in a row to one that has. A leg on a named open end can't be told, so
  // it counts as limited.
  const RESISTORS = new Set<PartKind | undefined>(['resistor', 'photoresistor', 'thermistor']);
  const limited = (pin: string, seen = new Set<string>()): boolean => {
    const net = netOf(pin);
    if (openEnds.has(pin) || net?.pins.some((p) => openEnds.has(p))) return true;
    if (!net || seen.has(net.name) || voltsOf(pin) !== undefined) return false;
    seen.add(net.name);
    const others = net.pins.filter((p) => p !== pin);
    if (others.some(drives)) return false;
    if (others.some((p) => RESISTORS.has(partOf(p)?.kind))) return true;
    return others.some((p) => farLegs(p).some((q) => limited(q, seen)));
  };

  // The supply voltages a leg reaches through resistors, switches and pots, or undefined when
  // anything else is on the way (a chip, a transistor, a board pin): then it can't be told.
  const reach = (start: string): number[] | undefined => reachFrom(c, catalog, netOf, voltsOf, start);

  // A transistor leg with no wire can't be meant: on a read schematic it is a wire the read
  // missed. An open end that is named, for a switch or a meter, is wired.
  function openLegs(ref: string, entry: CatalogEntry, pin: (name: string) => string, legs: [string, string][]): void {
    for (const [name, word] of legs) {
      if (!entry.pins.some((p) => p.name === name) || c.terminals?.some((t) => t.pin === pin(name))) continue;
      const net = netOf(pin(name));
      if (net && (net.pins.length > 1 || voltsOf(pin(name)) !== undefined)) continue;
      out.push({ severity: 'warning', code: 'TRANSISTOR_LEG_OPEN', message: `The ${word} of ${ref} has nothing connected, so ${ref} can't work. Check this leg on your schematic.`, refs: [ref] });
    }
  }

  // A transistor that switches straight from one supply to another, with nothing to take the
  // voltage, shorts them when it turns on. One whose base or gate is open, or tied to its emitter
  // or source, stays off.
  function acrossSupply(ref: string, pin: (name: string) => string, [top, end, control]: [string, string, string], words: [string, string]): void {
    if (out.some((x) => x.code === 'TRANSISTOR_UPSIDE_DOWN' && x.refs.includes(ref))) return;
    const [vt, ve] = [supplyAt(pin(top)), supplyAt(pin(end))];
    const held = netOf(pin(control));
    if (vt === undefined || ve === undefined || vt === ve || (!held && !openEnds.has(pin(control))) || held === netOf(pin(end))) return;
    out.push({
      severity: 'danger',
      code: 'TRANSISTOR_ACROSS_SUPPLY',
      message: `${ref} goes straight across the supply, from its ${words[0]} on ${signed(vt)} to its ${words[1]} on ${signed(ve)}, with nothing in between. When it turns on it shorts the supply and burns out. What it switches, such as an LED with its resistor or a motor, goes between it and the supply.`,
      refs: [ref],
    });
  }

  function deviceChecks(ref: string, entry: CatalogEntry, pin: (name: string) => string): void {
    if (entry.family === 'mosfet') {
      const vs = voltsOf(pin('S'));
      const all = c.supplies.map((s) => s.volts);
      const [high, low] = [Math.max(...all), Math.min(...all)];
      const n = entry.polarity === 'n';
      if (vs !== undefined && high > low && vs === (n ? high : low)) {
        out.push({
          severity: 'danger',
          code: 'TRANSISTOR_UPSIDE_DOWN',
          message: `${ref} looks upside down: the source of ${n ? 'an N-channel' : 'a P-channel'} MOSFET goes to the ${n ? 'lower' : 'higher'} voltage side, and here it is on ${signed(vs)}. Built like this it is always on and can burn out.`,
          refs: [ref],
        });
      }
      if (!netOf(pin('G')) && !c.terminals?.some((t) => t.pin === pin('G'))) {
        out.push({ severity: 'warning', code: 'INPUT_FLOATING', message: `The gate of ${ref} has nothing connected. It can switch on by itself.`, refs: [ref] });
      }
      openLegs(ref, entry, pin, [['D', 'drain'], ['S', 'source']]);
      acrossSupply(ref, pin, ['D', 'S', 'G'], ['drain', 'source']);
    }
    if (entry.family === 'regulator') regulatorChecks(ref, entry, pin);
    if (entry.family === 'controller') boardChecks(ref, entry, pin);
    if (entry.family === 'transistor') {
      openLegs(ref, entry, pin, [['C', 'collector'], ['B', 'base'], ['E', 'emitter']]);
      const [vb, ve] = [voltsOf(pin('B')), voltsOf(pin('E'))];
      if (vb !== undefined && ve !== undefined && Math.abs(vb - ve) > 1) {
        out.push({ severity: 'danger', code: 'BASE_NO_RESISTOR', message: `The base of ${ref} goes straight to the supply. It needs a resistor or the transistor will burn out.`, refs: [ref] });
      }
      // A PNP's emitter is on the higher side and an NPN's on the lower side. Straight on the
      // supply at the other end, it was drawn upside down.
      const all = c.supplies.map((s) => s.volts);
      const [high, low] = [Math.max(...all), Math.min(...all)];
      const npn = entry.polarity === 'npn';
      if (ve !== undefined && high > low && ve === (npn ? high : low)) {
        out.push({
          severity: 'danger',
          code: 'TRANSISTOR_UPSIDE_DOWN',
          message: `${ref} looks upside down: the emitter of ${npn ? 'an NPN' : 'a PNP'} goes to the ${npn ? 'lower' : 'higher'} voltage side, and here it is on ${ve > 0 ? '+' : ''}${ve} V. Check which leg has the arrow. Built like this it won't work and can burn out.`,
          refs: [ref],
        });
      }
      acrossSupply(ref, pin, ['C', 'E', 'B'], ['collector', 'emitter']);
    }
    if (entry.family === 'display') {
      const shared = hasResistor(pin('COM')) || hasResistor(pin('COM2'));
      const bare = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'dp'].filter((s) => netOf(pin(s)) && !hasResistor(pin(s)));
      if (!shared && bare.length) {
        out.push({ severity: 'warning', code: 'DISPLAY_NO_RESISTOR', message: `${ref} has no resistor on segment ${bare.join(', ')}. Every segment needs one to limit the current.`, refs: [ref] });
      }
    }
    if (entry.family === 'relay') relayChecks(ref, entry, pin);
    if (entry.family === 'buzzer') {
      const [vp, vm] = [voltsOf(pin('+')), voltsOf(pin('-'))];
      const range = entry.limits?.supplyVolts;
      if (vp === undefined || vm === undefined || !range) return;
      const v = vp - vm;
      if (v < 0) out.push({ severity: 'danger', code: 'BUZZER_VOLTAGE', message: `${ref} is the wrong way round: its plus leg is on the lower voltage.`, refs: [ref] });
      else if (v > range.max) out.push({ severity: 'danger', code: 'BUZZER_VOLTAGE', message: `${ref} takes ${range.min} to ${range.max} V, and this circuit gives it ${v} V.`, refs: [ref] });
      else if (v > 0 && v < range.min) out.push({ severity: 'warning', code: 'BUZZER_VOLTAGE', message: `${ref} needs at least ${range.min} V, and this circuit gives it ${v} V.`, refs: [ref] });
    }
  }

  // The supply a transistor or MOSFET on this wire switches it to when it turns on, and that part.
  const switchedTo = (pin: string): { volts: number; by: string } | undefined => {
    for (const p of netOf(pin)?.pins ?? []) {
      const part = partOf(p);
      const family = part?.part ? catalog.entry(part.part)?.family : undefined;
      const other = family ? SWITCHED[family]?.[legOf(p)] : undefined;
      const volts = other !== undefined ? voltsOf(`${part!.ref}.${other}`) : undefined;
      if (volts !== undefined) return { volts, by: part!.ref };
    }
    return undefined;
  };

  // The coil: its voltage, and the diode that takes the spike it makes when it turns off.
  function relayChecks(ref: string, entry: CatalogEntry, pin: (name: string) => string): void {
    const [a, b] = [netOf(pin('COIL1')), netOf(pin('COIL2'))];
    const [direct1, direct2] = [voltsOf(pin('COIL1')), voltsOf(pin('COIL2'))];
    // One end on the supply and the other switched to another one: what the coil gets when it is on.
    const [s1, s2] = [direct1 === undefined && direct2 !== undefined ? switchedTo(pin('COIL1')) : undefined, direct2 === undefined && direct1 !== undefined ? switchedTo(pin('COIL2')) : undefined];
    const [va, vb] = [direct1 ?? s1?.volts, direct2 ?? s2?.volts];
    const by = s1?.by ?? s2?.by;
    const when = by ? ` when ${by} turns on` : '';
    const range = entry.limits?.supplyVolts;
    if (va !== undefined && vb !== undefined && range) {
      const v = Math.abs(va - vb);
      if (v > range.max) out.push({ severity: 'danger', code: 'RELAY_COIL_VOLTAGE', message: `The coil of ${ref} takes at most ${range.max} V, and this circuit gives it ${v} V${when}.`, refs: [ref] });
      else if (v > 0 && v < range.min) out.push({ severity: 'warning', code: 'RELAY_COIL_VOLTAGE', message: `The coil of ${ref} needs at least ${range.min} V to switch, and this circuit gives it ${v} V${when}.`, refs: [ref] });
    }
    if (!a || !b || a === b) return;
    const across = c.parts.some((part) => {
      if (part.kind !== 'diode' && part.kind !== 'zener') return false;
      const legs = [netOf(`${part.ref}.A`), netOf(`${part.ref}.K`)];
      return legs.includes(a) && legs.includes(b);
    });
    if (!across) {
      out.push({
        severity: 'warning',
        code: 'RELAY_NO_DIODE',
        message: `${ref} has no diode across its coil. When the coil turns off it gives a high voltage spike that can break the transistor or chip that drives it. Put a diode such as a 1N4148 across the coil, its stripe on the side towards plus.`,
        refs: [ref],
      });
    }
  }

  // Too much, too little or the wrong way round between a part's supply pins.
  function supplyCheck(ref: string, entry: CatalogEntry, v: number, what: string): void {
    const range = entry.limits?.supplyVolts;
    const most = entry.limits?.absoluteMaxSupplyVolts;
    if (range ? v > range.max : most !== undefined && v > most) {
      out.push({
        severity: most !== undefined && v > most ? 'danger' : 'warning',
        code: 'CHIP_OVERVOLTAGE',
        message: `${ref} (${entry.partNumber}) is rated for ${range ? `${range.min} to ${range.max}` : `at most ${most}`} V${what}, and this circuit gives it ${v} V.`,
        refs: [ref],
      });
    } else if (range && v < range.min) {
      out.push({ severity: 'warning', code: 'CHIP_UNDERVOLTAGE', message: `${ref} (${entry.partNumber}) needs at least ${range.min} V${what}, and this circuit gives it ${v} V.`, refs: [ref] });
    }
  }

  // A controller board makes its own 5 V and 3.3 V from USB. Its power pins must not meet another
  // supply, its ground has to be the circuit's ground, and VIN takes only what its regulator can.
  function boardChecks(ref: string, entry: CatalogEntry, pin: (name: string) => string): void {
    for (const p of entry.pins.filter((x) => x.volts !== undefined || x.type === 'ground')) {
      const own = p.volts ?? 0;
      const v = voltsOf(pin(p.name));
      if (v === undefined || v === own) continue;
      out.push({
        severity: 'danger',
        code: 'BOARD_POWER_SHORT',
        message: `${ref} pin ${p.name} gives ${own === 0 ? 'ground' : `${own} V`} itself, and here it is on ${v === 0 ? 'ground' : signed(v)}. That shorts the board's supply and can damage it.`,
        refs: [ref],
      });
    }
    // Two pins the board joins inside (its GND pins, A4 and SDA) are one wire, whatever is drawn.
    for (const p of entry.pins.filter((x) => x.joined)) {
      const [a, b] = [netOf(pin(p.name)), netOf(pin(p.joined!))];
      if (!a || !b || a === b) continue;
      out.push({
        severity: 'danger',
        code: 'BOARD_PINS_JOINED',
        message: `${ref} pins ${p.joined} and ${p.name} are joined inside the board, but here they go to two different wires. The board would join those wires.`,
        refs: [ref],
      });
    }
    // A pin the board itself uses, such as an ESP32's flash memory pins.
    for (const p of entry.pins.filter((x) => x.reserved && netOf(pin(x.name)))) {
      out.push({
        severity: 'danger',
        code: 'BOARD_RESERVED_PIN',
        message: `${ref} pin ${p.name} is wired to the board's flash memory. A wire to it can stop the board from running its program; use another pin.`,
        refs: [ref],
      });
    }
    // More than its signal pins take: 5 V on a pin of a 3.3 V board.
    const most = entry.limits?.pinMaxVolts;
    for (const p of most === undefined ? [] : entry.pins.filter((x) => x.type === 'input' || x.type === 'output' || x.type === 'input-output')) {
      const v = voltsOf(pin(p.name));
      if (v === undefined || v <= most!) continue;
      out.push({
        severity: 'danger',
        code: 'BOARD_PIN_VOLTAGE',
        message: `${ref} pin ${p.name} takes at most ${most} V, and here it is on ${signed(v)}. That can damage the board; its pins work at 3.3 V.`,
        refs: [ref],
      });
    }
    const grounds = entry.pins.filter((x) => x.type === 'ground');
    const wired = entry.pins.some((x) => x.type !== 'ground' && netOf(pin(x.name)));
    if (wired && !grounds.some((x) => voltsOf(pin(x.name)) === 0)) {
      out.push({ severity: 'warning', code: 'BOARD_NO_GROUND', message: `${ref} pin GND isn't joined to the circuit's ground. The board and the rest of the circuit need a ground in common.`, refs: [ref] });
    }
    // The pin that takes power in, without a voltage of its own: VIN, or a Pico's VSYS.
    const vin = entry.pins.find((x) => x.type === 'supply' && x.volts === undefined);
    const range = entry.limits?.supplyVolts;
    const v = vin && voltsOf(pin(vin.name));
    if (vin && range && v !== undefined && v !== 0 && (v < range.min || v > range.max)) {
      const five = v > 0 && v < range.min && entry.pins.some((x) => x.name === '5V');
      out.push({
        severity: 'warning',
        code: 'BOARD_VIN',
        message: `${ref} pin ${vin.name} takes ${range.min} to ${range.max} V, and this circuit gives it ${signed(v)}.${five ? ' A 5 V supply goes to the 5V pin instead.' : ''}`,
        refs: [ref],
      });
    }
  }

  function regulatorChecks(ref: string, entry: CatalogEntry, pin: (name: string) => string): void {
    const input = entry.pins.find((p) => p.type === 'supply' || p.type === 'negative-supply')!;
    const ground = entry.pins.find((p) => p.type === 'ground');
    const output = entry.pins.find((p) => p.type === 'output')!;
    if (!isFed(pin(input.name))) {
      out.push({ severity: 'warning', code: 'CHIP_UNPOWERED', message: `${ref} pin ${input.number} (${input.name}) isn't connected to the supply. Nothing comes out of it without that.`, refs: [ref] });
    }
    for (const p of entry.pins.filter((x) => x.type === 'ground' || x.type === 'terminal')) {
      if (!netOf(pin(p.name))) out.push({ severity: 'warning', code: 'PIN_OPEN', message: `${ref} pin ${p.number} (${p.name}) has no wire. Without it the voltage that comes out is wrong.`, refs: [ref] });
    }
    const net = netOf(pin(output.name));
    const supply = c.supplies.find((s) => s.net === net?.name);
    if (supply) {
      out.push({ severity: 'danger', code: 'SUPPLY_ON_OUTPUT', message: `${ref} pin ${output.number} (${output.name}) is an output, and ${supply.volts === 0 ? 'it goes straight to ground' : `the ${signed(supply.volts)} supply goes straight to it`}. Both can be damaged.`, refs: [ref] });
    }
    const [vin, vgnd] = [voltsOf(pin(input.name)), ground && voltsOf(pin(ground.name))];
    if (vin === undefined || vgnd === undefined) return;
    const v = input.type === 'negative-supply' ? vgnd - vin : vin - vgnd;
    if (v < 0) {
      out.push({ severity: 'danger', code: 'REGULATOR_REVERSED', message: `${ref} (${entry.partNumber}) is made for a ${input.type === 'negative-supply' ? 'negative' : 'positive'} voltage, and its input is on ${signed(vin)}. It will be damaged.`, refs: [ref] });
    } else supplyCheck(ref, entry, v, ' at its input');
  }

  for (const part of c.parts) {
    if (part.kind === 'zener' || part.kind === 'diode' || part.kind === 'photodiode') {
      const [va, vk] = [voltsOf(`${part.ref}.A`), voltsOf(`${part.ref}.K`)];
      // Backwards, a zener only conducts above its own voltage.
      const zener = part.kind === 'zener' ? zenerVolts(part.value) : undefined;
      const breaks = part.kind === 'zener' && va !== undefined && vk !== undefined && vk > va && (zener === undefined || zener < vk - va);
      if (va !== undefined && vk !== undefined && (va > vk || breaks)) {
        out.push({ severity: 'danger', code: 'ZENER_NO_RESISTOR', message: `${part.ref} goes straight across the supply. It needs a resistor in series or it will burn out.`, refs: [part.ref] });
      }
    }
    if (part.kind === 'inductor') {
      const [va, vb] = [voltsOf(`${part.ref}.1`), voltsOf(`${part.ref}.2`)];
      if (va !== undefined && vb !== undefined && va !== vb) {
        out.push({
          severity: 'danger',
          code: 'INDUCTOR_ACROSS_SUPPLY',
          message: `${part.ref} goes straight across the supply. For a steady current a coil is only a long wire, so it shorts the supply and gets hot. It needs something in series with it, such as a resistor.`,
          refs: [part.ref],
        });
      }
    }
    if (part.kind === 'led') {
      const a = `${part.ref}.A`;
      const k = `${part.ref}.K`;
      const va = voltsOf(a);
      const vk = voltsOf(k);
      const straight = va !== undefined && vk !== undefined && va > vk;
      if (straight) {
        out.push({
          severity: 'danger',
          code: 'LED_ACROSS_SUPPLY',
          message: `${part.ref} goes straight across the supply. It needs a resistor in series or it will burn out.`,
          refs: [part.ref],
        });
      } else if (!limited(a) && !limited(k)) {
        out.push({
          severity: 'warning',
          code: 'LED_NO_RESISTOR',
          message: `${part.ref} has no resistor in series with it to limit its current. Most LEDs need one.`,
          refs: [part.ref],
        });
      }
      // Followed out to the supply, its anode ends up lower than its cathode.
      const [up, down] = [reach(a), reach(k)];
      if (up && down && Math.max(...up) < Math.min(...down)) {
        out.push({
          severity: 'warning',
          code: 'LED_REVERSED',
          message: `${part.ref} looks the wrong way round: its anode (the longer leg) leads to ${signed(Math.max(...up))} and its cathode to ${signed(Math.min(...down))}. Built like this it won't light.`,
          refs: [part.ref],
        });
      } else if (up && down && !straight) {
        // The most it can get is less than its colour needs.
        const most = Math.round((Math.max(...up) - Math.min(...down)) * 100) / 100;
        const need = ledVolts(part.value);
        if (most <= need) {
          const colour = part.value?.trim() ? (/^(uv|ir)$/i.test(part.value.trim()) ? part.value.trim().toUpperCase() : part.value.trim().toLowerCase()) : '';
          out.push({
            severity: 'warning',
            code: 'LED_TOO_LITTLE_VOLTAGE',
            message: `${part.ref}${colour ? `, ${/^([aeio]|ul)/i.test(colour) ? 'an' : 'a'} ${colour} LED,` : ''} needs about ${need} V to light, and this circuit gives it ${most} V at most. It will stay dark or glow only faintly.`,
            refs: [part.ref],
          });
        }
      }
    }

    if (part.kind === 'resistor') {
      const [va, vb] = [voltsOf(`${part.ref}.1`), voltsOf(`${part.ref}.2`)];
      const ohms = parseValue(part.value ?? '');
      const watts = va !== undefined && vb !== undefined && ohms ? (va - vb) ** 2 / ohms : 0;
      if (watts > LAB_RESISTOR_WATTS) {
        out.push({
          severity: 'danger',
          code: 'RESISTOR_HOT',
          message: `${part.ref} goes straight across ${Math.abs(va! - vb!)} V and would turn ${Math.round(watts * 100) / 100} W into heat. A usual lab resistor takes ${LAB_RESISTOR_WATTS} W.`,
          refs: [part.ref],
        });
      }
    }

    if (part.kind === 'capacitor-polarized') {
      const vp = voltsOf(`${part.ref}.+`);
      const vm = voltsOf(`${part.ref}.-`);
      if (vp !== undefined && vm !== undefined && vp < vm) {
        out.push({
          severity: 'danger',
          code: 'CAP_REVERSED',
          message: `${part.ref} is the wrong way round: its plus leg is on the lower voltage. A reversed electrolytic can burst.`,
          refs: [part.ref],
        });
      } else {
        // Followed out to the supply through resistors, its plus leg ends up lower than its minus leg.
        const [up, down] = [reach(`${part.ref}.+`), reach(`${part.ref}.-`)];
        if (up && down && Math.max(...up) < Math.min(...down)) {
          out.push({
            severity: 'warning',
            code: 'CAP_REVERSED',
            message: `${part.ref} looks the wrong way round: its plus leg leads to ${signed(Math.max(...up))} and its minus leg to ${signed(Math.min(...down))}. A reversed electrolytic can burst.`,
            refs: [part.ref],
          });
        }
      }
    }

    if (part.kind === 'ic' && part.part) {
      const entry = catalog.entry(part.part);
      if (!entry) continue;
      const pin = (name: string) => `${part.ref}.${name}`;
      if (entry.family && entry.family !== 'sensor') {
        deviceChecks(part.ref, entry, pin);
        continue;
      }
      const supplies = entry.pins.filter((p) => p.type === 'supply');
      const grounds = entry.pins.filter((p) => p.type === 'ground' || p.type === 'negative-supply');
      for (const p of [...supplies, ...grounds]) {
        if (!isFed(pin(p.name))) {
          out.push({
            severity: 'warning',
            code: 'CHIP_UNPOWERED',
            message: `${part.ref} pin ${p.number} (${p.name}) isn't connected to ${p.type === 'ground' ? 'the ground' : p.type === 'negative-supply' ? 'the negative supply or ground' : 'the supply'}. The ${entry.family ?? 'chip'} won't work without it.`,
            refs: [part.ref],
          });
        }
      }
      const vTop = supplies.map((p) => voltsOf(pin(p.name))).find((v) => v !== undefined);
      const vBottom = grounds.map((p) => voltsOf(pin(p.name))).find((v) => v !== undefined);
      if (vTop !== undefined && vBottom !== undefined) supplyCheck(part.ref, entry, vTop - vBottom, '');
      // A gate or op-amp nothing is wired to is simply spare; only its used neighbours count.
      const named = new Set(c.terminals?.map((t) => t.pin));
      const inUse = (unit: number) => entry.pins.some((x) => x.unit === unit && (netOf(pin(x.name)) || named.has(pin(x.name))));
      for (const p of entry.pins.filter((x) => x.type === 'input' && !x.optional)) {
        if (p.unit !== undefined && !inUse(p.unit)) continue;
        if (!netOf(pin(p.name)) && !named.has(pin(p.name))) {
          out.push({
            severity: 'warning',
            code: 'INPUT_FLOATING',
            message: `${part.ref} pin ${p.number} (${p.name}) is an input with nothing connected. Floating inputs make chips behave randomly.`,
            refs: [part.ref],
          });
        }
      }
      // Legs that are no inputs but do nothing without a wire: an emitter, a compensation pin.
      const used = entry.pins.some((p) => p.type !== 'nc' && netOf(pin(p.name)));
      for (const p of entry.pins.filter((x) => x.type === 'terminal' && !x.optional)) {
        if (!used || netOf(pin(p.name)) || named.has(pin(p.name))) continue;
        out.push({ severity: 'warning', code: 'PIN_OPEN', message: `${part.ref} pin ${p.number} (${p.name}) has no wire. Check where it goes: the ${entry.partNumber} needs it.`, refs: [part.ref] });
      }
      // An output that only pulls down leaves its wire in the air when it is off.
      if (entry.openOutput) {
        for (const p of entry.pins.filter((x) => x.type === 'output')) {
          const net = netOf(pin(p.name));
          if (!net || voltsOf(pin(p.name)) !== undefined) continue;
          const others = net.pins.filter((x) => x !== pin(p.name));
          const onlyInputs = others.every((x) => {
            const other = c.parts.find((y) => y.ref === x.slice(0, x.indexOf('.')));
            const e = other?.part ? catalog.entry(other.part) : undefined;
            const t = e && !e.family ? e.pins.find((y) => y.name === x.slice(x.indexOf('.') + 1))?.type : undefined;
            return t === 'input' || t === 'output';
          });
          if (others.length && onlyInputs) {
            out.push({ severity: 'warning', code: 'PULLUP_MISSING', message: `${part.ref} pin ${p.number} (${p.name}) can only pull down. Its wire needs a resistor to the supply, or it never goes high.`, refs: [part.ref] });
          }
        }
      }
    }
  }
  return out;
}

// Would joining these two pins short one supply straight to another?
export function wouldShortSupplies(c: Circuit, a: string, b: string): boolean {
  const na = c.nets.find((n) => n.pins.includes(a))?.name;
  const nb = c.nets.find((n) => n.pins.includes(b))?.name;
  if (!na || !nb || na === nb) return false;
  const isSupply = (n: string) => c.supplies.some((s) => s.net === n);
  return isSupply(na) && isSupply(nb);
}
