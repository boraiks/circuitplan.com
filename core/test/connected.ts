// What the tests of Connect share: every board with every module, and what a result has to be whichever they
// are. A result either says what is wrong, or it can be built.
import assert from 'node:assert/strict';
import { createCatalog, OTHER_LABELS } from '../src/catalog.ts';
import type { Catalog, CatalogEntry } from '../src/catalog.ts';
import { namesFor } from '../src/called.ts';
import { electricalChecks } from '../src/checks.ts';
import { connect, pinBlock, pinFits } from '../src/connect.ts';
import type { ConnectAnswer, ConnectAsk, ConnectResult } from '../src/connect.ts';
import type { Circuit } from '../src/circuit.ts';
import { placeCircuit } from '../src/place.ts';
import type { Placement } from '../src/place.ts';
import { buildSteps, MOST_SAID, sheetName } from '../src/steps.ts';
import type { BuildStep } from '../src/steps.ts';
import { supplyIssues, validateCircuit } from '../src/validate.ts';
import { verifyPlacement } from '../src/verify.ts';
import { loadCatalogEntries } from './helpers.ts';

export const catalog = createCatalog(loadCatalogEntries(), { minReviews: 2 });
export const BOARDS = ['ARDUINO-UNO', 'ARDUINO-NANO', 'ESP32-DEVKITC', 'ESP32-DEVKIT-V1', 'RPI-PICO'];
export const MODULES = catalog.entries().filter((e) => e.module).map((e) => e.id);

// The answers there are to the question which labels it has: none where it isn't asked.
export const setsOf = (id: string): (string | undefined)[] => {
  const { sets, others } = catalog.entry(id)!.module!;
  return sets.length > 1 || others ? sets.map((s) => s.id) : [undefined];
};

// What they are asked with every part answered: by its first set, or by the ones given.
export function asked(board: string, parts: string[], labels: (string | undefined)[] = [], by: Catalog = catalog): ConnectAsk {
  const { refs } = connect({ board, parts }, by);
  const answers = Object.fromEntries(refs.map((ref, i): [string, ConnectAnswer] => {
    const e = by.entry(parts[i]);
    const set = labels[i] ?? (e?.module && (e.module.sets.length > 1 || e.module.others) ? e.module.sets[0].id : undefined);
    return [ref, set ? { labels: set } : {}];
  }));
  return { board, parts: parts.map((part, i) => ({ part, ref: refs[i] })), answers };
}

// Every wire of a result by its pin, with where it goes.
export const wiresOf = (r: ConnectResult): Map<string, string> => new Map(r.wires.flatMap((g) => g.rows.map((x) => [`${g.ref}.${x.pin}`, x.to] as const)));

// After one more part, an answer or one part less, with what was kept: every wire of before is where it was, but for a
// supply wire a notice names. And there is a notice for just those, and for rails just where one carries another supply.
export function onlyTold(before: ConnectResult, after: ConnectResult, but: string | undefined, what: string): void {
  const now = wiresOf(after);
  const moved = new Set<string>();
  for (const g of before.wires) for (const x of g.rows) {
    const pin = `${g.ref}.${x.pin}`;
    if (g.ref === but || x.to.startsWith(`${but}.`) || now.get(pin) === x.to) continue;
    assert.ok(x.is === 'supply' && now.has(pin), `${what}: ${pin} moved`);
    moved.add(g.ref);
  }
  assert.deepEqual(after.notices.map((n) => n.about).filter((x) => x !== 'rails').sort(), [...moved].sort(), what);
  const [was, is] = [before.kept.rails!, after.kept.rails!];
  assert.equal(after.notices.some((n) => n.about === 'rails'), ['top+', 'bottom+'].some((r) => was[r] && is[r] && was[r] !== is[r]), what);
  for (const n of after.notices) for (const s of n.message.split(/(?<=\.) /)) short(s, 80);
  plain(after.notices.map((n) => n.message), 80, what);
}

