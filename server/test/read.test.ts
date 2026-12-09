import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ANSWER_SHAPE, CLOSER_MODEL, handleRead, looksFrom, MODEL, TURN_SHAPE } from '../read.ts';
import type { ReadEnv } from '../read.ts';

const KEY = 'test-key-not-real';
const JPEG = '/9j/4AAQSkZJRg==';
const URL_HERE = 'https://example.test/api/read';

interface Sent {
  url: string;
  headers: Headers;
  body: Record<string, any>;
}

// A provider that answers with what the test says, and remembers what it was asked.
function provider(status: number, body: unknown) {
  const sent: Sent[] = [];
  const fake = (async (url: unknown, init?: RequestInit) => {
    sent.push({ url: String(url), headers: new Headers(init?.headers), body: JSON.parse(String(init?.body)) });
    return Response.json(body, { status, headers: { 'retry-after-ms': '1' } });
  }) as typeof fetch;
  return { sent, fake };
}

const message = (text: string, stop_reason = 'end_turn') => ({
  id: 'msg_1',
  type: 'message',
  role: 'assistant',
  model: MODEL,
  content: [
    { type: 'thinking', thinking: '', signature: 's' },
    { type: 'text', text },
  ],
  stop_reason,
  stop_sequence: null,
  usage: { input_tokens: 2500, output_tokens: 900, cache_read_input_tokens: 1800, cache_creation_input_tokens: 0 },
});

const post = (body: unknown, headers: Record<string, string> = {}) =>
  new Request(URL_HERE, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });

const READING = { parts: [], nets: [], supplies: [] };

async function ask(request: Request, { env = { ANTHROPIC_API_KEY: KEY } as ReadEnv, status = 200, body = message(JSON.stringify(READING)) as unknown, left = true } = {}) {
  const { sent, fake } = provider(status, body);
  let taken = 0;
  const log: string[] = [];
  const response = await handleRead(request, env, { take: async () => (taken++, left), fetch: fake, log: (line) => log.push(line) });
  return { status: response.status, json: await response.json(), headers: response.headers, sent, taken, log };
}

test('GET says if the reader is on, and never spends anything', async () => {
  const on = await ask(new Request(URL_HERE));
  assert.deepEqual(on.json, { ready: true, keep: false });
  for (const env of [{}, { ANTHROPIC_API_KEY: '' }, { ANTHROPIC_API_KEY: '  ' }]) assert.deepEqual((await ask(new Request(URL_HERE), { env })).json, { ready: false, keep: false });
  assert.equal(on.sent.length, 0);
  assert.equal(on.taken, 0);
});

test('a picture is read by the cheap model, in the shape the site checks', async () => {
  const { status, json, sent, taken, headers } = await ask(post({ image: JPEG, look: 1 }));
  assert.equal(status, 200);
  assert.deepEqual(json, { reading: READING });
  assert.equal(headers.get('cache-control'), 'no-store');
  assert.equal(taken, 1);
  assert.equal(sent.length, 1);
  const { url, body, headers: to } = sent[0];
  assert.equal(new URL(url).pathname, '/v1/messages');
  assert.equal(new URL(url).host, 'api.anthropic.com');
  assert.equal(to.get('authorization'), `Bearer ${KEY}`);
  assert.equal(body.model, 'claude-haiku-5-5');
  assert.deepEqual(body.output_config, { effort: 'medium', format: { type: 'json_schema', schema: ANSWER_SHAPE } });
  assert.equal(body.messages[0].content[0].source.data, JPEG);
  for (const gone of ['temperature', 'top_p', 'top_k', 'tools', 'tool_choice']) assert.equal(gone in body, false);
});

test('two cheap looks, asked in different words, and a closer one by a stronger model', async () => {
  const sent = await Promise.all([1, 2, 3, 7].map(async (look) => (await ask(post({ image: JPEG, look }))).sent[0].body));
  assert.deepEqual(sent.map((b) => b.model), [MODEL, MODEL, CLOSER_MODEL, MODEL]);
  assert.deepEqual(sent.map((b) => b.output_config.effort), ['medium', 'medium', 'high', 'medium']);
  const words = sent.map((b) => b.messages[0].content[1].text);
  assert.notEqual(words[0], words[1]);
  for (const w of words) assert.match(w, /not a schematic, give empty lists/);
  assert.deepEqual(looksFrom({ CLOSER_MODEL: 'other', CLOSER_EFFORT: 'low', READ_EFFORT: 'huge' }), {
    0: { model: MODEL, effort: 'low' },
    1: { model: MODEL, effort: 'medium' },
    2: { model: MODEL, effort: 'medium' },
    3: { model: 'other', effort: 'low' },
  });
});

test('each look is paid for as what it is', async () => {
  const paid: number[] = [];
  const { fake } = provider(200, message(JSON.stringify(READING)));
  for (const look of [0, 1, 2, 3]) await handleRead(post({ image: JPEG, look }), { ANTHROPIC_API_KEY: KEY }, { take: async (l) => paid.push(l) > 0, fetch: fake });
  assert.deepEqual(paid, [0, 1, 2, 3]);
});

