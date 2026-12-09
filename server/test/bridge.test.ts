import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { IncomingHttpHeaders } from 'node:http';
import type { AddressInfo } from 'node:net';
import { PassThrough } from 'node:stream';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { bridgeStdio, USER_AGENT } from '../../mcp/bridge.ts';
import { readCatalogFiles } from '../catalog-files.ts';
import { handleMcp } from '../mcp.ts';
import { PROTOCOL } from '../rpc.ts';
import { libraryFrom, TOOLS } from '../tools.ts';

const library = libraryFrom(readCatalogFiles());
const pkg = JSON.parse(readFileSync(new URL('../../mcp/package.json', import.meta.url), 'utf8'));
const root = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
const cli = fileURLToPath(new URL('../../mcp/cli.ts', import.meta.url));

// A server on this computer that answers as `answer` says, and notes what each request carried.
async function serve(answer: (request: Request) => Promise<Response>) {
  const seen: { headers: IncomingHttpHeaders; body: any }[] = [];
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const body = Buffer.concat(chunks).toString('utf8');
    seen.push({ headers: req.headers, body: body ? JSON.parse(body) : undefined });
    const headers = new Headers();
    for (const [name, value] of Object.entries(req.headers)) if (typeof value === 'string') headers.set(name, value);
    const response = await answer(new Request(`http://localhost${req.url}`, { method: req.method, headers, body: body || undefined }));
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(await response.text());
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`;
  return { url, seen, close: () => new Promise<void>((resolve) => server.close(() => resolve())) };
}

// CircuitPlan's own HTTP transport, as at circuitplan.com/mcp.
const circuitplan = () => serve((request) => handleMcp(request, { library: async () => library, take: async () => true }));

// The bridge in this process: a line in, and every line it writes out, until `until` lines have come.
function bridged(url: string) {
  const input = new PassThrough();
  const output = new PassThrough();
  const lines: any[] = [];
  let waiting: { count: number; resolve: () => void } | undefined;
  output.on('data', (chunk: Buffer) => {
    for (const line of chunk.toString('utf8').split('\n').filter(Boolean)) lines.push(JSON.parse(line));
    if (waiting && lines.length >= waiting.count) waiting.resolve();
  });
  const done = bridgeStdio(input, output, url);
  return {
    lines,
    send: (message: unknown) => input.write(`${JSON.stringify(message)}\n`),
    raw: (line: string) => input.write(`${line}\n`),
    until: (count: number) => new Promise<void>((resolve) => (lines.length >= count ? resolve() : (waiting = { count, resolve }))),
    close: async () => {
      input.end();
      await done;
    },
  };
}

const META = { 'io.modelcontextprotocol/protocolVersion': PROTOCOL, 'io.modelcontextprotocol/clientCapabilities': {} };

test('the bridge passes each message to the server as it is, and its answer back', async () => {
  const server = await circuitplan();
  const bridge = bridged(server.url);
  try {
    bridge.send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } } });
    await bridge.until(1);
    assert.equal(bridge.lines[0].result.protocolVersion, '2025-06-18');
    bridge.send({ jsonrpc: '2.0', method: 'notifications/initialized' });
    bridge.send({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
    bridge.send({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'find_part', arguments: { query: 'NE555' } } });
    // A 2026-07-28 request: the server wants its method and tool in headers too, and refuses it otherwise.
    bridge.send({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'find_part', arguments: { query: 'LM358' }, _meta: META } });
    await bridge.until(4);
    await bridge.close();

    // The notification gets nothing back.
    const byId = new Map(bridge.lines.map((l) => [l.id, l]));
    assert.equal(bridge.lines.length, 4);
    assert.equal(byId.get(2).result.tools.length, TOOLS.length);
    assert.equal(byId.get(3).result.structuredContent.parts[0].id, 'NE555P');
    assert.equal(byId.get(4).result.resultType, 'complete');
    assert.equal(byId.get(4).result.structuredContent.parts[0].id, 'LM358P');

    // What went over the wire: each message as the client wrote it, and nothing about the user.
    assert.equal(server.seen.length, 5);
    for (const { headers } of server.seen) {
      assert.equal(headers['user-agent'], USER_AGENT);
      assert.equal(headers['content-type'], 'application/json');
      assert.equal(headers.origin, undefined);
      assert.equal(headers.cookie, undefined);
    }
    assert.equal(USER_AGENT, `circuitplan-mcp/${pkg.version}`);
    const sent = (id: number) => server.seen.find((s) => s.body.id === id)!;
    assert.equal(sent(1).headers['mcp-protocol-version'], undefined);
    assert.equal(sent(2).headers['mcp-protocol-version'], '2025-06-18');
    assert.equal(sent(4).headers['mcp-protocol-version'], PROTOCOL);
    assert.equal(sent(4).headers['mcp-method'], 'tools/call');
    assert.equal(sent(4).headers['mcp-name'], 'find_part');
    assert.deepEqual(sent(3).body.params, { name: 'find_part', arguments: { query: 'NE555' } });
  } finally {
    await server.close();
  }
});

test('an answer that comes as an event stream is passed on message by message', async () => {
  const server = await serve(async (request) => {
    const { id } = (await request.json()) as { id?: number };
    if (id === undefined) return new Response(null, { status: 202 });
    const progress = { jsonrpc: '2.0', method: 'notifications/progress', params: { progressToken: 'p', progress: 1 } };
    const result = { jsonrpc: '2.0', id, result: { tools: [] } };
    return new Response(`event: message\ndata: ${JSON.stringify(progress)}\n\nevent: message\r\ndata: ${JSON.stringify(result)}\r\n\r\n`, { headers: { 'content-type': 'text/event-stream' } });
  });
  const bridge = bridged(server.url);
  try {
    bridge.send({ jsonrpc: '2.0', method: 'notifications/initialized' });
    bridge.send({ jsonrpc: '2.0', id: 'a', method: 'tools/list' });
    await bridge.until(2);
    await bridge.close();
    assert.deepEqual(
      bridge.lines.map((l) => l.method ?? l.id),
      ['notifications/progress', 'a'],
    );
  } finally {
    await server.close();
  }
});

test('when the server cannot be reached or says nothing, the client hears why', async () => {
  const gone = await serve(async () => new Response('no'));
  await gone.close();
  const broken = await serve(async () => new Response('<html>Bad gateway</html>', { status: 502, headers: { 'content-type': 'text/html' } }));
  try {
    for (const [url, why] of [
      [gone.url, /could not be reached/],
      [broken.url, /answered 502/],
    ] as const) {
      const bridge = bridged(url);
      bridge.send({ jsonrpc: '2.0', id: 7, method: 'tools/list' });
      bridge.send({ jsonrpc: '2.0', method: 'notifications/initialized' });
      bridge.raw('{not json');
      await bridge.until(2);
      await bridge.close();
      const answer = bridge.lines.find((l) => l.id === 7);
      assert.equal(answer.error.code, -32603);
      assert.match(answer.error.message, why);
      assert.equal(bridge.lines.find((l) => l.id === null).error.code, -32700);
      assert.equal(bridge.lines.length, 2, 'nothing for the notification');
    }
  } finally {
    await broken.close();
  }
});

function run(args: string[], input = '', env: Record<string, string> = {}) {
  return new Promise<{ code: number | null; out: string; err: string }>((resolve, reject) => {
    const child = spawn(process.execPath, [cli, ...args], { stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, ...env } });
    let out = '';
    let err = '';
    child.stdout.on('data', (c: Buffer) => (out += c.toString('utf8')));
    child.stderr.on('data', (c: Buffer) => (err += c.toString('utf8')));
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, out, err }));
    child.stdin.end(input);
  });
}

test('`circuitplan mcp` bridges standard input to the address in CIRCUITPLAN_MCP_URL', async () => {
  const server = await circuitplan();
  try {
    const line = (id: number, method: string, params = {}) => `${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`;
    const { code, out, err } = await run(['mcp'], line(1, 'tools/list') + line(2, 'tools/call', { name: 'find_part', arguments: { query: '74HC595' } }), { CIRCUITPLAN_MCP_URL: server.url });
    assert.equal(code, 0);
    const answers = out.trim().split('\n').map((l) => JSON.parse(l));
    assert.equal(answers.find((a) => a.id === 1).result.tools.length, TOOLS.length);
    assert.match(answers.find((a) => a.id === 2).result.structuredContent.parts[0].id, /74HC595/);
    // What it does is said once, on standard error, where clients keep their logs.
    assert.match(err, new RegExp(`passing MCP messages to ${server.url.replaceAll('.', '\\.')}`));
  } finally {
    await server.close();
  }
});

test('`circuitplan` alone says how to use it and where the calls go, and --version gives the version', async () => {
  const help = await run([]);
  assert.equal(help.code, 0);
  assert.match(help.out, /circuitplan mcp/);
  assert.match(help.out, /https:\/\/circuitplan\.com\/mcp/);
  assert.equal((await run(['--version'])).out.trim(), pkg.version);
  assert.equal((await run(['serve'])).code, 1);
});

test('the npm package is the bridge alone: no catalog, checks or layout go into it', () => {
  assert.equal(pkg.name, 'circuitplan');
  assert.equal(pkg.private, undefined, 'it can be published');
  assert.deepEqual(pkg.bin, { circuitplan: 'dist/circuitplan.js' });
  assert.deepEqual(pkg.files, ['dist']);
  assert.equal(pkg.version, root.version);
  assert.equal(pkg.license, root.license);
  assert.equal(pkg.dependencies, undefined);
  assert.match(pkg.scripts.prepack, /build\.ts/);
  assert.ok(!root.workspaces.includes('mcp'), 'not a workspace, so the site deploy does not install it');
  assert.ok(readFileSync(cli, 'utf8').startsWith('#!/usr/bin/env node\n'));
  // Everything the built file is made of: Node's own modules, and the bridge's files.
  for (const file of ['cli.ts', 'bridge.ts']) {
    const source = readFileSync(new URL(`../../mcp/${file}`, import.meta.url), 'utf8');
    for (const [, from] of source.matchAll(/^import .* from '([^']+)'/gm)) assert.match(from, /^(node:|\.\/(bridge\.ts|package\.json)$)/, `${file} imports ${from}`);
  }
  // Nothing in the README calls it local or offline.
  const readme = readFileSync(new URL('../../mcp/README.md', import.meta.url), 'utf8');
  assert.doesNotMatch(readme, /offline/i);
  assert.match(readme, /Every tool call is sent to `https:\/\/circuitplan\.com\/mcp`/);
});
