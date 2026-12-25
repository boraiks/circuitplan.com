// Independent check of a placement against its circuit.
//
// This file re-derives everything from the board's physics: which holes are joined by
// strips, rails and jumpers, where each chip pin must sit, how far each part's legs can
// reach. It does not trust the placer. If it finds nothing, the board built exactly as
// placed is electrically the circuit that was confirmed on the Check screen. A board beside the
// breadboard counts too: its sockets are where its maker's drawing has them, and pins it joins
// inside are one node. So does a module: clear of the breadboard and of everything else on the table,
// each of its pins by the label printed at it. What goes straight from one part to another, a bare wire into a
// screw terminal or a plug into its socket, joins those two, and nothing else goes there.

import { boardLies, boxOf, markOf, rowOf, socketIn } from './beside.ts';
import { GENERIC_PINS } from './circuit.ts';
import type { Circuit } from './circuit.ts';
import { labelOn, labelsPicked } from './catalog.ts';
import type { Catalog, CatalogPin } from './catalog.ts';
import { bodyOf, coveredHoles, isBeside, pinHole } from './packages.ts';
import type { BesidePack } from './packages.ts';
import { MOUNTS } from './mounting.ts';
import { footprintGap, lineCrosses, partFootprint } from './bodies.ts';
import { ALL_ROWS, BOARD_EDGE, boardEnds, flatLine, halfOf, hole, holeDistance, holeName, holesBetween, inBounds, isRailHoleColumn, pointKey, RAILS, RAIL_BREAK, railEnd, railHole, railSide, rowY } from './board.ts';
import type { Corner, Point, RailName } from './board.ts';
import { askJumpers } from './ask-jumpers.ts';
import { besideEntry, onTable } from './table.ts';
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
  | 'NOT_FED'
  | 'WRONG_END'
  | 'FLAT_WIRE';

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