test('the quick look asks only which way the page lies, briefly, with little thought', async () => {
  const { json, sent } = await ask(post({ image: JPEG, look: 0 }), { body: message('{"turn":180}') });
  assert.deepEqual(json, { reading: { turn: 180 } });
  const { body } = sent[0];
  assert.equal(body.model, MODEL);
  assert.deepEqual(body.output_config, { effort: 'low', format: { type: 'json_schema', schema: TURN_SHAPE } });
  assert.ok(body.max_tokens <= 4000);
  assert.match(JSON.stringify(body.system), /which way the page lies/);
  assert.doesNotMatch(body.messages[0].content[1].text, /give empty lists/);
});

test('the shape keeps to what the provider takes', () => {
  let optional = 0;
  const walk = (s: any): void => {
    for (const bad of ['minimum', 'maximum', 'minLength', 'maxLength', 'oneOf', 'not']) assert.equal(typeof s[bad] === 'number', false, bad);
    if (s.type === 'object') {
      assert.equal(s.additionalProperties, false);
      optional += Object.keys(s.properties).filter((k) => !s.required?.includes(k)).length;
      Object.values(s.properties).forEach(walk);
    }
    if (s.items) walk(s.items);
  };
  walk(ANSWER_SHAPE);
  assert.ok(optional <= 24, `${optional} optional fields`);
});

test('without a key, or with nothing left today, the provider is not asked', async () => {
  const off = await ask(post({ image: JPEG, look: 1 }), { env: {} });
  assert.deepEqual([off.status, off.json, off.sent.length, off.taken], [503, { error: 'off' }, 0, 0]);
  const used = await ask(post({ image: JPEG, look: 1 }), { left: false });
  assert.deepEqual([used.status, used.json, used.sent.length], [429, { error: 'limit' }, 0]);
});

test('anything but a JPEG from the site itself is turned away before it costs a read', async () => {
  const bad = [
    post({ image: 'iVBORw0KGgo=', look: 1 }),
    post({ image: `/9j/${'A'.repeat(3_000_000)}`, look: 1 }),
    post({ look: 1 }),
    post('not json'),
    post('null'),
    new Request(URL_HERE, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: JSON.stringify({ image: JPEG }) }),
    post({ image: JPEG, look: 1 }, { origin: 'https://other.test' }),
    post({ image: JPEG, look: 1 }, { 'sec-fetch-site': 'cross-site' }),
    post({ image: JPEG, look: 1 }, { 'sec-fetch-site': 'same-site' }),
    new Request(URL_HERE, { method: 'DELETE' }),
  ];
  for (const request of bad) {
    const r = await ask(request);
    assert.deepEqual([r.json, r.sent.length, r.taken], [{ error: 'bad-request' }, 0, 0]);
    assert.ok(r.status >= 400);
  }
  const own = await ask(post({ image: JPEG, look: 1 }, { origin: 'https://example.test', 'sec-fetch-site': 'same-origin' }));
  assert.equal(own.status, 200);
});

test('a refused, cut off or broken answer is unreadable, not a reading', async () => {
  for (const body of [message('{}', 'refusal'), message('{"parts": [', 'max_tokens'), message('sorry'), message('')]) {
    const r = await ask(post({ image: JPEG, look: 1 }), { body });
    assert.deepEqual([r.status, r.json], [422, { error: 'unreadable' }]);
  }
});

test('what the provider complains about reaches the student as something they can act on', async () => {
  const error = (type: string, text: string) => ({ type: 'error', error: { type, message: text } });
  const cases: [number, unknown, string][] = [
    [401, error('authentication_error', 'invalid x-api-key'), 'off'],
    [402, error('billing_error', 'no credit'), 'off'],
    [400, error('invalid_request_error', 'Your credit balance is too low to access the API.'), 'off'],
    [404, error('not_found_error', 'model: x'), 'off'],
    [429, error('rate_limit_error', 'slow down'), 'busy'],
    [529, error('overloaded_error', 'Overloaded'), 'busy'],
    [400, error('invalid_request_error', 'Schema is too complex for compilation.'), 'failed'],
    [500, error('api_error', 'Internal'), 'failed'],
  ];
  for (const [status, body, expected] of cases) {
    const r = await ask(post({ image: JPEG, look: 1 }), { status, body });
    assert.deepEqual(r.json, { error: expected }, `${status}`);
    assert.ok(r.status >= 400);
    assert.equal(JSON.stringify(r.json).includes('credit'), false);
  }
});

test('the log has neither the key nor the picture', async () => {
  const runs = [await ask(post({ image: JPEG, look: 1 })), await ask(post({ image: JPEG, look: 1 }), { status: 401, body: { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } } })];
  for (const { log } of runs) {
    assert.equal(log.length, 1);
    assert.equal(log[0].includes(KEY) || log[0].includes(JPEG), false);
  }
});
