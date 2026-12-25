import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readCatalogFiles } from '../catalog-files.ts';
import { handleMcp, MAX_BODY, OLDER, PROTOCOL } from '../mcp.ts';
import type { McpOptions } from '../mcp.ts';
import { libraryFrom, TOOLS } from '../tools.ts';

const URL_HERE = 'https://circuitplan.com/mcp';
const library = libraryFrom(readCatalogFiles());

function options(left = true) {
  const used = { takes: 0, lines: [] as string[] };
  const given: McpOptions = { library: async () => library, take: async () => (used.takes++, left), log: (line) => used.lines.push(line) };
  return { given, used };
}

const post = (body: unknown, headers: Record<string, string> = {}) =>
  new Request(URL_HERE, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });

async function send(request: Request, given = options().given) {
  const response = await handleMcp(request, given);
  const text = await response.text();
  return { status: response.status, headers: response.headers, json: text ? JSON.parse(text) : undefined };
}

let ids = 0;
const legacy = (method: string, params: Record<string, unknown> = {}, headers: Record<string, string> = { 'mcp-protocol-version': '2025-06-18' }) =>
  post({ jsonrpc: '2.0', id: ++ids, method, params }, headers);

const META = { 'io.modelcontextprotocol/protocolVersion': PROTOCOL, 'io.modelcontextprotocol/clientCapabilities': {}, 'io.modelcontextprotocol/clientInfo': { name: 'test', version: '1' } };
function modern(method: string, params: Record<string, unknown> = {}, headers: Record<string, string> = {}) {
  const name: Record<string, string> = typeof params.name === 'string' ? { 'mcp-name': params.name } : {};
  return post({ jsonrpc: '2.0', id: ++ids, method, params: { ...params, _meta: META } }, { 'mcp-protocol-version': PROTOCOL, 'mcp-method': method, ...name, ...headers });
}

test('a 2025 client is greeted in its own revision, and gets no session to keep', async () => {
  for (const version of OLDER) {
    const { status, headers, json } = await send(legacy('initialize', { protocolVersion: version, capabilities: {}, clientInfo: { name: 'test', version: '1' } }, {}));
    assert.equal(status, 200);
    assert.equal(json.result.protocolVersion, version);
    assert.deepEqual(json.result.capabilities, { tools: { listChanged: false } });
    assert.equal(json.result.serverInfo.name, 'circuitplan');
    assert.match(json.result.instructions, /find_part/);
    assert.equal(headers.get('mcp-session-id'), null);
  }
  // A revision it doesn't know: the newest of the older ones, for the client to take or leave.
  const { json } = await send(legacy('initialize', { protocolVersion: '2024-11-05', capabilities: {} }, {}));
  assert.equal(json.result.protocolVersion, OLDER[0]);
  assert.equal((await send(post({ jsonrpc: '2.0', method: 'notifications/initialized' }))).status, 202);
});

test('the five tools are listed, each with an object schema and nothing it would change', async () => {
  const { json } = await send(legacy('tools/list'));
  assert.deepEqual(
    json.result.tools.map((t: { name: string }) => t.name),
    ['find_part', 'check_circuit', 'plan_breadboard', 'import_schematic', 'connect_parts'],
  );
  for (const tool of json.result.tools) {
    assert.equal(tool.inputSchema.type, 'object');
    assert.ok(tool.description.length > 200, tool.name);
    assert.deepEqual(tool.annotations, { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false });
  }
  // The photo instructions are the site's own, so the two can't drift apart. Claude Code cuts a
  // tool's description after 4096 characters, so they are where it doesn't.
  assert.match((TOOLS[3].inputSchema.properties as Record<string, { description: string }>).reading.description, /Never work out a chip pin number from\s+your own knowledge/);
  for (const tool of TOOLS) assert.ok(tool.description.length <= 4096, tool.name);
  assert.equal(json.result.resultType, undefined);
});

test('a 2026-07-28 client finds out what is there without a handshake', async () => {
  const { status, json } = await send(modern('server/discover'));
  assert.equal(status, 200);
  assert.equal(json.result.resultType, 'complete');
  assert.deepEqual(json.result.supportedVersions, [PROTOCOL]);
  assert.deepEqual(json.result.capabilities, { tools: {} });
  assert.equal(json.result.cacheScope, 'public');
  assert.ok(json.result.ttlMs > 0);
  assert.equal(json.result._meta['io.modelcontextprotocol/serverInfo'].name, 'circuitplan');
  const list = await send(modern('tools/list'));
  assert.equal(list.json.result.tools.length, 5);
  assert.equal(list.json.result.cacheScope, 'public');
  const call = await send(modern('tools/call', { name: 'find_part', arguments: { query: 'NE555' } }));
  assert.equal(call.json.result.resultType, 'complete');
  assert.equal(call.json.result.structuredContent.parts[0].id, 'NE555P');
});

