// The colour Connect shows each wire in, worked out from the circuit alone, so that the build has the same ones, also
// from a link. A circuit of a student's own schematic has none: there the build picks them.

import { fromConnect } from '../../../core/src/called.ts';
import { isMotor, isStepper, labelOn } from '../../../core/src/catalog.ts';
import type { Catalog } from '../../../core/src/catalog.ts';
import type { Circuit, Net } from '../../../core/src/circuit.ts';
import { keptConnect } from '../work.ts';
import { colourOf, colourSignals, SIGNALS } from './bench.ts';

type Row = Parameters<typeof colourOf>[0];

// The colours of the tab's own Connect screen, by where each signal goes: a wire keeps its colour there, whatever came
// or went before it.
export function keptColours(): Map<string, string> {
  const { colours } = (keptConnect() ?? {}) as { colours?: unknown };
  return new Map(Array.isArray(colours) ? colours.filter((c): c is [string, string] => Array.isArray(c) && typeof c[0] === 'string' && SIGNALS.includes(c[1])) : []);
}

// By the name of the wire. `was`: colours that signals have already, by where they go.
export function wireColours(circuit: Circuit, catalog: Pick<Catalog, 'entry'>, was: ReadonlyMap<string, string> = new Map()): ReadonlyMap<string, string> | undefined {
  if (!fromConnect(circuit, catalog)) return undefined;
  const parts = new Map(circuit.parts.map((p) => [p.ref, { p, entry: p.kind === 'ic' && p.part ? catalog.entry(p.part) : undefined }]));
  const endsOf = (net: Net) => net.pins.map((pin) => {
    const ref = pin.slice(0, pin.indexOf('.'));
    const name = pin.slice(ref.length + 1);
    const { p, entry } = parts.get(ref) ?? {};
    return { pin, ref, name, p, entry, is: entry?.pins.find((x) => x.name === name)?.type };
  });
  // The other side of a resistor on the way to the board. The one that goes to ground is not on it.
  const past = (net: Net): Net[] => endsOf(net).filter((e) => e.p?.kind === 'resistor').flatMap((e) => circuit.nets.filter((n) => n !== net && n.name !== 'GND' && n.pins.some((x) => x.startsWith(`${e.ref}.`))));
  const nets = circuit.nets.map((net) => ({ net, ends: endsOf(net) }));

  // Each wire of a module as Connect's table has it, in the same order: by module, then as they were put in.
  const rows: { net: Net; row: Row }[][] = [];
  const found = new Map<Net, Row>();
  for (const { net, ends } of nets) {
    const is = ends.some((e) => e.is === 'ground' || (e.p?.kind === 'battery' && e.name === '-')) ? 'ground' : ends.some((e) => e.is === 'supply' || (e.p?.kind === 'battery' && e.name === '+')) ? 'supply' : ends.some((e) => e.entry && (isMotor(e.entry) || isStepper(e.entry))) ? 'motor' : undefined;
    if (is) found.set(net, { is, to: '', label: '' });
  }
  for (const [ref, { p, entry }] of parts) {
    if (!entry?.module) continue;
    const mine = nets.flatMap(({ net, ends }) => {
      const end = ends.find((e) => e.ref === ref);
      const pin = entry.pins.find((x) => x.name === end?.name);
      // To the board, or a servo's to its driver: that wire is the servo's.
      const to = [net, ...past(net)].flatMap(endsOf).find((e) => e.ref === 'U1')?.pin ?? (pin?.needs && ends.find((e) => e.ref !== ref && e.entry?.module)?.pin);
      if (!end || !to || found.has(net)) return [];
      return [{ net, row: { is: 'signal', to, label: labelOn(entry, end.name, p.labels) } satisfies Row }];
    });
    for (const { net, row } of mine) found.set(net, row);
    rows.push(mine);
  }
  const colours = new Map(was);
  colourSignals({ wires: rows.map((mine) => ({ rows: mine.map((x) => x.row) })) }, colours);
  const out = new Map([...found].map(([net, row]) => [net.name, colourOf(row, colours)]));
  for (const [net, row] of found) for (const other of row.is === 'signal' ? past(net) : []) if (!found.has(other)) out.set(other.name, out.get(net.name)!);
  // One that was made on Check has the colour used least.
  for (const { name } of circuit.nets.filter((n) => !out.has(n.name))) {
    const used = (c: string) => [...out.values()].filter((x) => x === c).length;
    out.set(name, SIGNALS.reduce((best, c) => (used(c) < used(best) ? c : best)));
  }
  return out;
}
