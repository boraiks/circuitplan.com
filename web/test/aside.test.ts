import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createCatalog } from '../../core/src/catalog.ts';
import type { Circuit } from '../../core/src/circuit.ts';
import type { WireStyle } from '../../core/src/place.ts';
import { runAside } from '../src/build/aside.ts';
import type { Thread } from '../src/build/aside.ts';
import { answerTo as here, askWith, layOutWith, prepareWith } from '../src/build/prepare.ts';
import type { Ask, Laid } from '../src/build/prepare.ts';

const root = new URL('../../', import.meta.url);
const catalog = createCatalog(
  readdirSync(new URL('catalog/parts/', root))
    .filter((f) => f.endsWith('.json'))
    .map((f) => JSON.parse(readFileSync(new URL(`catalog/parts/${f}`, root), 'utf8'))),
  { minReviews: 2 },
);
const fixture = (path: string): Circuit => JSON.parse(readFileSync(new URL(`fixtures/${path}`, root), 'utf8'));
// More 555s than a board has room for, wired to the supply only: the layout gives up at once.
const chips: Circuit = (() => {
  const parts = Array.from({ length: 14 }, (_, i) => ({ ref: `U${i + 1}`, kind: 'ic' as const, part: 'NE555P' }));
  return {
    ...fixture('circuits/first-light.json'),
    title: 'Too many chips',
    parts,
    nets: [
      { name: 'VCC', pins: parts.map((p) => `${p.ref}.VCC`) },
      { name: 'GND', pins: parts.map((p) => `${p.ref}.GND`) },
    ],
  };
})();
const ask = (circuit: Circuit, wires: WireStyle) => askWith(catalog, circuit, wires);

// A worker as the browser gives one: what goes in and what comes out is copied between the
// threads, and the answer comes later. answer() sends it; until then it is busy.
function fakeWorker() {
  const made = { ended: false, asked: undefined as Ask | undefined, answer: () => {} };
  const thread: Thread = {
    onmessage: null,
    onerror: null,
    postMessage(ask) {
      made.asked = structuredClone(ask);
      made.answer = () => thread.onmessage?.({ data: structuredClone(here(made.asked!)) } as MessageEvent<Laid>);
    },
    terminate() {
      made.ended = true;
    },
  };
  return { thread, made };
}

const settle = () => new Promise((done) => setTimeout(done, 5));

test('a layout from the worker is the one laid out in the page, the board and the reason it gives up alike', async () => {
  const cases: [string, Circuit, WireStyle][] = [
    ['first light', fixture('circuits/first-light.json'), 'jumper'],
    ['first light', fixture('circuits/first-light.json'), 'flat'],
    ['arduino blink', fixture('circuits/arduino-blink.json'), 'jumper'],
    ['a resistor on one wire', fixture('stress/shorted-part.json'), 'jumper'],
    ['too many chips', chips, 'jumper'],
  ];
  for (const [name, circuit, wires] of cases) {
    const { thread, made } = fakeWorker();
    let got: Laid | undefined;
    runAside(ask(circuit, wires), (laid) => (got = laid), () => thread, here);
    made.answer();
    const direct = layOutWith(catalog, circuit, wires);
    assert.deepEqual(got, direct, `${name}, ${wires} wires`);
    if (direct.kind === 'no') {
      // The message the build screen showed before, when it laid the board out itself.
      assert.throws(() => prepareWith(catalog, circuit, undefined, wires), { message: direct.reason }, name);
    } else {
      assert.equal(direct.prepared.placement.wires ?? 'jumper', wires, name);
    }
  }
});

test('the entries of its own parts are all a circuit needs to be laid out as with the whole catalog', () => {
  const unknown: Circuit = { ...chips, parts: [...chips.parts.slice(0, 1), { ref: 'U2', kind: 'ic', part: 'NOT-THERE' }], nets: [{ name: 'VCC', pins: ['U1.VCC', 'U2.VCC'] }, { name: 'GND', pins: ['U1.GND', 'U2.GND'] }] };
  const files = ['circuits/first-light', 'circuits/ne555-blinker', 'circuits/arduino-blink', 'stress/decoupled-chips', 'stress/seven-segment-counter'].map((f) => fixture(`${f}.json`));
  for (const circuit of [...files, chips, unknown]) {
    const asked = ask(circuit, 'jumper');
    assert.ok(asked.parts.length <= new Set(circuit.parts.map((p) => p.part)).size, circuit.title);
    assert.deepEqual(here(structuredClone(asked)), layOutWith(catalog, circuit, 'jumper'), circuit.title);
  }
});

