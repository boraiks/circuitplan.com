// Electrical sanity checks: not a simulator, just the mistakes that burn parts or leave a
// lab circuit dead, caught from the netlist and the verified catalog alone.
//
// danger:  likely to damage a part the moment power goes on
// warning: likely not to work, or worth a second look

import type { Circuit } from './circuit.ts';
import type { Catalog } from './catalog.ts';

export interface CheckResult {
  severity: 'danger' | 'warning';
  code:
    | 'LED_NO_RESISTOR'
    | 'LED_ACROSS_SUPPLY'
    | 'CAP_REVERSED'
    | 'CHIP_UNPOWERED'
    | 'CHIP_OVERVOLTAGE'
    | 'CHIP_UNDERVOLTAGE'
    | 'INPUT_FLOATING';
  message: string;
  refs: string[];
}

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

  for (const part of c.parts) {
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
      const inUse = (unit: number) => entry.pins.some((x) => x.unit === unit && netOf(pin(x.name)));
      for (const p of entry.pins.filter((x) => x.type === 'input' && !x.optional)) {
        if (p.unit !== undefined && !inUse(p.unit)) continue;
        if (!netOf(pin(p.name))) {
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
