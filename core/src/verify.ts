// Independent check of a placement against its circuit.
//
// This file re-derives everything from the board's physics: which holes are joined by
// strips, rails and jumpers, where each chip pin must sit, how far each part's legs can
// reach. It does not trust the placer. If it finds nothing, the board built exactly as
// placed is electrically the circuit that was confirmed on the Check screen. A board beside the
// breadboard counts too: its sockets are where its maker's drawing has them, and pins it joins
// inside are one node.

import { socketOf } from './beside.ts';
import { boardFed, withBoardPower } from './boards.ts';
import { GENERIC_PINS } from './circuit.ts';
import type { Circuit } from './circuit.ts';
import type { Catalog } from './catalog.ts';
import { bodyOf, coveredHoles, isBeside, pinHole } from './packages.ts';
import { MOUNTS } from './mounting.ts';
import { footprintGap, partFootprint } from './bodies.ts';
import { halfOf, holeDistance, holeName, holesBetween, inBounds, pointKey } from './board.ts';
import type { Point } from './board.ts';
import type { Placement } from './place.ts';

export type PlacementIssueCode =
  | 'OUT_OF_BOUNDS'
  | 'HOLE_TAKEN'
  | 'COVERED_HOLE'
  | 'BODIES_OVERLAP'
  | 'BODIES_COLLIDE'
  | 'BAD_SPAN'
  | 'BAD_ORIENTATION'
  | 'SAME_STRIP'
  | 'WRONG_PINS'
  | 'IC_PIN_MISPLACED'
  | 'PART_MISSING'
  | 'PART_DUPLICATED'
  | 'NET_SPLIT'
  | 'SHORT'
  | 'UNEXPECTED_CONNECTION'
  | 'RAIL_MISMATCH'
  | 'NOT_FED';

export interface PlacementIssue {
  code: PlacementIssueCode;
  message: string;
}

class UnionFind {
  parent = new Map<string, string>();
  find(x: string): string {
    if (!this.parent.has(x)) this.parent.set(x, x);
    let root = x;
    while (this.parent.get(root) !== root) root = this.parent.get(root)!;
    let cur = x;
    while (cur !== root) {
      const next = this.parent.get(cur)!;
      this.parent.set(cur, root);
      cur = next;
    }
    return root;
  }
  union(a: string, b: string): void {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) this.parent.set(ra, rb);
  }
}

// The electrical node a point belongs to: a strip of five holes, a whole rail, or a socket.
const nodeOf = (p: Point): string => (p.kind === 'hole' ? `strip:${halfOf(p.row)}:${p.col}` : p.kind === 'rail' ? `rail:${p.rail}` : `socket:${p.ref}.${p.pin}`);

