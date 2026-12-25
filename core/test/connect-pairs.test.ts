// Connect with every two modules on every board, and with sets of up to eight picked by a fixed count: each
// result either says what is wrong in one short sentence, or can be built.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rearrange } from '../src/connect.ts';
import type { ConnectAsk, ConnectResult } from '../src/connect.ts';
import { asked, BOARDS, builds, connect, holds, isWired, MODULES, setsOf, wiresOf, catalog } from './connected.ts';

for (const board of BOARDS) {
  test(`every two modules on a ${board}: a stated problem, or a board that can be built`, () => {
    let whole = 0;
    for (const [i, a] of MODULES.entries()) {
      for (const [j, b] of MODULES.entries()) {
        const what = `${board}: ${a} + ${b}`;
        const ask = asked(board, [a, b], [undefined, setsOf(b).at(-1)]);
        const r = connect(ask, catalog);
        holds(ask, r, what);
        // The first of them is where it is by itself.
        const alone = wiresOf(connect({ ...ask, parts: ask.parts.slice(0, 1) }, catalog));
        for (const [pin, to] of alone) assert.equal(wiresOf(r).get(pin), to, `${what}: ${pin} moved`);
        if (!r.problems.length) whole++;
        // The other way round it is the same two parts: laid out once.
        if (i <= j && isWired(r) && !r.problems.some((p) => p.code === 'NO_ROOM')) builds(r, what);
      }
    }
    assert.ok(whole > 250, `only ${whole} pairs`);
  });
}

// Always the same numbers.
const counted = (seed: number) => () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;

test('any set of up to eight modules holds, and nothing moves when a part is added, answered or taken away', () => {
  const next = counted(20261225);
  const one = <T>(of: readonly T[]): T => of[Math.floor(next() * of.length)];
  const same = (before: ConnectResult, after: ConnectResult, but: string, what: string) => {
    const now = wiresOf(after);
    for (const [pin, to] of wiresOf(before)) if (!pin.startsWith(`${but}.`) && !to.startsWith(`${but}.`)) assert.equal(now.get(pin), to, `${what}: ${pin} moved`);
  };
  let built = 0;
  for (let i = 0; i < 250; i++) {
    const parts = Array.from({ length: 2 + Math.floor(next() * 7) }, () => one(MODULES));
    const full = asked(one(BOARDS), parts, parts.map((p) => one(setsOf(p))));
    const what = `${full.board}: ${parts.join(' + ')}`;
    const all = connect(full, catalog);
    holds(full, all, what);
    assert.deepEqual(connect(structuredClone(full), catalog), all, what);
    if (isWired(all) && !all.problems.some((p) => p.code === 'NO_ROOM')) {
      builds(all, what);
      built++;
    }
    const last = all.refs.at(-1)!;
    same(connect({ ...full, parts: full.parts.slice(0, -1) }, catalog), all, last, `${what}, the last one added`);
    // One of them asked about, then answered.
    const open = one(all.refs);
    const { [open]: _, ...answers } = full.answers!;
    const waits: ConnectAsk = { ...full, answers };
    const before = connect(waits, catalog);
    holds(waits, before, `${what}, ${open} asked`);
    same(before, all, open, `${what}, ${open} answered`);
    // One of them taken away: the others stay where they are kept, and its pins are free for the next.
    const gone = one(all.refs);
    const left: ConnectAsk = { ...full, parts: full.parts.filter((p) => (p as { ref: string }).ref !== gone), kept: all.kept };
    const after = connect(left, catalog);
    holds(left, after, `${what}, without ${gone}`);
    // Of a driver, the wires for the motor that went go too.
    if (!gone.startsWith('M')) same(all, after, gone, `${what}, without ${gone}`);
    const more: ConnectAsk = { ...left, parts: [...left.parts, one(MODULES)], kept: after.kept };
    const again = connect(more, catalog);
    holds(more, again, `${what}, one more`);
    same(after, again, '', `${what}, one more`);
    holds(full, rearrange(full, catalog), `${what}, anew`);
  }
  assert.ok(built > 200, `only ${built} built`);
});