// What each red rail is joined to on the board as it is laid out, followed from hole to hole: the plus of a battery or
// of a supply, or a supply pin of the board. No step can put two of them on one, as every wire of every step is in here.
export function railSources(circuit: Circuit, placement: Placement, by: Catalog = catalog): Map<string, string[]> {
  const at = (p: Placement['jumpers'][number]['from']) => (p.kind === 'hole' ? `${p.col} ${'abcde'.includes(p.row)}` : p.kind === 'rail' ? p.rail : `${p.ref}.${p.pin}`);
  const joins = [...placement.jumpers.map((j) => [at(j.from), at(j.to)]), ...(placement.direct ?? []).flatMap((d) => d.joins.map((j) => [at(j.from), at(j.to)])),
    ...placement.supplies.filter((s) => !s.by && s.volts > 0).map((s) => [`supply ${s.net}`, s.rail])];
  const board = circuit.parts.find((p) => p.ref === 'U1')!;
  for (const ic of placement.ics) for (const p of ic.pins) joins.push([`${ic.ref}.${p.name}`, at(p.hole)]);
  const gives = new Set([...by.entry(board.part!)!.pins.filter((p) => p.volts !== undefined).map((p) => `U1.${p.name}`), ...circuit.parts.filter((p) => p.kind === 'battery').map((p) => `${p.ref}.+`), ...circuit.supplies.map((s) => `supply ${s.net}`)]);
  return new Map(['top+', 'top-', 'bottom+', 'bottom-'].map((rail) => {
    const seen = new Set([rail]);
    for (let grew = true; grew;) {
      grew = false;
      for (const [a, b] of joins) if (seen.has(a) !== seen.has(b)) {
        seen.add(a).add(b);
        grew = true;
      }
    }
    return [rail, [...seen].filter((x) => gives.has(x)).sort()];
  }));
}

const STEP_FREE = /[\u2012-\u2015!]|\p{Extended_Pictographic}/u;
// One short plain sentence.
export function short(text: string, most: number): void {
  assert.ok(text.length <= most, `${text.length}: ${text}`);
  assert.match(text, /^[A-Z0-9].*[.]$/, text);
  assert.doesNotMatch(text, STEP_FREE, text);
}

// A ref on its own says nothing to a student with no schematic: "U2", "BT1".
const BARE = /(?<![\w-])(?:U|M|R|BT)\d+(?![\w-])/;
export function plain(texts: readonly string[], most: number, what: string): void {
  for (const t of texts) {
    assert.doesNotMatch(t, BARE, `${what}: ${t}`);
    assert.doesNotMatch(t, /undefined|\s\s|\b[Tt]he the\b/, `${what}: ${t}`);
    assert.ok(t.length <= most, `${what}: ${t.length}: ${t}`);
  }
}
// A card is read at a glance: two short sentences at most, one to a line, and none that a colon or a semicolon joins.
export const sentences = (text: string): string[] => text.split(/(?<=[.?!]) (?=[A-Z0-9])/);
export function briefly(s: BuildStep, what: string): void {
  assert.ok(s.notes.length <= MOST_SAID, `${what}: ${s.title}: ${s.notes.join(' | ')}`);
  for (const n of s.notes) {
    assert.equal(sentences(n).length, 1, `${what}: ${n}`);
    // A pin's name comes after its number in brackets.
    assert.doesNotMatch(n.replace(/(pin \d+) \(.+?\)(?= |\.$)/g, '$1'), /[;:()\u2012-\u2015]/, `${what}: ${n}`);
  }
}

// Everything a student reads of the steps.
export function stepsSaid(steps: BuildStep[], what: string): void {
  for (const s of steps) {
    plain([s.title, s.detail, ...s.at], 80, what);
    plain([...s.notes, ...(s.checklist ?? []), ...(s.finish ? [...s.finish.see, ...s.finish.look, ...s.finish.checks.map((c) => c.text)] : [])], 80, what);
    briefly(s, what);
    plain([...(s.kit ?? []).map((k) => k.label), ...(s.need ? [s.need.label] : []), ...(s.compare?.sheets ?? []).map(sheetName)], 80, what);
  }
}

