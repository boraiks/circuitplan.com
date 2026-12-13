// Photos read before, read again for nothing: the looks kept beside each photo (<folder>/.reads, kept
// by the measure tool, server/measure.ts) go through today's reading code and are scored against the
// answer beside the photo, as the measure tool scores them. No look is bought and nothing is written:
// how a change to checking and putting reads together (core/src/reading.ts, compare.ts,
// read-flow.ts) does, on every photo read so far.
//
//   npm run replay -- <folder> [<folder> ...]
//
// For each folder: part and wire errors as the Check screen first shows them and as they are left
// once every question on it is answered the way the drawing says, the questions and how many caught
// a mistake, the values asked about as unusual for their part and how many of them were read right,
// how many of the parts were read right (precision, recall, F1), and each error.
//
// A photo whose reading now wants a look that isn't kept (a third look where two once agreed) is
// counted apart: it can't be scored without buying that look.

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createCatalog } from '../core/src/catalog.ts';
import type { Catalog } from '../core/src/catalog.ts';
import { readSchematic } from '../core/src/read-flow.ts';
import type { ReadOutcome, Readers, Turn } from '../core/src/read-flow.ts';
import type { Look } from './protocol.ts';
import { parseAnswer, questionsIn, score } from './score.ts';
import type { Answer, FirstSight, Score } from './score.ts';

// What is kept of a photo's reads in <folder>/.reads/<photo>.json.
export interface Usage {
  look: Look;
  // Set for a look at the picture turned this far.
  turn?: Turn;
  model: string;
  input: number;
  cacheRead: number;
  cacheWrite: number;
  output: number;
}
export interface Kept {
  prompt: string;
  photo: { width: number; height: number };
  looks: Partial<Record<Look, unknown>>;
  // The looks at the picture turned upright, where the first looks found the page turned.
  turned?: { turn: Turn; looks: Partial<Record<Look, unknown>> };
  usage: Usage[];
  // The code the photo was first read with (codeId), set on its first read only, and its first sight.
  code?: string;
  firstSight?: FirstSight;
}

export const PHOTO = /\.(jpe?g|png|webp|bmp|gif|tiff?|heic|heif)$/i;

// A look that isn't kept and may not be bought. Named like a cancel, so readSchematic() stops.
export class NotRead extends Error {
  name = 'AbortError';
}

// The readers of a photo's kept looks. A look that isn't kept is taken by `look` (bought, kept in
// the record), or else the reading stops with NotRead.
export function readersFor(kept: Kept, look?: (n: Look, turn?: Turn) => Promise<unknown>): Readers {
  const lookFrom = (looks: Partial<Record<Look, unknown>>, turn?: Turn) => (n: Look) => async () => {
    if (n in looks) return looks[n];
    if (!look) throw new NotRead(`look ${n}${turn ? ` at the page turned ${turn}°` : ''} is not kept`);
    const raw = await look(n, turn);
    looks[n] = raw;
    return raw;
  };
  const readers = (looks: Partial<Record<Look, unknown>>, photo: Kept['photo'], turn?: Turn): Readers => {
    const at = lookFrom(looks, turn);
    return { first: at(1), twin: at(2), second: at(3), photo };
  };
  return {
    ...readers(kept.looks, kept.photo),
    // Reads kept from before there was a quick look go on without one.
    orient: look || 0 in kept.looks ? lookFrom(kept.looks)(0) : undefined,
    turned: (turn) => {
      if (kept.turned?.turn !== turn) kept.turned = { turn, looks: {} };
      const { width, height } = kept.photo;
      return readers(kept.turned.looks, turn === 180 ? { width, height } : { width: height, height: width }, turn);
    },
  };
}

// A read scored against its answer, with the questions the Check screen asks about it.
export const scoreRead = (outcome: ReadOutcome, answer: Answer, catalog: Catalog): Score => {
  const asked = questionsIn(outcome.circuit, outcome.notes);
  return score(outcome.circuit, answer, catalog, asked.parts, asked.values);
};

// --- The run -----------------------------------------------------------------------------------

interface Totals {
  photos: number;
  scored: number;
  keyParts: number;
  readParts: number;
  partsRight: number;
  parts: number;
  partsAfter: number;
  wires: number;
  wiresAfter: number;
  questions: number;
  caught: number;
  // Values asked about as unusual for their part, and how many of them were read right.
  unusual: number;
  unusualRight: number;
}

