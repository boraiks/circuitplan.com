// CircuitPlan's MCP server on the site, at /mcp, for AI clients such as Claude, Claude Code and
// Cursor: Streamable HTTP, one POST for each message, answered with plain JSON. There is no session
// and no stream, so no Durable Object either. What each message gets is decided in rpc.ts, the same
// as on standard input and output (stdio.ts).

import { fromHere } from './read.ts';
import { answerMessage, failure, INVALID, MAX_MESSAGE, PARSE } from './rpc.ts';
import type { Reply, RpcOptions } from './rpc.ts';

export { OLDER, PROTOCOL } from './rpc.ts';
export const MAX_BODY = MAX_MESSAGE;

// Tool calls a day. Nothing here costs money, but every call takes the Worker's time, and a board
// takes a fifth of a second to lay out, a crowded one with flat wires a few seconds.
export const MCP_CAPS = { network: 500, everyone: 20_000 };

export type McpOptions = Omit<RpcOptions, 'site'>;

const HEADERS = { 'cache-control': 'no-store' };
const send = ({ status, message }: Reply, headers: Record<string, string> = {}) =>
  message === undefined ? new Response(null, { status, headers: { ...HEADERS, ...headers } }) : Response.json(message, { status, headers: HEADERS });

export async function handleMcp(request: Request, options: McpOptions): Promise<Response> {
  // A page of another site can't use its visitors to call this.
  if (!fromHere(request)) return send(failure(null, INVALID, 'Requests from other websites are not allowed.', 403));
  // Nothing is ever sent unasked, so there is no stream to open and no session to end.
  if (request.method !== 'POST') return send({ status: 405 }, { allow: 'POST' });
  if (!request.headers.get('content-type')?.startsWith('application/json')) return send(failure(null, INVALID, 'Send a JSON-RPC message as application/json.', 415));
  if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY) return send(failure(null, INVALID, 'The message is too large.', 413));
  const body = await request.text();
  if (body.length > MAX_BODY) return send(failure(null, INVALID, 'The message is too large.', 413));
  let message: unknown;
  try {
    message = JSON.parse(body);
  } catch {
    return send(failure(null, PARSE, 'The message is not JSON.', 400));
  }
  return send(await answerMessage(message, { ...options, site: new URL(request.url).origin }, request.headers));
}
