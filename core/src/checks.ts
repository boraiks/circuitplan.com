// Electrical sanity checks: not a simulator, just the mistakes that burn parts or leave a
// lab circuit dead, caught from the netlist and the verified catalog alone.
//
// danger:  likely to damage a part the moment power goes on
// warning: likely not to work, or worth a second look

import type { Circuit } from './circuit.ts';
import type { Catalog, CatalogEntry } from './catalog.ts';
import { parseValue } from './values.ts';

export interface CheckResult {
  severity: 'danger' | 'warning';
  code:
    | 'LED_NO_RESISTOR'
    | 'LED_ACROSS_SUPPLY'
    | 'CAP_REVERSED'
    | 'RESISTOR_HOT'
    | 'CHIP_UNPOWERED'
    | 'CHIP_OVERVOLTAGE'
    | 'CHIP_UNDERVOLTAGE'
    | 'INPUT_FLOATING'
    | 'BASE_NO_RESISTOR'
    | 'TRANSISTOR_UPSIDE_DOWN'
    | 'DISPLAY_NO_RESISTOR'
    | 'BUZZER_VOLTAGE'
    | 'ZENER_NO_RESISTOR';
  message: string;
  refs: string[];
}

// The size of resistor found in lab kits.
const LAB_RESISTOR_WATTS = 0.25;

export function electricalChecks(c: Circuit, catalog: Catalog): CheckResult[] {
  const out: CheckResult[] = [];
  const netOf = (pin: string) => c.nets.find((n) => n.pins.includes(pin));
  const voltsOf = (pin: string) => {
    const net = netOf(pin);
    return net ? c.supplies.find((s) => s.net === net.name)?.volts : undefined;
  };
  const hasResistor = (pin: string) => {
    const net = netOf(pin);
    if (!net) return false;
    return net.pins.some((p) => {
      const ref = p.split('.')[0];
      return c.parts.find((x) => x.ref === ref)?.kind === 'resistor';
    });
  };

  function deviceChecks(ref: string, entry: CatalogEntry, pin: (name: string) => string): void {
    if (entry.family === 'transistor') {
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
    }
    if (entry.family === 'display') {
      const shared = hasResistor(pin('COM')) || hasResistor(pin('COM2'));
      const bare = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'dp'].filter((s) => netOf(pin(s)) && !hasResistor(pin(s)));
      if (!shared && bare.length) {
        out.push({ severity: 'warning', code: 'DISPLAY_NO_RESISTOR', message: `${ref} has no resistor on segment ${bare.join(', ')}. Every segment needs one to limit the current.`, refs: [ref] });
      }
    }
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

  for (const part of c.parts) {
    if (part.kind === 'zener' || part.kind === 'diode') {
      const [va, vk] = [voltsOf(`${part.ref}.A`), voltsOf(`${part.ref}.K`)];
      if (va !== undefined && vk !== undefined && (part.kind === 'zener' ? va !== vk : va > vk)) {
        out.push({ severity: 'danger', code: 'ZENER_NO_RESISTOR', message: `${part.ref} goes straight across the supply. It needs a resistor in series or it will burn out.`, refs: [part.ref] });
      }
    }
    if (part.kind === 'led') {
      const a = `${part.ref}.A`;
      const k = `${part.ref}.K`;
      const va = voltsOf(a);
      const vk = voltsOf(k);
      if (va !== undefined && vk !== undefined && va > vk) {
        out.push({
          severity: 'danger',
          code: 'LED_ACROSS_SUPPLY',
          message: `${part.ref} goes straight across the supply. It needs a resistor in series or it will burn out.`,
          refs: [part.ref],
        });
      } else if (!hasResistor(a) && !hasResistor(k)) {
        out.push({
          severity: 'warning',
          code: 'LED_NO_RESISTOR',
          message: `${part.ref} has no resistor next to it. Most LEDs need one to limit the current.`,
          refs: [part.ref],
        });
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
      }
    }

    if (part.kind === 'ic' && part.part) {
      const entry = catalog.entry(part.part);
      if (!entry) continue;
      const pin = (name: string) => `${part.ref}.${name}`;
      if (entry.family) {
        deviceChecks(part.ref, entry, pin);
        continue;
      }
      const supplies = entry.pins.filter((p) => p.type === 'supply');
      const grounds = entry.pins.filter((p) => p.type === 'ground' || p.type === 'negative-supply');
      for (const p of [...supplies, ...grounds]) {
        if (voltsOf(pin(p.name)) === undefined) {
          out.push({
            severity: 'warning',
            code: 'CHIP_UNPOWERED',
            message: `${part.ref} pin ${p.number} (${p.name}) isn't connected to ${p.type === 'ground' ? 'the ground' : p.type === 'negative-supply' ? 'the negative supply or ground' : 'the supply'}. The chip won't work without it.`,
            refs: [part.ref],
          });
        }
      }
      const vTop = supplies.map((p) => voltsOf(pin(p.name))).find((v) => v !== undefined);
      const vBottom = grounds.map((p) => voltsOf(pin(p.name))).find((v) => v !== undefined);
      const range = entry.limits?.supplyVolts;
      if (vTop !== undefined && vBottom !== undefined && range) {
        const v = vTop - vBottom;
        const abs = entry.limits?.absoluteMaxSupplyVolts;
        if (v > range.max) {
          out.push({
            severity: abs !== undefined && v > abs ? 'danger' : 'warning',
            code: 'CHIP_OVERVOLTAGE',
            message: `${part.ref} (${entry.partNumber}) is rated for ${range.min} to ${range.max} V, and this circuit gives it ${v} V.`,
            refs: [part.ref],
          });
        } else if (v < range.min) {
          out.push({
            severity: 'warning',
            code: 'CHIP_UNDERVOLTAGE',
            message: `${part.ref} (${entry.partNumber}) needs at least ${range.min} V, and this circuit gives it ${v} V.`,
            refs: [part.ref],
          });
        }
      }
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
