// A wire has one colour on every screen: the one Connect shows it in is the one the build has, also from a link.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { Circuit } from '../../core/src/circuit.ts';
import type { ConnectResult } from '../../core/src/connect.ts';
import { fromShareCode, toShareCode } from '../../core/src/share.ts';
import { asked, BOARDS, catalog, connect, isWired, MODULES } from '../../core/test/connected.ts';
import { prepareWith } from '../src/build/prepare.ts';
import { colourOf, colourSignals, GROUND, NAMED, PLUS } from '../src/connect/bench.ts';
import { wireColours } from '../src/connect/wire-colours.ts';
import { netColours, supplyColour } from '../src/scene/wire-colours.ts';

// The colour of each wire of Connect's table, by the pin of its module.
function shown(r: ConnectResult, was = new Map<string, string>()): Map<string, string> {
  colourSignals(r, was);
  return new Map(r.wires.flatMap((g) => g.rows.map((row) => [`${g.ref}.${row.pin}`, colourOf(row, was)] as const)));
}
function same(circuit: Circuit, connected: Map<string, string>, what: string, was?: Map<string, string>): ReadonlyMap<string, string> {
  const built = wireColours(circuit, catalog, was)!;
  assert.ok(built, what);
  for (const [pin, colour] of connected) {
    // A motor's plug is one line for all its wires, and brown is the ground wire of a servo.
    const net = circuit.nets.find((n) => n.pins.includes(pin))!;
    if (net.name !== 'GND' && !/^VM/.test(net.name)) assert.equal(built.get(net.name), colour, `${what}: ${pin}`);
  }
  return built;
}
const hex = (css: string): number => (css === PLUS ? supplyColour(5) : css === GROUND ? supplyColour(0) : parseInt(css.slice(1), 16));

for (const board of BOARDS) {
  test(`every two modules on a ${board} have the colours of Connect in the build`, () => {
    let wired = 0;
    for (const a of MODULES) for (const b of MODULES) {
      const r = connect(asked(board, [a, b]), catalog);
      if (!isWired(r)) continue;
      same(r.circuit, shown(r), `${board}: ${a} + ${b}`);
      wired++;
    }
    assert.ok(wired > 250);
  });
}

test('each wire on the board is drawn in that colour, plus in red and ground in black, also from a link', async () => {
  const sets = [...MODULES.map((m) => [m]), ['HC-SR04', 'OLED-SSD1306', 'KY-023', 'SG90'], ['L298N', 'TT-MOTOR', 'TT-MOTOR', 'HC-SR04'], ['PCA9685', 'SG90', 'SG90'], ['ULN2003-BOARD', '28BYJ-48', 'DHT11']];
  for (const [i, parts] of sets.entries()) {
    const board = BOARDS[i % BOARDS.length];
    const r = connect(asked(board, parts), catalog);
    if (!isWired(r)) continue;
    const what = `${board}: ${parts}`;
    const colours = shown(r);
    const sent = await fromShareCode(await toShareCode(r.circuit), catalog);
    for (const circuit of [r.circuit, sent]) {
      const { placement } = prepareWith(catalog, circuit);
      const colour = netColours(placement, same(circuit, colours, what));
      for (const j of placement.jumpers.filter((x) => !x.own)) {
        const net = circuit.nets.find((n) => n.name === j.net)!;
        // But for the brown wire of a servo, which goes to the black ones.
        for (const pin of net.pins.filter((p) => colours.has(p) && colours.get(p) !== NAMED.brown)) assert.equal(colour(j.net), hex(colours.get(pin)!), `${what}: ${j.net} at ${pin}`);
      }
    }
  }
});

test('a wire that kept its colour on Connect while others came and went keeps it in the build', () => {
  const was = new Map<string, string>();
  shown(connect(asked('ARDUINO-UNO', ['DHT11', 'HC-SR04']), catalog), was);
  const full = connect(asked('ARDUINO-UNO', ['DHT11', 'HC-SR04']), catalog);
  const left = connect({ ...asked('ARDUINO-UNO', ['DHT11', 'HC-SR04']), parts: [{ part: 'HC-SR04', ref: 'U3' }], kept: full.kept }, catalog);
  const before = shown(full);
  const now = shown(left, was);
  assert.equal(now.get('U3.Echo'), before.get('U3.Echo'));
  same(left.circuit, now, 'one gone', was);
});

test('a schematic has the colours it had', () => {
  const drawn = new URL('../../fixtures/circuits/', import.meta.url);
  for (const file of readdirSync(drawn).filter((f) => f.endsWith('.json'))) assert.equal(wireColours(JSON.parse(readFileSync(new URL(file, drawn), 'utf8')), catalog), undefined, file);
  const colour = netColours({ supplies: [{ net: 'VCC', volts: 5 }, { net: 'GND', volts: 0 }] } as unknown as Parameters<typeof netColours>[0]);
  assert.deepEqual(['a', 'VCC', 'b', 'GND', 'c', 'a'].map(colour), [0x1d9e75, 0xd93b3b, 0xe8743b, 0x222428, 0x7f77dd, 0x1d9e75]);
});
