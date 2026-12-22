// Which wire is ground, where the schematic marks none: everything on a breadboard is measured from
// it, so the student is asked, with the wires it most likely is. It is never chosen for them.

import { withBoardPower } from './boards.ts';
import type { Catalog } from './catalog.ts';
import type { Circuit, Net } from './circuit.ts';
import { netInWords } from './describe.ts';
import { supplyNamed } from './draw.ts';
import { connectSupply, nameWire } from './edit.ts';
import { few } from './naming.ts';
import { supplyIssues } from './validate.ts';

export interface GroundAsk {
  // A pin on each wire, and what is on the wire: "DC (-), C1 and 2 more".
  wires: { pin: string; words: string }[];
}

const MOST_WIRES = 3;

// A name with a minus or a plus at its end, as the ends of a source are marked: "-", "DC (-)", "IN +".
const endsIn = (sign: string) => new RegExp(`(?:^|[\\s(])${sign}\\)?$`);
const MINUS = endsIn('[-\\u2212]');
const PLUS = endsIn('\\+');

// How surely a wire is ground: by a name for 0 V, by a chip's ground pin or a battery's minus on it,
// then by a name with a minus or the minus leg of an electrolytic. Last a wire its plus leg is on. Of
// those alike, the one with the most legs, then the lowest drawn. Not a wire that has another voltage,
// or a name for one.
function likely(c: Circuit, catalog: Catalog, net: Net): number {
  const names = [net.name, ...(c.terminals ?? []).filter((t) => net.pins.includes(t.pin)).map((t) => t.name)];
  const said = names.map(supplyNamed);
  if (said.includes(0)) return 4;
  if (net.pins.length < 2 || said.some((v) => v === 'plus' || typeof v === 'number') || names.some((n) => PLUS.test(n)) || c.supplies.some((s) => s.net === net.name)) return -1;
  const ground = net.pins.some((pin) => {
    const part = c.parts.find((p) => p.ref === pin.slice(0, pin.indexOf('.')));
    if (part?.kind === 'battery') return pin.endsWith('.-');
    return (part?.part ? catalog.entry(part.part) : undefined)?.pins.some((p) => p.type === 'ground' && `${part!.ref}.${p.name}` === pin);
  });
  if (ground) return 3;
  const electrolytic = (leg: string) => net.pins.some((pin) => pin.endsWith(`.${leg}`) && c.parts.some((p) => p.kind === 'capacitor-polarized' && pin === `${p.ref}.${leg}`));
  if (names.some((n) => MINUS.test(n.trim()))) return 2;
  return electrolytic('+') ? 0 : electrolytic('-') ? 2 : 1;
}

// How far down its parts are drawn, on average.
function depth(c: Circuit, net: Net): number {
  const ys = net.pins.flatMap((pin) => c.layout?.parts[pin.slice(0, pin.indexOf('.'))]?.y ?? []);
  return ys.length ? ys.reduce((a, b) => a + b, 0) / ys.length : 0;
}

export function askGround(drawn: Circuit, catalog: Catalog): GroundAsk | undefined {
  if (!supplyIssues(drawn, catalog).some((i) => i.code === 'NO_GROUND') || withBoardPower(drawn, catalog).supplies.some((s) => s.volts === 0)) return undefined;
  const all = drawn.nets.filter((n) => n.pins.length).map((net) => ({ net, pin: net.pins[0], words: few(netInWords(drawn, catalog, net.name)), how: likely(drawn, catalog, net) }));
  if (!all.length) return undefined;
  // Two wires that read the same can't be told apart on a button: they are picked in the drawing.
  const wires = all.filter((w) => w.how >= 0 && all.every((x) => x === w || x.words !== w.words)).sort((a, b) => b.how - a.how || b.net.pins.length - a.net.pins.length || depth(drawn, b.net) - depth(drawn, a.net));
  return { wires: wires.slice(0, MOST_WIRES).map(({ pin, words }) => ({ pin, words })) };
}

// The wire at this pin is ground. A name that said so is no longer needed; others stay.
export function markGround(c: Circuit, pin: string): Circuit {
  const pins = c.nets.find((n) => n.pins.includes(pin))?.pins ?? [pin];
  const named = c.terminals?.some((t) => pins.includes(t.pin) && supplyNamed(t.name) === 0);
  return connectSupply(named ? nameWire(c, pin) : c, pin, 0);
}