test('a 2026-07-28 request whose headers say something else is turned away', async () => {
  const bad = async (request: Request, code: number) => {
    const { status, json } = await send(request);
    assert.equal(status, 400);
    assert.equal(json.error.code, code);
  };
  await bad(modern('tools/list', {}, { 'mcp-method': 'tools/call' }), -32020);
  await bad(post({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: { _meta: META } }, { 'mcp-protocol-version': PROTOCOL }), -32020);
  await bad(modern('tools/call', { name: 'find_part', arguments: { query: 'x' } }, { 'mcp-name': 'plan_breadboard' }), -32020);
  await bad(modern('tools/list', {}, { 'mcp-protocol-version': '2025-11-25' }), -32020);
  await bad(post({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: { _meta: { 'io.modelcontextprotocol/protocolVersion': PROTOCOL } } }, { 'mcp-protocol-version': PROTOCOL, 'mcp-method': 'tools/list' }), -32602);
  await bad(post({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, { 'mcp-protocol-version': PROTOCOL, 'mcp-method': 'tools/list' }), -32602);

  const future = await send(post({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, { 'mcp-protocol-version': '2099-01-01' }));
  assert.equal(future.status, 400);
  assert.equal(future.json.error.code, -32022);
  assert.deepEqual(future.json.error.data, { supported: [PROTOCOL, ...OLDER], requested: '2099-01-01' });

  const unknown = await send(modern('resources/list'));
  assert.equal(unknown.status, 404);
  assert.equal(unknown.json.error.code, -32601);
});

test('a tool name that is not plain ASCII is compared once decoded', async () => {
  const name = 'find_part';
  const coded = `=?base64?${btoa(name)}?=`;
  const { status } = await send(modern('tools/call', { name, arguments: { query: 'LM741' } }, { 'mcp-name': coded }));
  assert.equal(status, 200);
});

test('anything that is not one JSON-RPC message is turned away', async () => {
  assert.equal((await send(new Request(URL_HERE))).status, 405);
  assert.equal((await send(new Request(URL_HERE, { method: 'DELETE' }))).status, 405);
  assert.equal((await send(post('{"jsonrpc":'))).json.error.code, -32700);
  assert.equal((await send(post([{ jsonrpc: '2.0', id: 1, method: 'ping' }]))).status, 400);
  assert.equal((await send(post({ id: 1, method: 'ping' }))).status, 400);
  assert.equal((await send(new Request(URL_HERE, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{}' }))).status, 415);
  assert.equal((await send(post({ jsonrpc: '2.0', id: 1, method: 'ping', params: { pad: 'x'.repeat(MAX_BODY) } }))).status, 413);
  const unknown = await send(legacy('resources/list'));
  assert.equal(unknown.status, 200);
  assert.equal(unknown.json.error.code, -32601);
  const tool = await send(legacy('tools/call', { name: 'make_coffee', arguments: {} }));
  assert.equal(tool.json.error.code, -32602);
  assert.deepEqual((await send(legacy('ping'))).json.result, {});
});

test('a page of another site cannot call it through its visitors', async () => {
  const { status } = await send(legacy('tools/list', {}, { origin: 'https://elsewhere.example' }));
  assert.equal(status, 403);
  assert.equal((await send(legacy('tools/list', {}, { origin: 'https://circuitplan.com' }))).status, 200);
  assert.equal((await send(legacy('tools/list', {}, { 'sec-fetch-site': 'cross-site' }))).status, 403);
});

test('only tool calls count against the day, and a used-up day is told to the model', async () => {
  const { given, used } = options(false);
  await send(legacy('initialize', { protocolVersion: OLDER[0], capabilities: {} }), given);
  await send(legacy('tools/list'), given);
  assert.equal(used.takes, 0);
  const { status, json } = await send(legacy('tools/call', { name: 'find_part', arguments: { query: 'NE555' } }), given);
  assert.equal(status, 200);
  assert.equal(used.takes, 1);
  assert.equal(json.result.isError, true);
  assert.match(json.result.content[0].text, /used up/);
});

test('it never calls out, and the log says which tool and how long, never what was sent', async () => {
  const before = globalThis.fetch;
  globalThis.fetch = (() => {
    throw new Error('No calls out');
  }) as typeof fetch;
  try {
    const { given, used } = options();
    const { json } = await send(legacy('tools/call', { name: 'find_part', arguments: { query: 'secret-query-NE555' } }), given);
    assert.equal(json.result.isError, undefined);
    assert.equal(used.lines.length, 1);
    assert.match(used.lines[0], /^mcp find_part: done in \d+ ms$/);
  } finally {
    globalThis.fetch = before;
  }
});

test('a catalog that cannot be loaded is said so, and nothing else breaks', async () => {
  const given: McpOptions = { library: async () => Promise.reject(new Error('gone')), take: async () => true };
  const { json } = await send(legacy('tools/call', { name: 'find_part', arguments: { query: 'NE555' } }), given);
  assert.equal(json.result.isError, true);
  assert.match(json.result.content[0].text, /catalog could not be loaded/);
  assert.equal((await send(legacy('tools/list'), given)).json.result.tools.length, 5);
});
