// Where the power pins of a chip go when the schematic doesn't draw them: only where there is
// exactly one thing they can mean.

import { pinSaid } from './catalog.ts';
import type { CatalogEntry, CatalogPin } from './catalog.ts';
import type { Supply } from './circuit.ts';
import { listed } from './naming.ts';

export interface PowerPlan {
  joins: { pin: CatalogPin; net: string }[];
  // A supply that has to be added: a 5 V logic chip needs 5 V, drawn or not.
  added?: Supply;
  // "pin 8 (VCC) goes to +5 V and pin 4 (GND) to ground"
  how: string;
}

// A chip that runs on nothing but 5 V, as 74LS logic does.
export const fiveVoltOnly = (entry: CatalogEntry): boolean => {
  const range = entry.limits?.supplyVolts;
  return !!range && (range.min ?? 0) >= 4.5 && range.max <= 5.5;
};

export function powerFor(entry: CatalogEntry, wired: (pin: CatalogPin) => boolean, supplies: Supply[], ground: string): PowerPlan {
  const known = [...supplies];
  const range = entry.limits?.supplyVolts;
  const top = entry.pins.find((p) => p.type === 'supply');
  const grounds = entry.pins.filter((p) => p.type === 'ground');
  const minus = entry.pins.find((p) => p.type === 'negative-supply');
  const plan: PowerPlan = { joins: [], how: '' };
  const said: string[] = [];

  let volts: number | undefined;
  if (top && !wired(top)) {
    const above = known.filter((s) => s.volts > 0);
    const fit = above.length === 1 ? above : above.filter((s) => range && s.volts >= (range.min ?? 0) && s.volts <= range.max);
    let use = fit.length === 1 ? fit[0] : undefined;
    if (!use && above.length === 0 && fiveVoltOnly(entry)) {
      use = { net: 'VCC', volts: 5 };
      plan.added = use;
      known.push(use);
    }
    if (use) {
      plan.joins.push({ pin: top, net: use.net });
      volts = use.volts;
      said.push(`${pinSaid(entry, top)} goes to +${use.volts} V`);
    }
  }
  const toGround = (pin: CatalogPin) => {
    plan.joins.push({ pin, net: known.find((s) => s.volts === 0)?.net ?? ground });
    said.push(`${pinSaid(entry, pin)} ${said.length ? '' : 'goes '}to ground`);
  };
  for (const pin of grounds) if (!wired(pin)) toGround(pin);
  if (minus && !wired(minus)) {
    const below = known.filter((s) => s.volts < 0);
    if (below.length === 1) {
      plan.joins.push({ pin: minus, net: below[0].net });
      said.push(`${pinSaid(entry, minus)} ${said.length ? '' : 'goes '}to ${below[0].volts} V`);
    } else if (grounds.length === 0 && below.length === 0 && volts !== undefined && range && volts >= (range.min ?? 0)) toGround(minus);
  }
  plan.how = listed(said);
  return plan;
}
