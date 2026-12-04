// The built-in reader. A picture comes in, a vision model says what is drawn on it, and the
// answer goes back as it is: the site checks it against the catalog. The key stays here. The
// picture is passed on and forgotten: nothing is stored and nothing of it is logged.

import Anthropic from '@anthropic-ai/sdk';
import { READING_PROMPT, READING_SCHEMA } from '../core/src/reading-prompt.ts';
import type { ReadAnswer, ReadError, ReadStatus } from './protocol.ts';

export interface ReadEnv {
  ANTHROPIC_API_KEY?: string;
  // Which model looks first, and which one looks again when the first left something unclear.
  READ_MODEL?: string;
  READ_EFFORT?: string;
  SECOND_MODEL?: string;
  SECOND_EFFORT?: string;
  READS_PER_NETWORK?: string;
  READS_PER_DAY?: string;
}

export interface ReadOptions {
  // Takes one of today's reads. False when there are none left.
  take: () => Promise<boolean>;
  fetch?: typeof fetch;
  log?: (line: string) => void;
}

type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max';
const EFFORTS: readonly string[] = ['low', 'medium', 'high', 'xhigh', 'max'];
const effort = (text: string | undefined, or: Effort): Effort => (EFFORTS.includes(text ?? '') ? (text as Effort) : or);

// The cheapest model that reads pictures well. The second look is the same model thinking longer.
export const MODEL = 'claude-haiku-5-5';

export const looksFrom = (env: ReadEnv) => ({
  1: { model: env.READ_MODEL || MODEL, effort: effort(env.READ_EFFORT, 'medium') },
  2: { model: env.SECOND_MODEL || MODEL, effort: effort(env.SECOND_EFFORT, 'high') },
});

// Room for the thinking and for the longest schematic.
const MAX_TOKENS = 16_000;
// The site sends a JPEG of at most 1600 pixels a side, which is well under this.
const MAX_IMAGE = 3_000_000;
const TIMEOUT = 110_000;

// The shape the answer must have. The provider doesn't take limits on numbers; checkReading() has them.
function plain(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(plain);
  if (schema === null || typeof schema !== 'object') return schema;
  return Object.fromEntries(
    Object.entries(schema)
      .filter(([key, value]) => !((key === 'minimum' || key === 'maximum') && typeof value === 'number'))
      .map(([key, value]) => [key, plain(value)]),
  );
}
export const ANSWER_SHAPE = plain(READING_SCHEMA) as Record<string, unknown>;

const STATUS: Record<ReadError, number> = { off: 503, limit: 429, busy: 503, unreadable: 422, 'bad-request': 400, failed: 502 };

const answer = (body: ReadAnswer | ReadStatus, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
const fail = (error: ReadError) => answer({ error }, STATUS[error]);

// Only the site itself may ask: another site's page can't spend the credit through its visitors.
function fromHere(request: Request): boolean {
  const site = request.headers.get('sec-fetch-site');
  if (site !== null && site !== 'same-origin') return false;
  const origin = request.headers.get('origin');
  if (origin === null) return true;
  try {
    return new URL(origin).host === new URL(request.url).host;
  } catch {
    return false;
  }
}

async function pictureIn(request: Request): Promise<{ image: string; look: 1 | 2 } | undefined> {
  if (!request.headers.get('content-type')?.startsWith('application/json')) return undefined;
  if (Number(request.headers.get('content-length') ?? 0) > MAX_IMAGE + 200) return undefined;
  let body: { image?: unknown; look?: unknown };
  try {
    body = await request.json();
  } catch {
    return undefined;
  }
  const { image, look } = body ?? {};
  // "/9j/" is how every JPEG starts in base64.
  if (typeof image !== 'string' || image.length > MAX_IMAGE || !image.startsWith('/9j/') || !/^[A-Za-z0-9+/]+={0,2}$/.test(image)) return undefined;
  return { image, look: look === 2 ? 2 : 1 };
}

// Why the provider said no, in the few ways the student can do something about.
function reason(e: unknown): ReadError {
  if (e instanceof Anthropic.APIError) {
    if (e.status === 429 || e.status === 529 || e.status === 503) return 'busy';
    // No credit, a wrong key, or a model the key can't use.
    if (e.status === 401 || e.status === 402 || e.status === 403 || e.status === 404) return 'off';
    if (e.status === 400) return /credit balance/i.test(e.message) ? 'off' : 'failed';
  }
  return 'failed';
}

export async function handleRead(request: Request, env: ReadEnv, options: ReadOptions): Promise<Response> {
  const key = env.ANTHROPIC_API_KEY?.trim();
  if (request.method === 'GET') return answer({ ready: !!key });
  if (request.method !== 'POST') return answer({ error: 'bad-request' }, 405);
  if (!fromHere(request)) return answer({ error: 'bad-request' }, 403);
  if (!key) return fail('off');
  const picture = await pictureIn(request);
  if (!picture) return fail('bad-request');
  if (!(await options.take())) return fail('limit');

  const { model, effort } = looksFrom(env)[picture.look];
  const started = Date.now();
  try {
    // The address and the key are named here, so that nothing else set on the machine can stand in for them.
    const client = new Anthropic({ baseURL: 'https://api.anthropic.com', apiKey: key, authToken: null, fetch: options.fetch, maxRetries: 1, timeout: TIMEOUT });
    const message = await client.messages.create(
      {
        model,
        max_tokens: MAX_TOKENS,
        system: [{ type: 'text', text: READING_PROMPT, cache_control: { type: 'ephemeral' } }],
        messages: [
          {
            role: 'user',
            content: [
              { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: picture.image } },
              { type: 'text', text: 'Read this schematic. If the picture is not a schematic, give empty lists.' },
            ],
          },
        ],
        output_config: { effort, format: { type: 'json_schema', schema: ANSWER_SHAPE } },
      },
      { signal: request.signal },
    );
    const { usage } = message;
    const cached = (usage.cache_read_input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0);
    options.log?.(`read by ${model} (${effort}): ${usage.input_tokens} in, ${cached} cached, ${usage.output_tokens} out, ${((Date.now() - started) / 1000).toFixed(1)} s, ${message.stop_reason}`);
    if (message.stop_reason !== 'end_turn') return fail('unreadable');
    const text = message.content.find((b) => b.type === 'text')?.text ?? '';
    try {
      return answer({ reading: JSON.parse(text) });
    } catch {
      return fail('unreadable');
    }
  } catch (e) {
    const why = reason(e);
    // For whoever runs the site. The provider's message names neither the key nor the picture.
    options.log?.(`read failed (${why}): ${e instanceof Error ? e.message : 'unknown'}`);
    return fail(why);
  }
}
