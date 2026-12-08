import assert from 'node:assert/strict';
import { test } from 'node:test';
import { READING_PROMPT } from '../../core/src/reading-prompt.ts';
import { GEMINI_CLOSER_MODEL, GEMINI_MODEL, geminiLook } from '../gemini.ts';
import { ANSWER_SHAPE } from '../read.ts';

const env = { GEMINI_API_KEY: 'test-key' };
const reply = (body: unknown, status = 200) => async () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

test('a Gemini look sends the same prompt, picture and answer shape as a Claude look, and says what it used', async () => {
  let sent: { url: string; init: RequestInit } | undefined;
  const answer = { parts: [], nets: [], supplies: [] };
  const fake = async (url: string | URL | Request, init?: RequestInit) => {
    sent = { url: String(url), init: init! };
    return reply({
      candidates: [{ content: { parts: [{ text: 'thinking out loud', thought: true }, { text: JSON.stringify(answer) }] }, finishReason: 'STOP' }],
      usageMetadata: { promptTokenCount: 3000, cachedContentTokenCount: 1000, candidatesTokenCount: 500, thoughtsTokenCount: 2500 },
    })();
  };
  const { reading, usage } = await geminiLook(3, '/9j/picture', env, () => {}, fake as typeof fetch);
  assert.deepEqual(reading, answer);
  assert.deepEqual(usage, { model: GEMINI_CLOSER_MODEL, input: 2000, cacheRead: 1000, output: 3000 });
  assert.equal(sent!.url, `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_CLOSER_MODEL}:generateContent`);
  assert.equal((sent!.init.headers as Record<string, string>)['x-goog-api-key'], 'test-key');
  const body = JSON.parse(String(sent!.init.body));
  assert.equal(body.systemInstruction.parts[0].text, READING_PROMPT);
  assert.deepEqual(body.contents[0].parts[0], { inlineData: { mimeType: 'image/jpeg', data: '/9j/picture' } });
  assert.deepEqual(body.generationConfig.responseJsonSchema, ANSWER_SHAPE);
  assert.equal(body.generationConfig.thinkingConfig.thinkingLevel, 'high');
});

test('a Gemini look cut off at its limit is no reading, but is still paid for', async () => {
  const cut = reply({ candidates: [{ content: { parts: [{ text: '{"parts": [' }] }, finishReason: 'MAX_TOKENS' }], usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 32768 } });
  await assert.rejects(geminiLook(1, '/9j/picture', env, () => {}, cut as typeof fetch), (e: Error & { usage?: unknown }) => {
    assert.match(e.message, /MAX_TOKENS/);
    assert.deepEqual(e.usage, { model: GEMINI_MODEL, input: 100, cacheRead: 0, output: 32768 });
    return true;
  });
  await assert.rejects(geminiLook(1, '/9j/picture', {}, () => {}, cut as typeof fetch), /no GEMINI_API_KEY/);
  await assert.rejects(geminiLook(1, '/9j/picture', env, () => {}, reply({ error: { message: 'API key not valid' } }, 400) as typeof fetch), /400: API key not valid/);
});

test('a Gemini look that gets no answer in time is asked again', async () => {
  let calls = 0;
  const slow = async () => {
    calls++;
    if (calls === 1) throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
    return reply({ candidates: [{ content: { parts: [{ text: '{"parts": [], "nets": [], "supplies": []}' }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 50 } })();
  };
  const lines: string[] = [];
  const { reading } = await geminiLook(1, '/9j/picture', env, (l) => lines.push(l), slow as typeof fetch);
  assert.deepEqual(reading, { parts: [], nets: [], supplies: [] });
  assert.equal(calls, 2);
  assert.match(lines[0], /no answer in \d+ s, trying again/);
  const broken = async () => {
    throw new TypeError('fetch failed');
  };
  await assert.rejects(geminiLook(1, '/9j/picture', env, () => {}, broken as typeof fetch), /fetch failed/);
});
