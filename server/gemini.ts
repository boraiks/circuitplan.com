// Google's Gemini models, asked the same way the site asks Claude (server/read.ts): the same
// prompt, the same answer shape and the same looks. Only the measure tool uses it, to see whether
// another provider reads photos better or cheaper. The site itself does not.
//
// Plain fetch on the REST API, so no SDK is needed. The key comes from .env.local (GEMINI_API_KEY).

import { READING_PROMPT, TURN_PROMPT } from '../core/src/reading-prompt.ts';
import type { Look } from './protocol.ts';
import { ANSWER_SHAPE, ASK, TURN_SHAPE } from './read.ts';

export interface GeminiEnv {
  GEMINI_API_KEY?: string;
  // Which model takes the two cheap looks, and which one looks closer when those differ.
  GEMINI_READ_MODEL?: string;
  GEMINI_CLOSER_MODEL?: string;
}

// Both have a free tier on the Gemini API (December 2026), where Google may use what is sent to
// improve its products: fine for public test photos, not for what visitors send.
export const GEMINI_MODEL = 'gemini-3.8-flash';
export const GEMINI_CLOSER_MODEL = 'gemini-4-hydrogen';

type Level = 'low' | 'medium' | 'high';

// The same thought as the Claude looks: little for which way the page lies, more for the closer look.
export function geminiLooks(env: GeminiEnv): Record<Look, { model: string; effort: Level }> {
  const cheap = env.GEMINI_READ_MODEL || GEMINI_MODEL;
  return { 0: { model: cheap, effort: 'low' }, 1: { model: cheap, effort: 'medium' }, 2: { model: cheap, effort: 'medium' }, 3: { model: env.GEMINI_CLOSER_MODEL || GEMINI_CLOSER_MODEL, effort: 'high' } };
}

export interface GeminiUsage {
  model: string;
  input: number;
  cacheRead: number;
  output: number;
}

// Thinking counts against the output limit here, so it is set well above what Claude gets.
const MAX_OUTPUT = 32_768;
const MAX_OUTPUT_TURN = 8_192;
// A medium look thinks for 10 000 tokens or more, which took close to three minutes in December 2026.
const TIMEOUT = 600_000;
// A free tier allows few requests a minute, and a busy model sometimes never answers: wait and ask
// again, a few times.
const RETRIES = 4;

export class GeminiError extends Error {}

export async function geminiLook(look: Look, image: string, env: GeminiEnv, log: (line: string) => void = () => {}, fetchFn: typeof fetch = fetch): Promise<{ reading: unknown; usage: GeminiUsage }> {
  const key = env.GEMINI_API_KEY?.trim();
  if (!key) throw new GeminiError('There is no GEMINI_API_KEY in .env.local.');
  const { model, effort } = geminiLooks(env)[look];
  const quick = look === 0;
  const body = {
    systemInstruction: { parts: [{ text: quick ? TURN_PROMPT : READING_PROMPT }] },
    contents: [
      {
        role: 'user',
        parts: [{ inlineData: { mimeType: 'image/jpeg', data: image } }, { text: quick ? ASK[0] : `${ASK[look]} If the picture is not a schematic, give empty lists.` }],
      },
    ],
    generationConfig: {
      responseMimeType: 'application/json',
      responseJsonSchema: quick ? TURN_SHAPE : ANSWER_SHAPE,
      maxOutputTokens: quick ? MAX_OUTPUT_TURN : MAX_OUTPUT,
      thinkingConfig: { thinkingLevel: effort },
    },
  };
  const started = Date.now();
  for (let attempt = 0; ; attempt++) {
    let response: Response;
    let said: GeminiResponse | undefined;
    try {
      response = await fetchFn(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT),
      });
      said = (await response.json().catch((e) => (isTimeout(e) ? Promise.reject(e) : undefined))) as GeminiResponse | undefined;
    } catch (e) {
      if (!isTimeout(e) || attempt >= RETRIES) throw e;
      log(`no answer in ${TIMEOUT / 1000} s, trying again`);
      continue;
    }
    if ((response.status === 429 || response.status === 503) && attempt < RETRIES) {
      const wait = 15_000 * (attempt + 1);
      log(`busy (${response.status}), trying again in ${wait / 1000} s`);
      await new Promise((r) => setTimeout(r, wait));
      continue;
    }
    // The provider's message names neither the key nor the picture.
    if (!response.ok) throw new GeminiError(`${model} said ${response.status}: ${said?.error?.message ?? 'no reason given'}`);
    const u = said?.usageMetadata ?? {};
    const cacheRead = u.cachedContentTokenCount ?? 0;
    const usage: GeminiUsage = { model, input: (u.promptTokenCount ?? 0) - cacheRead, cacheRead, output: (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0) };
    const candidate = said?.candidates?.[0];
    log(`read by ${model} (${effort}): ${usage.input} in, ${cacheRead} cached, ${usage.output} out (${u.thoughtsTokenCount ?? 0} thinking), ${((Date.now() - started) / 1000).toFixed(1)} s, ${candidate?.finishReason ?? 'no answer'}`);
    if (candidate?.finishReason !== 'STOP') throw Object.assign(new GeminiError(`${model} stopped: ${candidate?.finishReason ?? said?.promptFeedback?.blockReason ?? 'no answer'}`), { usage });
    const text = (candidate.content?.parts ?? [])
      .filter((p) => !p.thought)
      .map((p) => p.text ?? '')
      .join('');
    try {
      return { reading: JSON.parse(text), usage };
    } catch {
      throw Object.assign(new GeminiError(`${model} gave an answer that is not JSON`), { usage });
    }
  }
}

const isTimeout = (e: unknown) => e instanceof Error && e.name === 'TimeoutError';

interface GeminiResponse {
  candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] }; finishReason?: string }[];
  promptFeedback?: { blockReason?: string };
  usageMetadata?: { promptTokenCount?: number; cachedContentTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
  error?: { message?: string };
}