// Whatever is said and wired holds: each signal is on a pin of the board that can do it, by the catalog, and no
// two share one but SDA and SCL.
export function holds(ask: ConnectAsk, r: ConnectResult, what: string, by: Catalog = catalog): void {
  const board = by.entry(ask.board!) as CatalogEntry;
  const used = new Map<string, string>();
  for (const g of r.wires) {
    for (const row of g.rows.filter((x) => x.is === 'signal' && x.to.startsWith('U1.'))) {
      const at = `${what}: ${g.ref}.${row.pin} -> ${row.to}`;
      const pin = board.pins.find((p) => `U1.${p.name}` === row.to)!;
      assert.ok(pin.can && !pin.avoid, at);
      assert.ok(pinFits(board, pin, row.needs!, by.entry(g.part)!.pins.find((p) => p.name === row.pin)!.pullUp), at);
      if (row.needs !== 'sda' && row.needs !== 'scl') assert.ok(!used.has(row.to), at);
      if (row.needs === 'sda' || row.needs === 'scl') assert.ok([undefined, row.needs].includes(used.get(row.to)), at);
      used.set(row.to, row.needs!);
    }
    // A part without wires has a reason for it.
    const why = g.asks || r.problems.some((p) => p.refs.includes(g.ref)) || (/^M/.test(g.ref) && r.wires.some((x) => x.ref !== g.ref && !x.rows.length));
    assert.ok(g.rows.length || why, `${what}: ${g.ref} has no wires, and nothing says why`);
  }
  for (const p of r.problems) short(p.message, 90);
  for (const x of r.reasons) short(x.text, 80);
  plain([...r.problems.map((p) => p.message), ...r.reasons.map((x) => x.text)], 90, what);
  plain([...r.wires.flatMap((g) => [g.name, ...g.rows.map((x) => x.at)]), ...r.questions.flatMap((q) => [q.name, 'jumper' in q ? q.ask : '']), pinBlock(r).replaceAll('\n', ' ')], Infinity, what);
  // Never something our own checks have to stop.
  assert.deepEqual(r.problems.filter((p) => p.code === 'CIRCUIT').map((p) => p.message), [], what);
}

// It goes through all that a drawn circuit does: no issue, no danger, a board that passes the second check, and
// its steps.
export function builds(r: ConnectResult, what: string, by: Catalog = catalog): void {
  const { circuit } = r;
  assert.deepEqual([...validateCircuit(circuit, by), ...supplyIssues(circuit, by)].map((i) => i.message), [], what);
  assert.deepEqual(electricalChecks(circuit, by).filter((x) => x.severity === 'danger').map((x) => x.message), [], what);
  const placement = placeCircuit(circuit, by);
  assert.deepEqual(verifyPlacement(circuit, by, placement).map((x) => x.message), [], what);
  const steps = buildSteps(circuit, by, placement);
  // A rail never has a battery and a supply pin of the board on it, nor two of either, and each wire has its step.
  const sources = railSources(circuit, placement, by);
  for (const [rail, from] of sources) assert.ok(from.length <= (rail.endsWith('+') ? 1 : 0), `${what}: ${rail} is on ${from.join(' and ')}`);
  const done = new Set(steps.flatMap((s) => (s.item?.type === 'jumper' ? [s.item.id] : [])));
  assert.deepEqual(placement.jumpers.filter((j) => !done.has(j.id)), [], what);
  assert.ok(steps.length > 3, what);
  stepsSaid(steps, what);
  plain(electricalChecks(circuit, by, namesFor(r.all, by)).map((x) => x.message), 90, what);
}

export const isWired = (r: ConnectResult): boolean => r.circuit.nets.length > 0;
export { connect, OTHER_LABELS, pinBlock };
