// The built-in reader. A picture comes in, a vision model says what is drawn on it, and the
// answer goes back as it is: the site checks it against the catalog. The key stays here. The
// picture is passed on and forgotten: nothing is stored and nothing of it is logged. (A photo that
// someone chooses to give comes another way: keep.ts.)

import Anthropic from '@anthropic-ai/sdk';
import { READING_PROMPT, READING_SCHEMA, TURN_PROMPT, TURN_SCHEMA } from '../core/src/reading-prompt.ts';
import type { Look, ReadAnswer, ReadError, ReadStatus } from './protocol.ts';

export interface ReadEnv {
  ANTHROPIC_API_KEY?: string;
  // Which model takes the two cheap looks, and which one looks closer when those differ.
  READ_MODEL?: string;
  READ_EFFORT?: string;
  CLOSER_MODEL?: string;
  CLOSER_EFFORT?: string;
  CENTS_PER_NETWORK?: string;
  CENTS_PER_DAY?: string;
}

export interface ReadOptions {
  // Takes what a look costs from what there is to spend today. False when not enough is left.
  take: (look: Look) => Promise<boolean>;
  // There is a place for photos that people choose to give.
  keep?: boolean;
  fetch?: typeof fetch;
  log?: (line: string) => void;
}

type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max';
const EFFORTS: readonly string[] = ['low', 'medium', 'high', 'xhigh', 'max'];
const effort = (text: string | undefined, or: Effort): Effort => (EFFORTS.includes(text ?? '') ? (text as Effort) : or);

// The cheap model reads simple schematics right and mixes up wires in crowded ones, not the same way
// every time. The other one is ten times the price, and right more often.
export const MODEL = 'claude-haiku-5-5';
export const CLOSER_MODEL = 'claude-sonnet-5-5';

export function looksFrom(env: ReadEnv): Record<Look, { model: string; effort: Effort }> {
  const cheap = { model: env.READ_MODEL || MODEL, effort: effort(env.READ_EFFORT, 'medium') };
  // Which way a page lies needs little thought.
  return { 0: { model: cheap.model, effort: 'low' }, 1: cheap, 2: cheap, 3: { model: env.CLOSER_MODEL || CLOSER_MODEL, effort: effort(env.CLOSER_EFFORT, 'high') } };
}

// The second look is asked in other words, so that it goes about it another way.
export const ASK: Record<Look, string> = {
  0: 'Which way does the page lie?',
  1: 'Read this schematic.',
  2: 'Read this schematic. Go pin by pin: follow the line from each pin to every place it ends.',
  3: 'Read this schematic. Go pin by pin: follow the line from each pin to every place it ends.',
};

// Room for the thinking and for the longest schematic.
const MAX_TOKENS = 16_000;
const MAX_TOKENS_TURN = 4_000;
// The site sends a JPEG of at most 2000 pixels a side, which is well under this.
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
export const TURN_SHAPE = TURN_SCHEMA as unknown as Record<string, unknown>;

const STATUS: Record<ReadError, number> = { off: 503, limit: 429, busy: 503, unreadable: 422, 'bad-request': 400, failed: 502 };

const answer = (body: ReadAnswer | ReadStatus, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
const fail = (error: ReadError) => answer({ error }, STATUS[error]);

// Only the site itself may ask: another site's page can't spend the credit through its visitors.
export function fromHere(request: Request): boolean {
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

async function pictureIn(request: Request): Promise<{ image: string; look: Look } | undefined> {
  if (!request.headers.get('content-type')?.startsWith('application/json')) return undefined;
  if (Number(request.headers.get('content-length') ?? 0) > MAX_IMAGE + 200) return undefined;
  let body: { image?: unknown; look?: unknown };
  try {
    body = await request.json();
  } catch {
    return undefined;
  }
  const { image, look } = body ?? {};
  // "/9j/" is how every JPEG starts in base64. The rest is left to the provider: there is little time here to look through it.
  if (typeof image !== 'string' || image.length > MAX_IMAGE || !image.startsWith('/9j/')) return undefined;
  return { image, look: look === 0 || look === 2 || look === 3 ? look : 1 };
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
  if (request.method === 'GET') return answer({ ready: !!key, keep: !!options.keep });
  if (request.method !== 'POST') return answer({ error: 'bad-request' }, 405);
  if (!fromHere(request)) return answer({ error: 'bad-request' }, 403);
  if (!key) return fail('off');
  const picture = await pictureIn(request);
  if (!picture) return fail('bad-request');
  if (!(await options.take(picture.look))) return fail('limit');

  const { model, effort } = looksFrom(env)[picture.look];
  const quick = picture.look === 0;
  const started = Date.now();
  try {
    // The address and the key are named here, so that nothing else set on the machine can stand in for them.
    const client = new Anthropic({ baseURL: 'https://api.anthropic.com', apiKey: key, authToken: null, fetch: options.fetch, maxRetries: 1, timeout: TIMEOUT });
    const message = await client.messages.create(
      {
        model,
        max_tokens: quick ? MAX_TOKENS_TURN : MAX_TOKENS,
        system: quick ? TURN_PROMPT : [{ type: 'text', text: READING_PROMPT, cache_control: { type: 'ephemeral' } }],
        messages: [
          {
            role: 'user',
            content: [
              { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: picture.image } },
              { type: 'text', text: quick ? ASK[0] : `${ASK[picture.look]} If the picture is not a schematic, give empty lists.` },
            ],
          },
        ],
        output_config: { effort, format: { type: 'json_schema', schema: quick ? TURN_SHAPE : ANSWER_SHAPE } },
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
