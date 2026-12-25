// What the tests of Connect share: every board with every module, and what a result has to be whichever they
// are. A result either says what is wrong, or it can be built.
import assert from 'node:assert/strict';
import { createCatalog, OTHER_LABELS } from '../src/catalog.ts';
import type { Catalog, CatalogEntry } from '../src/catalog.ts';
import { namesFor } from '../src/called.ts';
import { electricalChecks } from '../src/checks.ts';
import { connect, pinBlock, pinFits } from '../src/connect.ts';
import type { ConnectAnswer, ConnectAsk, ConnectResult } from '../src/connect.ts';
import { placeCircuit } from '../src/place.ts';
import { buildSteps, sheetName } from '../src/steps.ts';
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
// These say nothing of a part by its name, and are as long on a schematic's steps.
const OF_ANY_BOARD = /^(?:Lay it on the table|Its (?:row of pins|digital header|pins are sockets)|It straddles|Pin (?:D12|1 \(GP0\)) goes|The female end of a|On many long boards|Leads that end)/;

// Everything a student reads of the steps.
export function stepsSaid(steps: BuildStep[], what: string): void {
  for (const s of steps) {
    plain([s.title, s.detail, ...s.at], 80, what);
    plain([...s.notes, ...(s.checklist ?? []), ...(s.finish ? [...s.finish.see, ...s.finish.look, ...s.finish.checks.map((c) => c.text)] : [])].filter((t) => !OF_ANY_BOARD.test(t)), 80, what);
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
  assert.ok(steps.length > 3, what);
  stepsSaid(steps, what);
  plain(electricalChecks(circuit, by, namesFor(r.all, by)).map((x) => x.message), 90, what);
}

export const isWired = (r: ConnectResult): boolean => r.circuit.nets.length > 0;
export { connect, OTHER_LABELS, pinBlock };
