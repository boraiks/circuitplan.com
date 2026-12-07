// CircuitPlan as an MCP server at /mcp, for AI clients such as Claude, Claude Code and Cursor. Its
// tools (tools.ts) look parts up in the verified catalog, check a circuit, lay it out on a
// breadboard and import a schematic file or a reading of a photo.
//
// Each request is answered on its own and nothing is kept between them, so there is no session and
// no Durable Object. It never calls an AI: a client that reads a photo does so with its own model.
// Clients of the 2026-07-28 revision say on every request which revision they speak; older ones
// (2025) begin with initialize. Both are served.

import pkg from '../package.json' with { type: 'json' };
import { fromHere } from './read.ts';
import { callTool, TOOLS } from './tools.ts';
import type { Library } from './tools.ts';

export const PROTOCOL = '2026-07-28';
export const OLDER = ['2025-11-25', '2025-06-18', '2025-03-26'];

// Tool calls a day. Nothing here costs money, but every call takes the Worker's time, and a board
// can take a fifth of a second to lay out.
export const MCP_CAPS = { network: 500, everyone: 20_000 };

// A schematic file at its largest, written out as JSON.
export const MAX_BODY = 6_000_000;

// The tools only change with the site.
const HOUR = 60 * 60 * 1000;

const SERVER = { name: 'circuitplan', title: 'CircuitPlan', version: pkg.version };

export const INSTRUCTIONS = `CircuitPlan turns a schematic into a breadboard layout, step by step, from a catalog of parts whose pinouts were read from the makers' datasheets.
Never make up a part's pins: find_part gives them. From a photo or screenshot of a schematic, read it into import_schematic's "reading"; a schematic file goes to
import_schematic as it is. Then check_circuit, and tell the user about every issue, doubt, danger and warning. When nothing is left to fix, plan_breadboard gives the
holes, the build steps and a circuitplan.com link to the 3D build: give the user the link.`;

export interface McpOptions {
  library: () => Promise<Library>;
  // Takes one tool call from what there is today. False when that is used up.
  take: () => Promise<boolean>;
  // A line for whoever runs the site: which tool, how long, how it ended. Never what was sent.
  log?: (line: string) => void;
}

type Id = string | number;
type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null && !Array.isArray(x);

const HEADERS = { 'cache-control': 'no-store' };
const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: HEADERS });
const nothing = (status: number, headers: Record<string, string> = {}) => new Response(null, { status, headers: { ...HEADERS, ...headers } });

// JSON-RPC's codes, and the 2026-07-28 revision's own.
const PARSE = -32700;
const INVALID = -32600;
const NO_METHOD = -32601;
const BAD_PARAMS = -32602;
const HEADER_MISMATCH = -32020;
const UNSUPPORTED_VERSION = -32022;

const failure = (id: Id | null, code: number, message: string, status: number, data?: unknown) =>
  reply({ jsonrpc: '2.0', id, error: { code, message, ...(data === undefined ? {} : { data }) } }, status);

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

// The 2026-07-28 revision: what a request says about itself must agree with its headers.
function mismatch(request: Request, method: string, params: Obj, meta: Obj): { code: number; message: string; data?: unknown } | undefined {
  const version = meta['io.modelcontextprotocol/protocolVersion'];
  if (version !== PROTOCOL) return { code: UNSUPPORTED_VERSION, message: `Protocol version ${String(version)} is not supported.`, data: { supported: [PROTOCOL, ...OLDER], requested: version } };
  if (!isObj(meta['io.modelcontextprotocol/clientCapabilities'])) return { code: BAD_PARAMS, message: 'The request has no io.modelcontextprotocol/clientCapabilities in _meta.' };
  if (request.headers.get('mcp-protocol-version') !== version) return { code: HEADER_MISMATCH, message: 'Header mismatch: MCP-Protocol-Version is not the protocol version in _meta.' };
  if (headerText(request.headers.get('mcp-method')) !== method) return { code: HEADER_MISMATCH, message: 'Header mismatch: Mcp-Method is not the method in the body.' };
  if (method === 'tools/call' && headerText(request.headers.get('mcp-name')) !== params.name) return { code: HEADER_MISMATCH, message: 'Header mismatch: Mcp-Name is not the tool in the body.' };
  return undefined;
}

