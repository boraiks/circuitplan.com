// What CircuitPlan's MCP server answers to one JSON-RPC message, whatever carried it: HTTP at /mcp on
// the site (mcp.ts), or standard input and output on one's own computer (stdio.ts, run from the
// repository by mcp/cli.ts). Its tools (tools.ts) look parts up in the verified catalog, check a circuit,
// lay it out on a breadboard, import a schematic file or a reading of a photo, and work out the wires between a
// board and its modules.
//
// Each message is answered on its own and nothing is kept between them. It never calls an AI: a
// client that reads a photo does so with its own model. Clients of the 2026-07-28 revision say on
// every request which revision they speak; older ones (2025) begin with initialize. Both are served.

import pkg from '../package.json' with { type: 'json' };
import { callTool, TOOLS } from './tools.ts';
import type { Library } from './tools.ts';

export const PROTOCOL = '2026-07-28';
export const OLDER = ['2025-11-25', '2025-06-18', '2025-03-26'];

// A schematic file at its largest, written out as JSON.
export const MAX_MESSAGE = 6_000_000;

// The tools only change with a new version.
const HOUR = 60 * 60 * 1000;

const SERVER = { name: 'circuitplan', title: 'CircuitPlan', version: pkg.version };

const INSTRUCTIONS = `CircuitPlan turns a schematic into a breadboard layout, step by step, from a catalog of parts. Chip pinouts were read from the makers' datasheets; a module's pins go by the labels printed on its board.
Never make up a part's pins: find_part gives them. From a photo or screenshot of a schematic, read it into import_schematic's "reading"; a schematic file goes to
import_schematic as it is. Then check_circuit: ask the user its questions, and tell them about every issue, doubt, danger and warning, and what was not checked. When nothing
is left to fix, plan_breadboard gives the holes, the build steps and a circuitplan.com link to the 3D build: give the user the link. Ask the user first whether row a or
row j is at the top of their breadboard, held so that its numbers grow from left to right, for its "lettering".
For a user who has a microcontroller board and modules but no schematic, connect_parts works out the wires.`;

export interface RpcOptions {
  library: () => Promise<Library>;
  // Takes one tool call from what there is today. False when that is used up.
  take: () => Promise<boolean>;
  // Where the site is, for its links: https://circuitplan.com, or the dev server.
  site: string;
  // A line for whoever runs the server: which tool, how long, how it ended. Never what was sent.
  log?: (line: string) => void;
}

// What to send back: nothing for a notification. The status is for HTTP; on standard output there is
// only the message.
export interface Reply {
  status: number;
  message?: unknown;
}

// Over HTTP, what a 2026-07-28 request says about itself in its headers must agree with its body.
// Standard input has no headers.
export interface HeaderList {
  get(name: string): string | null;
}

type Id = string | number;
type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null && !Array.isArray(x);

// JSON-RPC's codes, and the 2026-07-28 revision's own.
export const PARSE = -32700;
export const INVALID = -32600;
const NO_METHOD = -32601;
const BAD_PARAMS = -32602;
const HEADER_MISMATCH = -32020;
const UNSUPPORTED_VERSION = -32022;

export const failure = (id: Id | null, code: number, message: string, status: number, data?: unknown): Reply => ({
  status,
  message: { jsonrpc: '2.0', id, error: { code, message, ...(data === undefined ? {} : { data }) } },
});

// A header value that isn't plain ASCII comes as =?base64?...?=.
function headerText(value: string | null): string | null {
  const coded = value && /^=\?base64\?(.*)\?=$/.exec(value);
  if (!coded) return value;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(atob(coded[1]), (c) => c.charCodeAt(0)));
  } catch {
    return null;
  }
}

// The 2026-07-28 revision: a request names its revision and the client's capabilities, and over HTTP
// its headers say the same as its body.
function mismatch(method: string, params: Obj, meta: Obj, headers: HeaderList | undefined): { code: number; message: string; data?: unknown } | undefined {
  const version = meta['io.modelcontextprotocol/protocolVersion'];
  if (version !== PROTOCOL) return { code: UNSUPPORTED_VERSION, message: `Protocol version ${String(version)} is not supported.`, data: { supported: [PROTOCOL, ...OLDER], requested: version } };
  if (!isObj(meta['io.modelcontextprotocol/clientCapabilities'])) return { code: BAD_PARAMS, message: 'The request has no io.modelcontextprotocol/clientCapabilities in _meta.' };
  if (!headers) return undefined;
  if (headers.get('mcp-protocol-version') !== version) return { code: HEADER_MISMATCH, message: 'Header mismatch: MCP-Protocol-Version is not the protocol version in _meta.' };
  if (headerText(headers.get('mcp-method')) !== method) return { code: HEADER_MISMATCH, message: 'Header mismatch: Mcp-Method is not the method in the body.' };
  if (method === 'tools/call' && headerText(headers.get('mcp-name')) !== params.name) return { code: HEADER_MISMATCH, message: 'Header mismatch: Mcp-Name is not the tool in the body.' };
  return undefined;
}