export function verifyPlacement(drawn: Circuit, catalog: Catalog, placement: Placement): PlacementIssue[] {
  // A wire joined to a controller board's 5 V or ground pin is a supply, drawn as one or not.
  // A battery in its holder beside the breadboard is a part of it.
  const { circuit, fed: fedBy, places } = onTable(drawn, catalog);
  const issues: PlacementIssue[] = [];
  const add = (code: PlacementIssueCode, message: string) => issues.push({ code, message });
  const board = placement.board;
  // The electrical node a point belongs to: a strip of five holes, a rail, or a socket. Each half of
  // a rail is a node of its own, as on the boards whose rails stop in the middle: what is right
  // there is right on a board whose rails run on.
  const nodeOf = (p: Point): string =>
    p.kind === 'hole' ? `strip:${halfOf(p.row)}:${p.col}` : p.kind === 'rail' ? `rail:${p.rail}:${railSide(board, p.col)}` : `socket:${p.ref}.${p.pin}${p.row ? ` ${p.row}` : ''}`;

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
  // What each of those pins is, where it is no pin of a header, and which contact of a socket or a plug.
  const pinAt = new Map<string, CatalogPin & { fits?: string }>();
  const ends = boardEnds(board);
  const lying = [{ ref: 'the breadboard', box: { minX: ends.left, maxX: ends.right, minZ: BOARD_EDGE.top, maxZ: BOARD_EDGE.bottom } }];
  for (const b of placement.beside) {
    const part = circuit.parts.find((p) => p.ref === b.ref);
    const labels = part?.labels;
    const entry = besideEntry(part, catalog, places);
    if (!entry || entry.id !== b.part || !isBeside(entry.package.type)) {
      add('WRONG_PINS', `${b.ref} (${b.part}) is not a board that goes beside the breadboard.`);
      continue;
    }
    const pack = entry.package as BesidePack;
    if (entry.module && !labelsPicked(entry, labels)) add('WRONG_PINS', `${b.ref} is laid out, but which labels are on its board is not known.`);
    const box = boxOf(pack, b.lies);
    for (const o of lying) if (box.minX < o.box.maxX && box.maxX > o.box.minX && box.minZ < o.box.maxZ && box.maxZ > o.box.minZ) add('BODIES_COLLIDE', `${b.ref} would lie on ${o.ref}.`);
    lying.push({ ref: b.ref, box });
    // A microcontroller board has one place; a module any that is clear, its pins towards the breadboard.
    const lies = pack.type === 'MODULE' ? b.lies : boardLies(pack.type);
    if (pack.type === 'MODULE' && (b.lies.side === 'above' ? box.maxZ > BOARD_EDGE.top : b.lies.side !== 'below' || box.minZ < BOARD_EDGE.bottom)) add('BODIES_COLLIDE', `${b.ref} is not ${b.lies.side} the breadboard.`);
    const at = (p: CatalogPin) => socketIn(pack, lies, b.ref, { number: p.number, name: p.name, mark: pack.type === 'MODULE' ? labelOn(entry, p.name, labels) : markOf(pack.type, p) });
    if (b.pins.length !== entry.package.pins || new Set(b.pins.map((p) => p.number)).size !== entry.package.pins) {
      add('WRONG_PINS', `${b.ref} should have ${entry.package.pins} distinct pins.`);
    }
    for (const p of b.pins) {
      const cat = entry.pins.find((c) => c.number === p.number);
      if (!cat || cat.name !== p.name) {
        add('WRONG_PINS', `${b.ref} pin ${p.number} is labelled ${p.name}, the catalog says ${cat?.name ?? 'nothing'}.`);
        continue;
      }
      const expected = at(cat);
      const is = p.socket;
      if (is.kind !== 'socket' || is.ref !== b.ref || is.pin !== cat.name || is.col !== expected.col || is.y !== expected.y) {
        add('IC_PIN_MISPLACED', `${b.ref} pin ${p.number} (${p.name}) is drawn in the wrong place.`);
      }
      if (is.mark !== expected.mark) add('WRONG_PINS', `${b.ref} pin ${p.name} is said to be marked ${is.mark}, its board prints ${expected.mark}.`);
      sockets.set(nodeOf(expected), expected);
      pinAt.set(nodeOf(expected), { ...cat, fits: entry.module?.fits });
      // The two other pins of a column, which the board joins to its supply and its ground.
      for (const [row, to] of cat.end === 'column' ? ([[1, entry.module!.columns!.supply], [2, entry.module!.columns!.ground]] as const) : []) {
        const more = rowOf(expected, pack, lies, row);
        sockets.set(nodeOf(more), more);
        pinAt.set(nodeOf(more), cat);
        joins.push([nodeOf(more), nodeOf(at(entry.pins.find((c) => c.name === to)!))]);
      }
      pinPoint.set(`${b.ref}.${p.name}`, expected);
      if (cat.joined) {
        joins.push([nodeOf(expected), nodeOf(at(entry.pins.find((c) => c.name === cat.joined)!))]);
        joinedNames.add(`${b.ref}.${cat.name}`).add(`${b.ref}.${cat.joined}`);
      }
    }
  }

  for (const ask of askJumpers(drawn, catalog)) add('WRONG_PINS', `Where the ${ask.printed} jumper on ${ask.ref} is, is not known.`);

  // Two-legged parts: right pins, reachable span, straight if they lie flat.
  const coveredBy = new Map<string, string>();
  // Parts lying flat, and which way: along a row ('h') or across the channel ('v').
  const lyingAxis = new Map<string, 'h' | 'v'>();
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
        lyingAxis.set(part.ref, a.row === b.row ? 'h' : 'v');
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
      const is = pinAt.get(node)?.end;
      if (is === 'socket' || is === 'plug') add('WRONG_END', `jumper ${j.id} goes to ${end.ref} ${end.pin}, a contact of a ${is}, which goes in as a whole.`);
      if (is === 'column') add('WRONG_END', `jumper ${j.id} goes to ${end.ref} ${end.pin}, which the plug of a servo goes onto as a whole.`);
      if (pinAt.get(node)?.leave) add('WRONG_END', `jumper ${j.id} goes to ${end.ref} ${end.pin}, which is never wired.`);
      if ((is === 'bare') !== !!j.own) add('WRONG_END', `${j.id} is ${j.own ? "said to be the part's own wire, and is not" : 'a jumper wire on a bare wire, which goes in itself'}: ${end.ref} ${end.pin}.`);
    }
  }
  // From part to part: a bare wire into a screw terminal, or every contact of a plug onto the one of the
  // socket that it meets. Each on its own, with no jumper wire there.
  for (const d of placement.direct ?? []) {
    const ends = d.joins.map((j) => [j.from, j.to].map((p) => {
      const node = nodeOf(p);
      const real = sockets.get(node);
      if (!real || real.col !== p.col || real.kind !== 'socket' || real.y !== p.y) add('OUT_OF_BOUNDS', `${d.id} goes to ${p.ref} ${p.pin}, which is not there.`);
      const prev = plugged.get(node);
      // One jumper wire and a battery's own can share a terminal that is made for two.
      if (prev && !(d.shared && p === j.to && pinAt.get(node)?.holds === 2 && prev.startsWith('jumper '))) add('HOLE_TAKEN', `${d.id} and ${prev} both go into ${p.ref} ${p.pin}.`);
      plugged.set(node, d.id);
      return pinAt.get(node);
    }));
    const fit = d.plug && ends[0][1]?.end === 'column'
      ? d.joins.length === 3 && ends.every(([a, b], i) => a?.end === 'female' && a.type === (['input', 'supply', 'ground'] as const)[i] && b?.name === ends[0][1]!.name && (d.joins[i].to.row ?? 0) === i) && new Set(d.joins.map((j) => j.from.ref)).size === 1 && new Set(d.joins.map((j) => j.to.ref)).size === 1
      : d.plug
      ? ends.every(([a, b]) => a?.end === 'plug' && b?.end === 'socket' && a.slot === b.slot && !!a.fits && a.fits === b.fits) &&
        new Set(d.joins.flatMap((j) => [`from ${j.from.ref}`, `to ${j.to.ref}`])).size === 2 &&
        [...pinAt].filter(([node, p]) => p.end === 'plug' && node.startsWith(`socket:${d.joins[0].from.ref}.`)).length === d.joins.length
      : d.joins.length === 1 && ends[0][0]?.end === 'bare' && ends[0][1]?.end === 'screw' && d.joins[0].from.ref !== d.joins[0].to.ref;
    if (!fit) add('WRONG_END', `${d.id} can't go in from ${d.joins[0].from.ref} to ${d.joins[0].to.ref}.`);
  }

  // Physical: on the board, one thing per hole, nothing pushed in under a lying part.
  const taken = new Map<string, string>();
  for (const { point, label } of inserted) {
    const key = pointKey(point);
    if (!inBounds(board, point)) add('OUT_OF_BOUNDS', `${label} is off the board at ${key}.`);
    if (point.kind === 'rail' && !isRailHoleColumn(board, point.col)) add('OUT_OF_BOUNDS', `${label} goes into ${point.rail} next to column ${point.col}, where the rail has no hole.`);
    if (board.splitRails && point.kind === 'rail' && point.col > RAIL_BREAK.left && point.col < RAIL_BREAK.right) add('OUT_OF_BOUNDS', `${label} goes into ${point.rail} next to column ${point.col}, where many boards have the break in it.`);
    const prev = taken.get(key);
    if (prev) add('HOLE_TAKEN', `${label} and ${prev} share ${key}.`);
    taken.set(key, label);
    const under = coveredBy.get(key);
    if (under) add('COVERED_HOLE', `${label} goes into ${key}, under ${under}.`);
  }

  // Flat wires lie on the board: along a row or a column of holes, or in a lane with no holes in it
  // (between the rails and rows a and j, and down the middle of the channel). Never over a hole
  // with something in it, or under a body; never along another flat wire. Into a rail, straight
  // out of it at one of its holes, past the other rail's hole in that column, which stays empty.
  // A part lying flat goes in after the wires, so one may pass under it: straight across it,
  // without bending there. One from a rail to the same rail lies straight along it.
  const LANE_YS = new Set([-1, 5.5, 12]);
  const rowAt = new Map(ALL_ROWS.map((r) => [rowY(r), r]));
  const pieces: { id: string; a: Corner; b: Corner }[] = [];
  for (const j of placement.jumpers) {
    if (!j.path) continue;
    const label = `flat wire ${j.id}`;
    if (j.from.kind === 'socket' || j.to.kind === 'socket') {
      add('FLAT_WIRE', `${label} goes to a board beside the breadboard, which only a jumper wire reaches.`);
      continue;
    }
    for (const c of j.path) {
      if (!Number.isInteger(c.col) || c.col < 1 || c.col > board.columns || !(rowAt.has(c.y) || LANE_YS.has(c.y))) add('FLAT_WIRE', `${label} bends off the holes and lanes of the board.`);
    }
    // Bent by hand, and followed by eye: no more than four times.
    if (j.path.length > 4) add('FLAT_WIRE', `${label} bends ${j.path.length} times.`);
    const line = flatLine(j.from, j.path, j.to);
    const along = j.from.kind === 'rail' && j.to.kind === 'rail' && j.from.rail === j.to.rail && !j.path.length;
    if (along && j.from.kind === 'rail') {
      for (let c = Math.min(j.from.col, j.to.col) + 1; c < Math.max(j.from.col, j.to.col); c++) {
        const key = pointKey(railHole(j.from.rail, c));
        if (taken.has(key)) add('FLAT_WIRE', `${label} lies over ${key}, where ${taken.get(key)} goes.`);
      }
    }
    const ends = along
      ? []
      : ([
          [j.from, line[1]],
          [j.to, line[line.length - 2]],
        ] as const);
    for (const [end, next] of ends) {
      if (end.kind !== 'rail') continue;
      if (next.col !== end.col) add('FLAT_WIRE', `${label} doesn't come straight out of ${end.rail}.`);
      const other = pointKey({ kind: 'rail', rail: (end.rail.endsWith('+') ? end.rail.replace('+', '-') : end.rail.replace('-', '+')) as RailName, col: end.col });
      if (taken.has(other)) add('FLAT_WIRE', `${label} lies over ${other}, where ${taken.get(other)} goes.`);
    }
    // The holes under it, every one along it but its own two, and which way it goes over each:
    // 'x' where it bends.
    const under = new Map<string, 'h' | 'v' | 'x'>();
    const lay = (key: string, way: 'h' | 'v') => under.set(key, under.has(key) && under.get(key) !== way ? 'x' : way);
    const own = new Set([j.from, j.to].map(pointKey));
    for (let i = 1; i < line.length; i++) {
      const [a, b] = [line[i - 1], line[i]];
      if (a.col !== b.col && a.y !== b.y) {
        add('FLAT_WIRE', `${label} runs on a slant.`);
        continue;
      }
      if (a.col === b.col && a.y === b.y) continue;
      pieces.push({ id: j.id, a, b });
      const way = a.y === b.y ? 'h' : 'v';
      if (way === 'h') {
        const row = rowAt.get(a.y);
        if (row) for (let c = Math.min(a.col, b.col); c <= Math.max(a.col, b.col); c++) lay(pointKey(hole(c, row)), way);
      } else {
        for (const [y, row] of rowAt) if (y >= Math.min(a.y, b.y) && y <= Math.max(a.y, b.y)) lay(pointKey(hole(a.col, row)), way);
      }
      // Bodies, a little at a time along it, but not right at its own ends: an end can go into a
      // hole under the rim of a standing part.
      const len = Math.abs(a.col - b.col) + Math.abs(a.y - b.y);
      for (let t = 0; t <= len; t += 0.1) {
        const x = a.col + (Math.sign(b.col - a.col) * t);
        const y = a.y + (Math.sign(b.y - a.y) * t);
        if ([line[0], line[line.length - 1]].some((e) => Math.abs(e.col - x) + Math.abs(e.y - y) < 0.5)) continue;
        const body = bodies.find((o) => lineCrosses(o.fp, x, y, x, y, 0.05) && !(lyingAxis.has(o.ref) && lyingAxis.get(o.ref) !== way));
        if (body) {
          add('FLAT_WIRE', `${label} lies under ${body.ref}.`);
          break;
        }
      }
    }
    for (const c of j.path) {
      const body = bodies.find((o) => lyingAxis.has(o.ref) && lineCrosses(o.fp, c.col, c.y, c.col, c.y, 0.05));
      if (body) add('FLAT_WIRE', `${label} bends under ${body.ref}.`);
    }
    for (const [key, way] of under) {
      if (own.has(key)) continue;
      const over = coveredBy.get(key);
      if (taken.has(key)) add('FLAT_WIRE', `${label} lies over ${key}, where ${taken.get(key)} goes.`);
      else if (over && !(lyingAxis.has(over) && way !== 'x' && way !== lyingAxis.get(over))) add('FLAT_WIRE', `${label} lies over ${key}, under ${over}.`);
    }
  }
  // Two flat wires can cross, one on the other, but never lie along each other, and neither bends
  // where they cross. (Two can't cross
  // under a lying part: one of them would lie along it.)
  for (let i = 0; i < pieces.length; i++) {
    for (let k = i + 1; k < pieces.length; k++) {
      const [p, q] = [pieces[i], pieces[k]];
      if (p.id === q.id) continue;
      const flatP = p.a.y === p.b.y;
      if (flatP !== (q.a.y === q.b.y)) {
        const on = (c: Corner, { a, b }: { a: Corner; b: Corner }) =>
          c.col >= Math.min(a.col, b.col) && c.col <= Math.max(a.col, b.col) && c.y >= Math.min(a.y, b.y) && c.y <= Math.max(a.y, b.y);
        if ([p.a, p.b].some((c) => on(c, q)) || [q.a, q.b].some((c) => on(c, p))) add('FLAT_WIRE', `flat wires ${p.id} and ${q.id} meet where one of them bends or ends.`);
        continue;
      }
      const [lineP, lineQ] = flatP ? [p.a.y, q.a.y] : [p.a.col, q.a.col];
      if (lineP !== lineQ) continue;
      const span = (c: Corner, d: Corner) => (flatP ? [Math.min(c.col, d.col), Math.max(c.col, d.col)] : [Math.min(c.y, d.y), Math.max(c.y, d.y)]);
      const [p0, p1] = span(p.a, p.b);
      const [q0, q1] = span(q.a, q.b);
      if (Math.min(p1, q1) - Math.max(p0, q0) > 1e-9) add('FLAT_WIRE', `flat wires ${p.id} and ${q.id} lie along each other.`);
    }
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
  for (const j of (placement.direct ?? []).flatMap((d) => d.joins)) uf.union(nodeOf(j.from), nodeOf(j.to));
  for (const [a, b] of joins) uf.union(a, b);
  if (!board.splitRails) for (const rail of RAILS) uf.union(nodeOf(railHole(rail, board.railStart)), nodeOf(railHole(rail, railEnd(board))));
  // A lead clips onto its rail on a side where there is a wire in it. With wires on both sides, one
  // of those has to join them.
  for (const lead of placement.supplies) {
    if (lead.by) continue;
    const there = placement.jumpers.flatMap((j) => [j.from, j.to]).find((p) => p.kind === 'rail' && p.rail === lead.rail);
    uf.union(`supply:${lead.net}`, nodeOf(there ?? railHole(lead.rail, board.railStart)));
  }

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
