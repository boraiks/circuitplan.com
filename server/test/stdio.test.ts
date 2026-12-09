import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { PassThrough } from 'node:stream';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { readCatalogFiles } from '../catalog-files.ts';
import { PROTOCOL } from '../rpc.ts';
import { serveStdio, SITE } from '../stdio.ts';
import { libraryFrom, TOOLS } from '../tools.ts';

const library = libraryFrom(readCatalogFiles());
const META = { 'io.modelcontextprotocol/protocolVersion': PROTOCOL, 'io.modelcontextprotocol/clientCapabilities': {} };

// Sends the lines, closes the input, and reads back one message per line of output.
async function exchange(lines: string[]) {
  const input = new PassThrough();
  const output = new PassThrough();
  let text = '';
  output.on('data', (chunk: Buffer) => (text += chunk.toString('utf8')));
  const served = serveStdio(input, output, async () => library);
  for (const line of lines) input.write(`${line}\n`);
  input.end();
  await served;
  assert.ok(text === '' || text.endsWith('\n'), 'every message ends its line');
  return text.split('\n').filter(Boolean).map((line) => JSON.parse(line));
}

const ask = (id: number, method: string, params: Record<string, unknown> = {}) => JSON.stringify({ jsonrpc: '2.0', id, method, params });

test('a client is greeted, gets the four tools, and finds a part, one answer a line', async () => {
  const original = globalThis.fetch;
  let fetched = 0;
  globalThis.fetch = async () => {
    fetched++;
    throw new Error('no network');
  };
  try {
    const answers = await exchange([
      ask(1, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } }),
      JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
      ask(2, 'tools/list'),
      '',
      ask(3, 'tools/call', { name: 'find_part', arguments: { query: 'NE555' } }),
    ]);
    // The notification and the empty line get nothing back.
    assert.deepEqual(
      answers.map((a) => a.id),
      [1, 2, 3],
    );
    assert.equal(answers[0].result.protocolVersion, '2025-06-18');
    assert.equal(answers[0].result.serverInfo.name, 'circuitplan');
    assert.deepEqual(
      answers[1].result.tools.map((t: { name: string }) => t.name),
      TOOLS.map((t) => t.name),
    );
    assert.equal(answers[2].result.isError, undefined);
    assert.ok(answers[2].result.structuredContent.parts.some((p: { id: string }) => /555/.test(p.id)));
    assert.equal(fetched, 0, 'nothing goes over the network');
  } finally {
    globalThis.fetch = original;
  }
});

test('a 2026-07-28 request needs no headers on standard input', async () => {
  const [found, unknown] = await exchange([
    JSON.stringify({ jsonrpc: '2.0', id: 'a', method: 'tools/list', params: { _meta: META } }),
    JSON.stringify({ jsonrpc: '2.0', id: 'b', method: 'resources/list', params: { _meta: META } }),
  ]);
  assert.equal(found.result.resultType, 'complete');
  assert.equal(found.result.tools.length, TOOLS.length);
  assert.equal(unknown.error.code, -32601);
  // A wrong revision is still refused.
  const [wrong] = await exchange([JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: { _meta: { ...META, 'io.modelcontextprotocol/protocolVersion': '2099-01-01' } } })]);
  assert.equal(wrong.error.code, -32022);
});

test('a line that is not JSON gets a parse error with no id, and the server goes on', async () => {
  const [bad, batch, ping] = await exchange(['{not json', '[]', ask(7, 'ping')]);
  assert.equal(bad.id, null);
  assert.equal(bad.error.code, -32700);
  assert.equal(batch.error.code, -32600);
  assert.deepEqual(ping, { jsonrpc: '2.0', id: 7, result: {} });
});

test('a planned circuit links to circuitplan.com, where the build opens', async () => {
  const { doubts: _, ...blinker } = JSON.parse(readFileSync(new URL('../../fixtures/circuits/ne555-blinker.json', import.meta.url), 'utf8'));
  const [planned] = await exchange([ask(1, 'tools/call', { name: 'plan_breadboard', arguments: { circuit: blinker } })]);
  assert.equal(planned.result.isError, undefined);
  assert.ok(planned.result.structuredContent.link.startsWith(`${SITE}/#/c/`));
});

// The server on standard input and output, from the repository: `node mcp/cli.ts mcp`.
const cli = fileURLToPath(new URL('../../mcp/cli.ts', import.meta.url));

function run(args: string[], input = '') {
  return new Promise<{ code: number | null; out: string; err: string }>((resolve, reject) => {
    const child = spawn(process.execPath, [cli, ...args], { stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    child.stdout.on('data', (c: Buffer) => (out += c.toString('utf8')));
    child.stderr.on('data', (c: Buffer) => (err += c.toString('utf8')));
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, out, err }));
    child.stdin.end(input);
  });
}

test('`circuitplan mcp` serves the tools on standard input and output', async () => {
  const { code, out } = await run(['mcp'], `${ask(1, 'tools/list')}\n${ask(2, 'tools/call', { name: 'find_part', arguments: { query: 'LM358' } })}\n`);
  assert.equal(code, 0);
  const answers = out.trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(answers.length, 2);
  assert.equal(answers[0].result.tools.length, TOOLS.length);
  assert.ok(answers[1].result.structuredContent.parts.length > 0);
});

test('`circuitplan` alone says how to use it, and --version gives the version', async () => {
  const pkg = JSON.parse(readFileSync(new URL('../../mcp/package.json', import.meta.url), 'utf8'));
  const help = await run([]);
  assert.equal(help.code, 0);
  assert.match(help.out, /circuitplan mcp/);
  assert.equal((await run(['--version'])).out.trim(), pkg.version);
  assert.equal((await run(['serve'])).code, 1);
});

test('the mcp package is private, builds plain JavaScript, and matches the repository', () => {
  const pkg = JSON.parse(readFileSync(new URL('../../mcp/package.json', import.meta.url), 'utf8'));
  const root = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.name, 'circuitplan');
  assert.equal(pkg.private, true, 'never published by accident');
  assert.deepEqual(pkg.bin, { circuitplan: 'dist/circuitplan.js' });
  assert.deepEqual(pkg.files, ['dist']);
  assert.equal(pkg.version, root.version);
  assert.equal(pkg.license, root.license);
  assert.equal(pkg.dependencies, undefined, 'everything is in the one built file');
  assert.match(pkg.scripts.prepack, /build\.ts/);
  assert.ok(!root.workspaces.includes('mcp'), 'not a workspace, so the site deploy does not install it');
  assert.ok(readFileSync(cli, 'utf8').startsWith('#!/usr/bin/env node\n'));
});