export function verifyPlacement(drawn: Circuit, catalog: Catalog, placement: Placement): PlacementIssue[] {
  // A wire joined to a controller board's 5 V or ground pin is a supply, drawn as one or not.
  const circuit = withBoardPower(drawn, catalog);
  const issues: PlacementIssue[] = [];
  const add = (code: PlacementIssueCode, message: string) => issues.push({ code, message });
  const board = placement.board;

  // Every inserted lead, wire end and chip pin, with a label for messages.
  const inserted: { point: Point; label: string }[] = [];
  const pinPoint = new Map<string, Point>();
  // Pins joined inside their part, as nodes, and by name: they touch whatever the circuit says.
  const joins: [string, string][] = [];
  const joinedNames = new Set<string>();

  // Parts present exactly once.
  const placedRefs = [...placement.ics.map((i) => i.ref), ...placement.beside.map((b) => b.ref), ...placement.parts.map((p) => p.ref)];
  for (const part of circuit.parts) {
    const n = placedRefs.filter((r) => r === part.ref).length;
    if (n === 0) add('PART_MISSING', `${part.ref} is not on the board.`);
    if (n > 1) add('PART_DUPLICATED', `${part.ref} is on the board ${n} times.`);
  }
  for (const ref of placedRefs) {
    if (!circuit.parts.some((p) => p.ref === ref)) add('PART_DUPLICATED', `${ref} is on the board but not in the circuit.`);
  }

  // The catalog, not the placement, says which package a part is in.
  const packageOf = (ic: Placement['ics'][number]) => catalog.entry(ic.part)?.package ?? ic.package;

  // Chips: every pin exactly where the datasheet top view says, notch to the left. The same
  // for the other parts with fixed feet.
  for (const ic of placement.ics) {
    const entry = catalog.entry(ic.part);
    if (!entry) {
      add('WRONG_PINS', `${ic.ref} (${ic.part}) is not a usable catalog part.`);
      continue;
    }
    if (isBeside(entry.package.type)) {
      add('WRONG_PINS', `${ic.ref} (${ic.part}) doesn't fit on the breadboard: it goes beside it.`);
      continue;
    }
    const count = entry.package.pins;
    if (ic.pins.length !== count || new Set(ic.pins.map((p) => p.number)).size !== count) {
      add('WRONG_PINS', `${ic.ref} should have ${count} distinct pins on the board.`);
    }
    for (const p of ic.pins) {
      const cat = entry.pins.find((c) => c.number === p.number);
      if (!cat || cat.name !== p.name) {
        add('WRONG_PINS', `${ic.ref} pin ${p.number} is labelled ${p.name}, the catalog says ${cat?.name ?? 'nothing'}.`);
        continue;
      }
      const expected = pinHole(entry.package, p.number, ic.startCol);
      if (p.hole.col !== expected.col || p.hole.row !== expected.row) {
        add('IC_PIN_MISPLACED', `${ic.ref} pin ${p.number} (${p.name}) is at ${holeName(p.hole)}, it must be at ${expected.row}${expected.col}.`);
      }
      inserted.push({ point: p.hole, label: `${ic.ref} pin ${p.number}` });
      pinPoint.set(`${ic.ref}.${p.name}`, p.hole);
      if (cat.joined) {
        const other = entry.pins.find((c) => c.name === cat.joined)!;
        joins.push([nodeOf(expected), nodeOf(pinHole(entry.package, other.number, ic.startCol))]);
        joinedNames.add(`${ic.ref}.${cat.name}`).add(`${ic.ref}.${cat.joined}`);
      }
    }
  }

  // A board beside the breadboard: every socket where the drawing of the board has it. Pins it
  // joins inside are one node.
  const sockets = new Map<string, Point>();
  for (const b of placement.beside) {
    const entry = catalog.entry(b.part);
    if (!entry || !isBeside(entry.package.type)) {
      add('WRONG_PINS', `${b.ref} (${b.part}) is not a board that goes beside the breadboard.`);
      continue;
    }
    const type = entry.package.type;
    if (b.pins.length !== entry.package.pins || new Set(b.pins.map((p) => p.number)).size !== entry.package.pins) {
      add('WRONG_PINS', `${b.ref} should have ${entry.package.pins} distinct pins.`);
    }
    for (const p of b.pins) {
      const cat = entry.pins.find((c) => c.number === p.number);
      if (!cat || cat.name !== p.name) {
        add('WRONG_PINS', `${b.ref} pin ${p.number} is labelled ${p.name}, the catalog says ${cat?.name ?? 'nothing'}.`);
        continue;
      }
      const expected = socketOf(type, b.ref, cat);
      const at = p.socket;
      if (at.kind !== 'socket' || at.ref !== b.ref || at.pin !== cat.name || at.col !== expected.col || at.y !== expected.y) {
        add('IC_PIN_MISPLACED', `${b.ref} pin ${p.number} (${p.name}) is drawn in the wrong place.`);
      }
      sockets.set(nodeOf(expected), expected);
      pinPoint.set(`${b.ref}.${p.name}`, expected);
      if (cat.joined) {
        joins.push([nodeOf(expected), nodeOf(socketOf(type, b.ref, entry.pins.find((c) => c.name === cat.joined)!))]);
        joinedNames.add(`${b.ref}.${cat.name}`).add(`${b.ref}.${cat.joined}`);
      }
    }
  }

  // Two-legged parts: right pins, reachable span, straight if they lie flat.
  const coveredBy = new Map<string, string>();
  for (const part of placement.parts) {
    const source = circuit.parts.find((p) => p.ref === part.ref);
    const mount = source ? MOUNTS[source.kind] : undefined;
    const expectedPins = source ? GENERIC_PINS[source.kind] : undefined;
    if (!source || !mount || !expectedPins) {
      add('WRONG_PINS', `${part.ref} can't be checked: unknown part kind.`);
      continue;
    }
    const legPins = part.legs.map((l) => l.pin).sort();
    if (legPins.join() !== [...expectedPins].sort().join()) {
      add('WRONG_PINS', `${part.ref} legs are ${legPins.join(', ')}, expected ${expectedPins.join(', ')}.`);
      continue;
    }
    const [a, b] = part.legs.map((l) => l.hole);
    const span = holeDistance(a, b);
    if (!mount.spans.includes(span)) {
      add('BAD_SPAN', `${part.ref} legs are ${span.toFixed(1)} holes apart; allowed: ${mount.spans.join(', ')}.`);
    }
    if (halfOf(a.row) === halfOf(b.row) && a.col === b.col) {
      add('SAME_STRIP', `Both legs of ${part.ref} are in the same strip, which shorts it.`);
    }
    if (mount.style === 'axial') {
      const between = holesBetween(a, b);
      if (!between) {
        add('BAD_ORIENTATION', `${part.ref} lies flat, so its legs must share a row or a column.`);
      } else {
        for (const h of between) {
          const key = pointKey(h);
          const other = coveredBy.get(key);
          if (other) add('BODIES_OVERLAP', `${part.ref} and ${other} both lie over ${holeName(h)}.`);
          coveredBy.set(key, part.ref);
        }
      }
    }
    for (const leg of part.legs) {
      inserted.push({ point: leg.hole, label: `${part.ref}.${leg.pin}` });
      pinPoint.set(`${part.ref}.${leg.pin}`, leg.hole);
    }
  }

  // Bodies seen from above: no two parts may occupy the same space.
  const bodies = [
    ...placement.ics.map((ic) => ({ ref: ic.ref, fp: bodyOf(packageOf(ic), ic.startCol) })),
    ...placement.parts.flatMap((p) => {
      const fp = p.legs.length === 2 ? partFootprint(p.kind, p.legs[0].hole, p.legs[1].hole) : undefined;
      return fp ? [{ ref: p.ref, fp }] : [];
    }),
  ];
  for (let i = 0; i < bodies.length; i++) {
    for (let k = i + 1; k < bodies.length; k++) {
      if (footprintGap(bodies[i].fp, bodies[k].fp) < 0) {
        add('BODIES_COLLIDE', `${bodies[i].ref} and ${bodies[k].ref} would sit inside each other.`);
      }
    }
  }

  for (const ic of placement.ics) for (const h of coveredHoles(packageOf(ic), ic.startCol)) coveredBy.set(pointKey(h), ic.ref);
  // A wire's end goes into a hole, or into a socket of a board beside the breadboard: one that
  // is there, and with no other wire in it.
  const plugged = new Map<string, string>();
  for (const j of placement.jumpers) {
    for (const end of [j.from, j.to]) {
      if (end.kind !== 'socket') {
        inserted.push({ point: end, label: `jumper ${j.id}` });
        continue;
      }
      const node = nodeOf(end);
      const real = sockets.get(node);
      if (!real || real.kind !== 'socket' || real.col !== end.col || real.y !== end.y) add('OUT_OF_BOUNDS', `jumper ${j.id} goes to ${end.ref} ${end.pin}, which is no socket of a board beside the breadboard.`);
      const prev = plugged.get(node);
      if (prev) add('HOLE_TAKEN', `jumper ${j.id} and ${prev} both go into ${end.ref} ${end.pin}.`);
      plugged.set(node, `jumper ${j.id}`);
    }
  }

  // Physical: on the board, one thing per hole, nothing pushed in under a lying part.
  const taken = new Map<string, string>();
  for (const { point, label } of inserted) {
    const key = pointKey(point);
    if (!inBounds(board, point)) add('OUT_OF_BOUNDS', `${label} is off the board at ${key}.`);
    const prev = taken.get(key);
    if (prev) add('HOLE_TAKEN', `${label} and ${prev} share ${key}.`);
    taken.set(key, label);
    const under = coveredBy.get(key);
    if (under) add('COVERED_HOLE', `${label} goes into ${key}, under ${under}.`);
  }

  // Supply leads must clip onto rails that carry their net.
  for (const lead of placement.supplies) {
    if (placement.rails[lead.rail] !== lead.net) {
      add('RAIL_MISMATCH', `Supply ${lead.net} clips onto ${lead.rail}, which carries ${placement.rails[lead.rail] ?? 'nothing'}.`);
    }
  }
  // A supply a controller board gives comes out of the board's own pin: nothing clips onto a rail,
  // so the pin's wires have to reach every other pin of the net, and the net check below sees
  // to that. Every other supply needs a lead of the bench supply.
  const fedBy = boardFed(circuit, catalog);
  for (const lead of placement.supplies) {
    if (lead.by && fedBy.get(lead.net) !== lead.by) add('NOT_FED', `${lead.by} is said to give ${lead.net}, but no pin of it gives that.`);
    // The bench supply's ground and the board's ground are one, as they must be.
    if (!lead.by && lead.volts !== 0 && fedBy.has(lead.net)) add('NOT_FED', `${lead.net} comes from ${fedBy.get(lead.net)}, and the bench supply is clipped onto it as well.`);
  }
  for (const s of circuit.supplies) {
    if (!fedBy.has(s.net) && !placement.supplies.some((l) => l.net === s.net && !l.by)) add('NOT_FED', `Nothing gives ${s.net} its ${s.volts} V.`);
  }

  // Electrical: strips and rails are nodes; jumpers and supply leads join them.
  const uf = new UnionFind();
  for (const j of placement.jumpers) uf.union(nodeOf(j.from), nodeOf(j.to));
  for (const [a, b] of joins) uf.union(a, b);
  for (const lead of placement.supplies) if (!lead.by) uf.union(`supply:${lead.net}`, nodeOf({ kind: 'rail', rail: lead.rail, col: 1 }));

  const netRoot = new Map<string, string>();
  for (const net of circuit.nets) {
    const nodes = net.pins.filter((p) => pinPoint.has(p)).map((p) => nodeOf(pinPoint.get(p)!));
    if (circuit.supplies.some((s) => s.net === net.name) && !fedBy.has(net.name)) nodes.push(`supply:${net.name}`);
    if (nodes.length === 0) continue;
    const roots = new Set(nodes.map((n) => uf.find(n)));
    if (roots.size > 1) add('NET_SPLIT', `Net ${net.name} is not fully connected on the board.`);
    netRoot.set(net.name, uf.find(nodes[0]));
  }

  const byRoot = new Map<string, string[]>();
  for (const [net, root] of netRoot) byRoot.set(root, [...(byRoot.get(root) ?? []), net]);
  for (const nets of byRoot.values()) {
    if (nets.length > 1) add('SHORT', `Nets ${nets.join(' and ')} are connected to each other on the board.`);
  }

  // Pins the circuit leaves unconnected must stay that way, also from each other.
  const connectedPins = new Set(circuit.nets.flatMap((n) => n.pins));
  const roots = new Set(netRoot.values());
  const loose = new Map<string, string>();
  for (const [name, point] of pinPoint) {
    if (connectedPins.has(name) || joinedNames.has(name)) continue;
    const root = uf.find(nodeOf(point));
    if (roots.has(root)) add('UNEXPECTED_CONNECTION', `${name} should be unconnected but is wired to a net.`);
    const other = loose.get(root);
    if (other) add('UNEXPECTED_CONNECTION', `${name} and ${other} should be unconnected but touch each other.`);
    loose.set(root, name);
  }

  return issues;
}
