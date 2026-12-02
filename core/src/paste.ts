// Copy prompt mode: the student asks their own AI chat to read the photo and pastes the
// answer back. This makes the text to copy, and finds the reading in whatever comes back.
// A pasted answer is trusted no more than any other: it goes through checkReading() too.

import { READING_PROMPT, READING_SCHEMA } from './reading-prompt.ts';

// The message is written for the student to read.
export class PasteError extends Error {}

interface Schema {
  type: string;
  enum?: readonly (string | number)[];
  items?: Schema;
  properties?: Record<string, Schema>;
  required?: readonly string[];
}

// The schema as a short outline. Made from the schema so the two can't drift apart, and not
// valid JSON on purpose: the prompt pasted back by mistake is never taken for an answer.
function outline(s: Schema, pad = ''): string {
  if (s.enum) return s.enum.map((v) => JSON.stringify(v)).join(' | ');
  if (s.type === 'array') return `[${outline(s.items!, pad)}, ...]`;
  if (s.type !== 'object') return s.type;
  const fields = Object.entries(s.properties ?? {}).map(([key, value]) => {
    return `${pad}  "${key}"${s.required?.includes(key) ? '' : '?'}: ${outline(value, `${pad}  `)}`;
  });
  return `{\n${fields.join(',\n')}\n${pad}}`;
}

export const COPY_PROMPT = `${READING_PROMPT}

Answer
- Read the image attached to this message. If there is no image, say so instead.
- Answer with one JSON code block in the shape below and nothing else. Fields marked ? may be left out.
- If the image is not a schematic, give empty lists.

${outline(READING_SCHEMA)}`;

const MAX_LENGTH = 100_000;
// How the outline in the prompt, and a reading, can be told apart in text that isn't valid JSON.
const OUTLINE = /"title"\?\s*:/;
const PARTS = /["“]parts["”]\s*:/;

// Where the object opened at `start` closes, or -1 if the text ends first.
function closingBrace(text: string, start: number): number {
  let depth = 0;
  let inString = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (c === '\\') i++;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return i;
  }
  return -1;
}

// Strict JSON first. Only if that fails: curly quotes some apps put in, and a comma left
// before a closing bracket.
function parseObject(text: string): unknown {
  for (const t of [text, text.replace(/[\u201c\u201d\u201e]/g, '"').replace(/,(\s*[}\]])/g, '$1')]) {
    try {
      return JSON.parse(t);
    } catch {
      // Try the next form.
    }
  }
  return undefined;
}

// The reading inside a pasted answer, wherever it sits: in a code block, after a sentence,
// or at the end of a whole copied chat. With several, the last one counts.
export function parseAnswer(pasted: string): unknown {
  const text = pasted.replace(/[\u200b\ufeff]/g, '').replace(/\u00a0/g, ' ').trim();
  if (!text) throw new PasteError('Paste the answer first.');
  if (text.length > MAX_LENGTH) throw new PasteError('That text is too long. Paste only the answer.');

  let reading: unknown;
  let cutOff = false;
  let broken = false;
  let prompt = false;
  for (let at = text.indexOf('{'); at >= 0; ) {
    const end = closingBrace(text, at);
    if (end < 0) {
      if (/^\{\s*["\u201c]/.test(text.slice(at))) cutOff = true;
      at = text.indexOf('{', at + 1);
      continue;
    }
    const found = text.slice(at, end + 1);
    const value = parseObject(found) as { parts?: unknown } | undefined;
    if (Array.isArray(value?.parts)) {
      reading = value;
      cutOff = broken = false;
    } else if (OUTLINE.test(found)) prompt = true;
    else if (value === undefined && PARTS.test(found)) broken = true;
    at = text.indexOf('{', end + 1);
  }

  // An unfinished or broken answer after a good one is the newer one: don't fall back.
  if (cutOff) throw new PasteError('The answer looks cut off. Copy all of it, or ask the AI to send it again.');
  if (reading && !broken) return reading;
  if (broken) throw new PasteError('The answer has a mistake in its form. Ask the AI to send the JSON again.');
  if (prompt) throw new PasteError("That's the prompt. Paste what the AI answered.");
  throw new PasteError('No circuit was found in that text. Check that the AI got the photo, then copy its whole answer.');
}
