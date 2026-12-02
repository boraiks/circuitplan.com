import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createCatalog } from '../src/catalog.ts';
import { COPY_PROMPT, parseAnswer, PasteError } from '../src/paste.ts';
import { READING_PROMPT, READING_SCHEMA } from '../src/reading-prompt.ts';
import { checkReading } from '../src/reading.ts';
import { validateCircuit } from '../src/validate.ts';
import { loadCatalogEntries } from './helpers.ts';

const catalog = createCatalog(loadCatalogEntries(), { minReviews: 2 });
const json = readFileSync(new URL('../../fixtures/readings/ne555-blinker.json', import.meta.url), 'utf8');
const reading = JSON.parse(json);
const refuses = (text: string, message: RegExp) =>
  assert.throws(() => parseAnswer(text), (e: unknown) => e instanceof PasteError && message.test(e.message));

test('the copied prompt holds the rules and every field of the schema', () => {
  assert.ok(COPY_PROMPT.startsWith(READING_PROMPT));
  const { parts, nets, supplies } = READING_SCHEMA.properties;
  const fields = [parts, nets, supplies].flatMap((list) => Object.entries(list.items.properties).map(([k]) => [k, (list.items.required as readonly string[]).includes(k)] as const));
  for (const [key, required] of fields) assert.ok(COPY_PROMPT.includes(`"${key}"${required ? '' : '?'}: `), key);
});

test('the answer is found bare, in a code block, or after some words', () => {
  for (const text of [json, `\`\`\`json\n${json}\n\`\`\``, `Sure! Here it is (I used {} for the rest):\n\n${json}\n\nWant me to "explain" it?`]) {
    assert.deepEqual(parseAnswer(text), reading);
  }
});

test('a whole copied chat gives the last answer, not the prompt', () => {
  const older = JSON.stringify({ parts: [{ ref: 'R9', kind: 'resistor', x: 0, y: 0 }], nets: [], supplies: [] });
  assert.deepEqual(parseAnswer(`You said:\n${COPY_PROMPT}\nAI said:\n${older}\nYou said:\nTry again\nAI said:\n${json}`), reading);
});

test('curly quotes, hidden spaces and a stray comma are put right', () => {
  let open = false;
  const curly = json.replace(/"/g, () => ((open = !open) ? '\u201c' : '\u201d')).replace(/ /g, '\u00a0');
  assert.deepEqual(parseAnswer(`\ufeff${curly}`), reading);
  assert.deepEqual(parseAnswer(json.replace(/\]\s*\}\s*$/, '],\n}')), reading);
});

test('braces and escaped quotes inside a value do not end the answer early', () => {
  const tricky = { title: 'a "}" and a \\ and a {', parts: [], nets: [], supplies: [] };
  assert.deepEqual(parseAnswer(`Here: ${JSON.stringify(tricky)} done`), tricky);
});

test('what cannot be used is refused with a reason the student can act on', () => {
  refuses('  \n', /Paste the answer first/);
  refuses("I can't see an image in this chat.", /No circuit was found/);
  refuses(COPY_PROMPT, /That's the prompt/);
  refuses(json.slice(0, json.length - 40), /cut off/);
  refuses(json.slice(0, 600), /cut off/);
  refuses(json.replace('"nets":', '"nets"'), /mistake in its form/);
  refuses('{ “parts” : [oops] }', /mistake in its form/);
  refuses(`{"name": "something else"}`, /No circuit was found/);
  refuses('x'.repeat(100_001), /too long/);
});

test('a cut-off or broken answer is never swapped for an older one', () => {
  refuses(`${json}\n\nNew answer:\n${json.slice(0, 600)}`, /cut off/);
  refuses(`${json}\n\nNew answer:\n${json.replace('"nets":', '"nets"')}`, /mistake in its form/);
});

test('a pasted answer goes through the same catalog check as any other reading', () => {
  const { circuit } = checkReading(parseAnswer(`\`\`\`json\n${json}\n\`\`\``), catalog);
  assert.deepEqual(validateCircuit(circuit, catalog), []);
  assert.equal(circuit.doubts?.length, 1);
});
