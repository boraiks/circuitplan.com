// A wire drawn from one pin to another, on the drawing. Where that is a plug to its socket, or a servo to a
// servo driver, the whole plug goes with it: it can't go in by one wire.

import type { Catalog, CatalogEntry } from './catalog.ts';
import type { Circuit } from './circuit.ts';
import { partsWithEnds, servoPlug } from './direct.ts';
import { connectPins } from './edit.ts';

export function joinPins(c: Circuit, catalog: Catalog, a: string, b: string): Circuit {
  const modules = partsWithEnds(c, catalog);
  const at = (pin: string) => {
    const dot = pin.indexOf('.');
    const [ref, name] = [pin.slice(0, dot), pin.slice(dot + 1)];
    const entry = modules.get(ref);
    return { ref, entry, pin: entry?.pins.find((p) => p.name === name) };
  };
  const wired = (pin: string) => c.nets.some((n) => n.pins.includes(pin));
  const all = (pairs: [string, string][]) => pairs.reduce((x, [p, q]) => connectPins(x, p, q), c);
  for (const [from, to] of [[at(a), at(b)], [at(b), at(a)]]) {
    if (!from.pin || !to.pin) continue;
    const contacts = (x: { ref: string; entry?: CatalogEntry }, end: string) => x.entry!.pins.filter((p) => p.end === end);
    if (from.pin.end === 'plug' && to.pin.end === 'socket' && from.entry!.module!.fits === to.entry!.module!.fits) {
      const pairs = contacts(from, 'plug').flatMap((p): [string, string][] => contacts(to, 'socket').filter((q) => q.slot === p.slot).map((q) => [`${from.ref}.${p.name}`, `${to.ref}.${q.name}`]));
      // Not where one of them has a wire already: that is left as it is.
      if (!pairs.flat().some(wired)) return all(pairs);
    }
    const plug = servoPlug(from.entry!);
    if (plug && from.pin.name === plug.signal && to.pin.end === 'column') {
      const { supply, ground } = to.entry!.module!.columns!;
      const rest: [string, string][] = [[`${from.ref}.${plug.plus}`, `${to.ref}.${supply}`], [`${from.ref}.${plug.ground}`, `${to.ref}.${ground}`]];
      return all([[a, b], ...rest.filter(([p]) => !wired(p))]);
    }
  }
  return connectPins(c, a, b);
}
