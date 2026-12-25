// Every link the app gives out opens to the circuit it was made from, however odd that is: the long
// one in the address, the short one kept on the server, the one a community post opens, and the ones
// made in a browser that can't press text. Each is opened the way the app opens it.

import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createCatalog } from '../../core/src/catalog.ts';
import type { Circuit } from '../../core/src/circuit.ts';
import { fromShareCode, ShareError, toShareCode } from '../../core/src/share.ts';
import { loadCatalogEntries, loadFixture } from '../../core/test/helpers.ts';
import { asSent, oddCircuits } from '../../core/test/odd-circuits.ts';
import { handleCommunity, handleLink, openLink } from '../../server/links.ts';
import type { Database } from '../../server/links.ts';
import { titleOf } from '../../server/protocol.ts';
import type { CommunityAnswer, LinkAnswer } from '../../server/protocol.ts';
import { d1On } from '../../server/sqlite.ts';
import { hashOf, routeOf } from '../src/route.ts';

const catalog = createCatalog(loadCatalogEntries(), { minReviews: 2 });
const odd = oddCircuits();
const links = odd.filter((o) => !o.never);

// As App.tsx opens an address.
async function opened(address: string): Promise<Circuit> {
  const route = routeOf(address.slice(address.indexOf('#')));
  assert.equal(route.screen, 'shared', address.slice(0, 80));
  return fromShareCode(route.code ?? '', catalog);
}

function assertSame(back: Circuit, circuit: Circuit, name: string): void {
  const { title, ...rest } = back;
  assert.deepEqual(rest, asSent(circuit), name);
  const wanted = /\p{Cc}/u.test(circuit.title) ? circuit.title.replace(/\p{Cc}+/gu, ' ').trim() : circuit.title;
  assert.ok(title.length <= 200, name);
  if (wanted === '') assert.equal(title, 'Your circuit');
  else if (wanted.length <= 200) assert.equal(title, wanted, name);
  // Cut, but never in the middle of a character.
  else assert.ok(wanted.startsWith(title) && title.length >= 199 && !/[\ud800-\udbff]$/.test(title), name);
}

test('the long link of any circuit opens to that circuit, with flat wires and as older links ended too', async () => {
  assert.ok(links.length > 1000, String(links.length));
  for (const { name, circuit } of links) {
    const code = await toShareCode(circuit);
    assert.match(code, /^[A-Za-z0-9_-]+[A-Za-z0-9]$/, name);
    const address = hashOf({ screen: 'shared', code });
    for (const end of ['', '/flat', '/check']) assertSame(await opened(address + end), circuit, name);
    assert.equal(routeOf(`${address}/flat`).flat, true);
  }
});

test('nonsense, and a circuit too big for any link, get one short sentence and no link', async () => {
  const never = odd.filter((o) => o.never);
  assert.ok(never.length > 10, String(never.length));
  for (const { name, circuit } of never) await assert.rejects(toShareCode(circuit), (e: Error) => e instanceof ShareError && e.message === "This circuit can't be shared yet.", name);
});

test('a browser that cannot press text gives links that open as well', async () => {
  const keep = globalThis.CompressionStream;
  try {
    (globalThis as { CompressionStream?: unknown }).CompressionStream = undefined;
    const written = links.filter((o) => o.circuit.runsOn || o.name.includes('201 letters') || o.name.includes('1000 letters'));
    for (const { name, circuit } of written) assertSame(await opened(hashOf({ screen: 'shared', code: await toShareCode(circuit) })), circuit, name);
  } finally {
    globalThis.CompressionStream = keep;
  }
});

const ask = async (db: Database, body: unknown): Promise<LinkAnswer> => {
  const request = new Request('https://circuitplan.com/api/links', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return (await handleLink(request, { db, catalog: async () => catalog, take: async () => true })).json();
};
// Where a short link leads.
const behind = async (db: Database, name: string): Promise<string> => (await openLink(name, db)).headers.get('location')!;

test('the short link of any circuit is kept, and opens to that circuit', async () => {
  const db = d1On(new DatabaseSync(':memory:'));
  for (const { name, circuit } of links) {
    const answer = await ask(db, { code: await toShareCode(circuit) });
    assert.ok('name' in answer, `${name}: ${JSON.stringify(answer)}`);
    assertSame(await opened(await behind(db, answer.name)), circuit, name);
  }
});

test('the labels picked for a module are in its long link, its short one and its community post', async () => {
  const db = d1On(new DatabaseSync(':memory:'));
  for (const name of ['flame-arduino', 'flame-esp32', 'dht11-arduino']) {
    const circuit = loadFixture(name);
    const code = await toShareCode(circuit);
    assertSame(await opened(`https://circuitplan.com/#/c/${code}`), circuit, name);
    const answer = await ask(db, { code, post: { title: circuit.title, topics: [] } });
    assert.ok('name' in answer, JSON.stringify(answer));
    assertSame(await opened(await behind(db, answer.name)), circuit, name);
  }
});

test('a circuit posted to the community opens from its card, and from its own link', async () => {
  const db = d1On(new DatabaseSync(':memory:'));
  const some = links.filter((_, i) => i % 12 === 0);
  for (const { name, circuit } of some) {
    const title = titleOf(`Post ${name.replace(/[^a-z0-9 ]/gi, '').slice(0, 40)}`)!;
    const answer = await ask(db, { code: await toShareCode({ ...circuit, title }), post: { title, topics: [] } });
    assert.ok('name' in answer, `${name}: ${JSON.stringify(answer)}`);
    assertSame(await opened(await behind(db, answer.name)), { ...circuit, title }, name);
  }
  let shown = 0;
  for (let from = 0; ; from = shown) {
    const page = (await (await handleCommunity(new URL(`https://circuitplan.com/api/community?from=${from}`), db)).json()) as Extract<CommunityAnswer, { circuits: unknown }>;
    for (const post of page.circuits) assert.equal((await fromShareCode(post.code, catalog)).title, post.title);
    shown += page.circuits.length;
    if (!page.more) break;
  }
  assert.ok(shown > 50, String(shown));
});
