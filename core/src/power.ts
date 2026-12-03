// Where the power pins of a chip go when the schematic doesn't draw them: only where there is
// exactly one thing they can mean.

import type { CatalogEntry, CatalogPin } from './catalog.ts';
import type { Supply } from './circuit.ts';

export interface PowerPlan {
  joins: { pin: CatalogPin; net: string }[];
  // A supply that has to be added: a 5 V logic chip needs 5 V, drawn or not.
  added?: Supply;
  // "pin 8 (VCC) goes to +5 V and pin 4 (GND) to ground"
  how: string;
}

export function powerFor(entry: CatalogEntry, wired: (pin: CatalogPin) => boolean, supplies: Supply[], ground: string): PowerPlan {
  const known = [...supplies];
  const range = entry.limits?.supplyVolts;
  const top = entry.pins.find((p) => p.type === 'supply');
  const bottom = entry.pins.find((p) => p.type === 'ground' || p.type === 'negative-supply');
  const plan: PowerPlan = { joins: [], how: '' };
  const said: string[] = [];

  let volts: number | undefined;
  if (top && !wired(top)) {
    const above = known.filter((s) => s.volts > 0);
    const fit = above.length === 1 ? above : above.filter((s) => range && s.volts >= range.min && s.volts <= range.max);
    let use = fit.length === 1 ? fit[0] : undefined;
    if (!use && above.length === 0 && range && range.min >= 4.5 && range.max <= 5.5) {
      use = { net: 'VCC', volts: 5 };
      plan.added = use;
      known.push(use);
    }
    if (use) {
      plan.joins.push({ pin: top, net: use.net });
      volts = use.volts;
      said.push(`pin ${top.number} (${top.name}) goes to +${use.volts} V`);
    }
  }
  if (bottom && !wired(bottom)) {
    const below = known.filter((s) => s.volts < 0);
    if (bottom.type === 'negative-supply' && below.length === 1) {
      plan.joins.push({ pin: bottom, net: below[0].net });
      said.push(`pin ${bottom.number} (${bottom.name}) to ${below[0].volts} V`);
    } else if (bottom.type === 'ground' || (below.length === 0 && volts !== undefined && range && volts >= range.min)) {
      plan.joins.push({ pin: bottom, net: known.find((s) => s.volts === 0)?.net ?? ground });
      said.push(`pin ${bottom.number} (${bottom.name}) to ground`);
    }
  }
  plan.how = said.join(' and ');
  return plan;
}