async function useTool(params: Obj, options: RpcOptions): Promise<Obj> {
  const name = String(params.name);
  const args = isObj(params.arguments) ? params.arguments : {};
  const error = (text: string) => ({ content: [{ type: 'text', text }], isError: true });
  if (!(await options.take())) return error("Today's tool calls are used up, for this network or for everyone. They start again tomorrow (UTC).");
  const started = Date.now();
  let library: Library;
  try {
    library = await options.library();
  } catch {
    options.log?.(`mcp ${name}: no catalog`);
    return error('The parts catalog could not be loaded. Try again in a minute.');
  }
  try {
    const outcome = await callTool(name, args, { library, site: options.site });
    options.log?.(`mcp ${name}: ${'error' in outcome ? 'refused' : 'done'} in ${Date.now() - started} ms`);
    if ('error' in outcome) return error(outcome.error);
    return { content: [{ type: 'text', text: JSON.stringify(outcome.result) }], structuredContent: outcome.result };
  } catch (e) {
    options.log?.(`mcp ${name}: failed in ${Date.now() - started} ms (${e instanceof Error ? e.name : 'unknown'})`);
    return error('CircuitPlan could not do this, because of a fault on its side. Try again, or open the circuit on circuitplan.com.');
  }
}

// One message, already read as JSON. `headers` only over HTTP.
export async function answerMessage(message: unknown, options: RpcOptions, headers?: HeaderList): Promise<Reply> {
  if (Array.isArray(message)) return failure(null, INVALID, 'Send one message at a time.', 400);
  if (!isObj(message) || message.jsonrpc !== '2.0') return failure(null, INVALID, 'The message is not JSON-RPC 2.0.', 400);
  const { id, method } = message;
  // A notification, or an answer to a question that was never asked: noted, and nothing to say.
  if (id === undefined || typeof method !== 'string') return { status: 202 };
  if (typeof id !== 'string' && typeof id !== 'number') return failure(null, INVALID, 'The id must be a string or a number.', 400);
  const params = isObj(message.params) ? message.params : {};

  // Which revision the client speaks.
  const meta = isObj(params._meta) ? params._meta : undefined;
  const header = headers?.get('mcp-protocol-version') ?? null;
  const modern = meta !== undefined && 'io.modelcontextprotocol/protocolVersion' in meta;
  if (method !== 'initialize' && !modern && header !== null && !OLDER.includes(header)) {
    if (header === PROTOCOL) return failure(id, BAD_PARAMS, 'The request has no io.modelcontextprotocol/protocolVersion in _meta.', 400);
    return failure(id, UNSUPPORTED_VERSION, `Protocol version ${header} is not supported.`, 400, { supported: [PROTOCOL, ...OLDER], requested: header });
  }
  if (modern) {
    const wrong = mismatch(method, params, meta, headers);
    if (wrong) return failure(id, wrong.code, wrong.message, 400, wrong.data);
  }
  const answer = (result: Obj): Reply => ({
    status: 200,
    message: { jsonrpc: '2.0', id, result: modern ? { resultType: 'complete', ...result, _meta: { 'io.modelcontextprotocol/serverInfo': SERVER } } : result },
  });
  // The older revisions take a JSON-RPC error as an answer like any other.
  const refuse = (code: number, text: string) => failure(id, code, text, modern ? (code === NO_METHOD ? 404 : 400) : 200);

  switch (method) {
    case 'initialize': {
      const asked = params.protocolVersion;
      return answer({
        protocolVersion: typeof asked === 'string' && OLDER.includes(asked) ? asked : OLDER[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER,
        instructions: INSTRUCTIONS,
      });
    }
    case 'server/discover':
      return answer({ supportedVersions: [PROTOCOL], capabilities: { tools: {} }, instructions: INSTRUCTIONS, ttlMs: HOUR, cacheScope: 'public' });
    case 'ping':
      return answer({});
    case 'tools/list':
      return answer({ tools: TOOLS, ...(modern ? { ttlMs: HOUR, cacheScope: 'public' } : {}) });
    case 'tools/call':
      if (typeof params.name !== 'string' || !TOOLS.some((t) => t.name === params.name)) return refuse(BAD_PARAMS, `Unknown tool: ${String(params.name)}`);
      return answer(await useTool(params, options));
    default:
      return refuse(NO_METHOD, `Method not found: ${method}`);
  }
}