async function useTool(params: Obj, options: McpOptions, site: string): Promise<Obj> {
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
    const outcome = await callTool(name, args, { library, site });
    options.log?.(`mcp ${name}: ${'error' in outcome ? 'refused' : 'done'} in ${Date.now() - started} ms`);
    if ('error' in outcome) return error(outcome.error);
    return { content: [{ type: 'text', text: JSON.stringify(outcome.result) }], structuredContent: outcome.result };
  } catch (e) {
    options.log?.(`mcp ${name}: failed in ${Date.now() - started} ms (${e instanceof Error ? e.name : 'unknown'})`);
    return error('CircuitPlan could not do this, because of a fault on its side. Try again, or open the circuit on circuitplan.com.');
  }
}

export async function handleMcp(request: Request, options: McpOptions): Promise<Response> {
  // A page of another site can't use its visitors to call this.
  if (!fromHere(request)) return failure(null, INVALID, 'Requests from other websites are not allowed.', 403);
  // Nothing is ever sent unasked, so there is no stream to open and no session to end.
  if (request.method !== 'POST') return nothing(405, { allow: 'POST' });
  if (!request.headers.get('content-type')?.startsWith('application/json')) return failure(null, INVALID, 'Send a JSON-RPC message as application/json.', 415);
  if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY) return failure(null, INVALID, 'The message is too large.', 413);
  const body = await request.text();
  if (body.length > MAX_BODY) return failure(null, INVALID, 'The message is too large.', 413);

  let message: unknown;
  try {
    message = JSON.parse(body);
  } catch {
    return failure(null, PARSE, 'The message is not JSON.', 400);
  }
  if (Array.isArray(message)) return failure(null, INVALID, 'Send one message at a time.', 400);
  if (!isObj(message) || message.jsonrpc !== '2.0') return failure(null, INVALID, 'The message is not JSON-RPC 2.0.', 400);
  const { id, method } = message;
  // A notification, or an answer to a question that was never asked: noted, and nothing to say.
  if (id === undefined || typeof method !== 'string') return nothing(202);
  if (typeof id !== 'string' && typeof id !== 'number') return failure(null, INVALID, 'The id must be a string or a number.', 400);
  const params = isObj(message.params) ? message.params : {};

  // Which revision the client speaks.
  const meta = isObj(params._meta) ? params._meta : undefined;
  const header = request.headers.get('mcp-protocol-version');
  const modern = meta !== undefined && 'io.modelcontextprotocol/protocolVersion' in meta;
  if (method !== 'initialize' && !modern && header !== null && !OLDER.includes(header)) {
    if (header === PROTOCOL) return failure(id, BAD_PARAMS, 'The request has no io.modelcontextprotocol/protocolVersion in _meta.', 400);
    return failure(id, UNSUPPORTED_VERSION, `Protocol version ${header} is not supported.`, 400, { supported: [PROTOCOL, ...OLDER], requested: header });
  }
  if (modern) {
    const wrong = mismatch(request, method, params, meta);
    if (wrong) return failure(id, wrong.code, wrong.message, 400, wrong.data);
  }
  const answer = (result: Obj) =>
    reply({ jsonrpc: '2.0', id, result: modern ? { resultType: 'complete', ...result, _meta: { 'io.modelcontextprotocol/serverInfo': SERVER } } : result });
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
      return answer(await useTool(params, options, new URL(request.url).origin));
    default:
      return refuse(NO_METHOD, `Method not found: ${method}`);
  }
}