const percent = (n: number, of: number) => (of ? `${((100 * n) / of).toFixed(1)} %` : '-');

async function replay(folder: string, catalog: Catalog): Promise<void> {
  const photos = readdirSync(folder)
    .filter((f) => PHOTO.test(f) && existsSync(join(folder, '.reads', `${f}.json`)))
    .sort();
  const t: Totals = { photos: photos.length, scored: 0, keyParts: 0, readParts: 0, partsRight: 0, parts: 0, partsAfter: 0, wires: 0, wiresAfter: 0, questions: 0, caught: 0, unusual: 0, unusualRight: 0 };
  let keyed = 0;
  const lines: string[] = [];
  const unscored: string[] = [];
  for (const photo of photos) {
    const answerFile = join(folder, `${photo.slice(0, -extname(photo).length)}.answer.json`);
    if (!existsSync(answerFile)) continue;
    keyed++;
    const kept = JSON.parse(readFileSync(join(folder, '.reads', `${photo}.json`), 'utf8')) as Kept;
    let outcome: ReadOutcome;
    try {
      outcome = await readSchematic(readersFor(kept), catalog);
    } catch (e) {
      unscored.push(`${photo}: ${e instanceof NotRead ? e.message : e instanceof Error ? e.message : String(e)}`);
      continue;
    }
    const { answer } = parseAnswer(JSON.parse(readFileSync(answerFile, 'utf8')), catalog);
    const s = scoreRead(outcome, answer, catalog);
    const caught = s.asked.filter((q) => q.keep === false).length + s.partsCaught;
    t.scored++;
    t.keyParts += answer.parts.length;
    t.readParts += outcome.circuit.parts.length;
    t.partsRight += s.partsRight;
    t.parts += s.parts.length;
    t.partsAfter += s.partsAfter;
    t.wires += s.wiresWrong;
    t.wiresAfter += s.wiresWrongAfter;
    t.questions += s.asked.length + s.partsAsked + s.valuesAsked;
    t.caught += caught;
    const name = photo.slice(0, -extname(photo).length);
    for (const v of questionsIn(outcome.circuit, outcome.notes).values.filter((d) => d.unusual)) {
      const right = s.valuesRight.includes(v.name);
      t.unusual++;
      if (right) t.unusualRight++;
      lines.push(`  ${name}  unusual value asked: ${v.name} ${v.seen.join(' or ')} (${right ? 'read right' : 'read wrong'})`);
    }
    for (const p of s.parts) lines.push(`  ${name}  part: ${p}`);
    for (const w of s.wires) lines.push(`  ${name}  wire: ${w}`);
    for (const w of s.after) lines.push(`  ${name}  wire left after the questions: ${w}`);
    for (const w of s.supplies) lines.push(`  ${name}  supply: ${w}`);
  }
  const f1 = percent(2 * t.partsRight, t.keyParts + t.readParts);
  console.log(`\n${folder}`);
  console.log(`  Photos: ${t.photos} with kept looks, ${keyed} with an answer, ${t.scored} scored`);
  console.log(`  Part errors: ${t.parts} shown, ${t.partsAfter} after the questions`);
  console.log(`  Wire errors: ${t.wires} shown, ${t.wiresAfter} after the questions`);
  console.log(`  Questions: ${t.questions}, ${t.caught} caught a mistake`);
  console.log(`  Values asked about as unusual for the part: ${t.unusual}, ${t.unusualRight} of them read right`);
  console.log(`  Parts: precision ${percent(t.partsRight, t.readParts)}, recall ${percent(t.partsRight, t.keyParts)}, F1 ${f1} (${t.partsRight} right of ${t.keyParts}, ${t.readParts} read)`);
  for (const u of unscored) console.log(`  Not scored: ${u}`);
  if (lines.length) console.log(lines.join('\n'));
}

async function main(args: string[]): Promise<void> {
  const folders = args.map((a) => resolve(a));
  if (!folders.length || folders.some((f) => !existsSync(f))) {
    console.log('Usage: npm run replay -- <folder of photos> [<folder> ...]');
    process.exitCode = 1;
    return;
  }
  const root = new URL('../', import.meta.url);
  const catalog = createCatalog(
    readdirSync(new URL('catalog/parts/', root))
      .filter((f) => f.endsWith('.json'))
      .map((f) => JSON.parse(readFileSync(new URL(`catalog/parts/${f}`, root), 'utf8'))),
    { minReviews: 2 },
  );
  for (const folder of folders) await replay(folder, catalog);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