test('a layout no longer wanted is ended, and its answer never comes', async () => {
  const { thread, made } = fakeWorker();
  const answers: Laid[] = [];
  const stop = runAside(ask(fixture('circuits/first-light.json'), 'jumper'), (laid) => answers.push(laid), () => thread, here);
  stop();
  assert.equal(made.ended, true);
  // Sent anyway, as a message already on its way might be.
  made.answer();
  await settle();
  assert.deepEqual(answers, []);
});

test('of two layouts asked one after the other, only the newer one is answered', async () => {
  const first = fakeWorker();
  const second = fakeWorker();
  const shown: string[] = [];
  const older = runAside(ask(fixture('circuits/first-light.json'), 'jumper'), () => shown.push('older'), () => first.thread, here);
  // The circuit was changed: the build screen stops the older one as it asks for the new.
  older();
  runAside(ask(fixture('circuits/arduino-blink.json'), 'jumper'), () => shown.push('newer'), () => second.thread, here);
  second.made.answer();
  first.made.answer();
  await settle();
  assert.deepEqual(shown, ['newer']);
});

test('a worker that has answered is handed back for the next layout, not ended', () => {
  const { thread, made } = fakeWorker();
  const freed: Thread[] = [];
  runAside(ask(fixture('circuits/first-light.json'), 'flat'), () => {}, () => thread, here, (t) => freed.push(t));
  made.answer();
  assert.deepEqual(freed, [thread]);
  assert.equal(made.ended, false);
  assert.equal(thread.onmessage, null);
});

test('where no worker starts, or one fails, the circuit is laid out in the page, the same', async () => {
  const circuit = fixture('circuits/first-light.json');
  const direct = layOutWith(catalog, circuit, 'jumper');
  let got: Laid | undefined;
  runAside(ask(circuit, 'jumper'), (laid) => (got = laid), () => {
    throw new Error('No module workers');
  }, here);
  assert.equal(got, undefined, 'not at once: the page is drawn first');
  await settle();
  assert.deepEqual(got, direct);

  const { thread, made } = fakeWorker();
  got = undefined;
  runAside(ask(circuit, 'jumper'), (laid) => (got = laid), () => thread, here);
  let prevented = false;
  thread.onerror?.({ preventDefault: () => (prevented = true) } as ErrorEvent);
  assert.equal(prevented, true);
  assert.equal(made.ended, true);
  await settle();
  assert.deepEqual(got, direct);
});

test('a circuit that does not fit is told as the circuit\'s, with the layout\'s own message', () => {
  const laid = layOutWith(catalog, chips, 'jumper');
  assert.equal(laid.kind, 'no');
  assert.ok(laid.kind === 'no' && laid.whose === 'circuit');
  assert.equal(laid.code, 'NO_ROOM');
  assert.throws(() => prepareWith(catalog, chips), { message: laid.reason });
  assert.match(laid.reason, /no room|room/i);
  // As the worker sends it to the page.
  assert.deepEqual(structuredClone(laid), laid);
});

test('a board that fails its second check, or a layout that breaks, is told as our fault', () => {
  const circuit = fixture('circuits/first-light.json');
  // The second check finds something wrong with a board the layout made.
  const wrong = layOutWith(catalog, circuit, 'jumper', () => [{ code: 'WRONG_NET', message: 'Hole a12 is on net N3' } as never]);
  assert.deepEqual(wrong, { kind: 'no', whose: 'ours', reason: 'The layout did not pass its second check: Hole a12 is on net N3' });
  // Flat wires go the same way: a fault of ours is never told as flat wires that don't fit.
  assert.equal((layOutWith(catalog, circuit, 'flat', () => [{ code: 'WRONG_NET', message: 'x' } as never]) as { whose?: string }).whose, 'ours');
  // Anything else that breaks on the way.
  const broke = layOutWith(catalog, circuit, 'jumper', () => {
    throw new TypeError('cannot read x of undefined');
  });
  assert.deepEqual(broke, { kind: 'no', whose: 'ours', reason: 'cannot read x of undefined' });
  assert.deepEqual(structuredClone(wrong), wrong);
  // Without a stand-in the same circuit fits.
  assert.equal(layOutWith(catalog, circuit, 'jumper').kind, 'fits');
});
