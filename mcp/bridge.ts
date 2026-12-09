// The bridge behind `npx circuitplan mcp`: messages from an AI client on standard input are posted
// to CircuitPlan's MCP server as they are, and its answers go back on standard output. Nothing of
// CircuitPlan's own runs here: no catalog, no checks, no layout.
//
// It imports nothing but Node's own modules, so that the npm package can't carry any of the rest of
// the repository (a test sees to it).

import { createInterface } from 'node:readline';
import type { Readable, Writable } from 'node:stream';
import pkg from './package.json' with { type: 'json' };

export const SERVER = 'https://circuitplan.com/mcp';
export const USER_AGENT = `circuitplan-mcp/${pkg.version}`;
// Long enough for the largest layout, short enough that a lost connection is noticed.
const TIMEOUT = 120_000;
const VERSION_IN_META = 'io.modelcontextprotocol/protocolVersion';

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null && !Array.isArray(x);

export interface Bridge {
  url: string;
  // The revision agreed on in initialize, for a client of the 2025 revisions.
  version?: string;
  // Only if the server gives one; CircuitPlan's doesn't.
  session?: string;
}

// A header holds plain ASCII; anything else goes as =?base64?...?=, as MCP says.
function headerValue(text: string): string {
  if (/^[\x20-\x7e]*$/.test(text) && text.trim() === text) return text;
  const bytes = new TextEncoder().encode(text);
  return `=?base64?${btoa(String.fromCharCode(...bytes))}?=`;
}

// What the HTTP transport wants beside the body: the revision, and in the 2026-07-28 revision the
// method and the tool. Nothing about who is asking.
export function headersFor(message: unknown, bridge: Bridge): Record<string, string> {
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    accept: 'application/json, text/event-stream',
    'user-agent': USER_AGENT,
  };
  if (bridge.session) headers['mcp-session-id'] = bridge.session;
  if (!isObj(message)) return headers;
  const params = isObj(message.params) ? message.params : {};
  const meta = isObj(params._meta) ? params._meta : {};
  const stated = typeof meta[VERSION_IN_META] === 'string' ? (meta[VERSION_IN_META] as string) : undefined;
  const version = stated ?? (message.method === 'initialize' ? undefined : bridge.version);
  if (version) headers['mcp-protocol-version'] = version;
  if (stated && typeof message.method === 'string') {
    headers['mcp-method'] = headerValue(message.method);
    const name = message.method === 'resources/read' ? params.uri : params.name;
    if (typeof name === 'string' && ['tools/call', 'prompts/get', 'resources/read'].includes(message.method)) headers['mcp-name'] = headerValue(name);
  }
  return headers;
}

const failure = (id: unknown, message: string) => ({
  jsonrpc: '2.0',
  id: typeof id === 'string' || typeof id === 'number' ? id : null,
  error: { code: -32603, message },
});

// The messages of an event stream, one per event, as they arrive.
async function* events(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  const dataOf = (block: string) =>
    block
      .split(/\r?\n/)
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).replace(/^ /, ''))
      .join('\n');
  let buffer = '';
  for (;;) {
    const { done, value } = await reader.read();
    buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
    for (let end = buffer.search(/\r?\n\r?\n/); end >= 0; end = buffer.search(/\r?\n\r?\n/)) {
      const data = dataOf(buffer.slice(0, end));
      buffer = buffer.slice(end).replace(/^\r?\n\r?\n/, '');
      if (data) yield data;
    }
    if (done) break;
  }
  const data = dataOf(buffer);
  if (data) yield data;
}

// Posts one line from the client, and passes on every message the answer holds.
export async function forward(line: string, bridge: Bridge, send: (message: unknown) => void): Promise<void> {
  let message: unknown;
  try {
    message = JSON.parse(line);
  } catch {
    send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'The message is not JSON.' } });
    return;
  }
  const id = isObj(message) ? message.id : undefined;
  const asks = isObj(message) && id !== undefined && typeof message.method === 'string';
  let response: Response;
  try {
    response = await fetch(bridge.url, { method: 'POST', headers: headersFor(message, bridge), body: line, signal: AbortSignal.timeout(TIMEOUT) });
  } catch (e) {
    const why = e instanceof Error && e.name === 'TimeoutError' ? 'it took too long to answer' : 'it could not be reached';
    if (asks) send(failure(id, `CircuitPlan's MCP server at ${bridge.url} did not answer: ${why}. Try again in a minute.`));
    return;
  }
  bridge.session = response.headers.get('mcp-session-id') ?? bridge.session;
  // A notification, or an answer from the client: taken, with nothing to say.
  if (response.status === 202 || response.status === 204) return;

  let answered = false;
  const pass = (text: string) => {
    let reply: unknown;
    try {
      reply = JSON.parse(text);
    } catch {
      return;
    }
    if (isObj(reply) && asks && reply.id === id) {
      answered = true;
      if (isObj(message) && message.method === 'initialize' && isObj(reply.result) && typeof reply.result.protocolVersion === 'string') bridge.version = reply.result.protocolVersion;
    }
    send(reply);
  };
  if ((response.headers.get('content-type') ?? '').includes('text/event-stream') && response.body) {
    for await (const data of events(response.body)) pass(data);
  } else {
    pass(await response.text());
  }
  if (asks && !answered) send(failure(id, `CircuitPlan's MCP server at ${bridge.url} answered ${response.status}, with nothing to pass on.`));
}

// Reads the client's messages until it closes standard input. Each is answered as soon as the
// server has, so that a long layout doesn't hold up a ping.
export async function bridgeStdio(input: Readable, output: Writable, url: string): Promise<void> {
  const bridge: Bridge = { url };
  const send = (message: unknown) => void output.write(`${JSON.stringify(message)}\n`);
  const pending: Promise<void>[] = [];
  for await (const line of createInterface({ input, crlfDelay: Infinity })) {
    if (line.trim()) pending.push(forward(line, bridge, send));
  }
  await Promise.all(pending);
}
