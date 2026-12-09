// How well are real photos read? Each photo in a folder is read the way the site reads it (the
// same prompt, models and steps: server/read.ts and core/src/read-flow.ts), and what came out is
// compared with an answer written by hand. Reads cost money, so nothing is sent without --yes.
// What was read is kept beside the photos, so scoring it again costs nothing.
//
//   npm run measure -- <folder>                 what would be read, and about what it costs
//   npm run measure -- <folder> --yes           read the photos not read yet, then score them all
//   npm run measure -- <folder> --yes --fresh   read every photo again (after a prompt change)
//   --only <name>                               just the photos whose file name holds this
//   --effort <level>                            the cheap looks at another effort than .env.local sets
//   --closer-model <id>, --closer-effort <level>
//                                               the closer look (the third) by another model or effort
//   --gemini                                    read with Google's Gemini models instead (server/gemini.ts),
//                                               kept in .reads-gemini and written to results-gemini.md
//
// Beside each photo (lab-1.jpg) goes its answer (lab-1.answer.json): the circuit as drawn, in the
// site's circuit format. Pins are named as on the Check screen (R1.1, C1.+, D1.A, Q1.B); chip pins
// by number or by name (U1.2 or U1.TRIG). Parts are matched by ref, then by kind and value, and
// alike parts by their wires, so a drawing without refs needs no guessing which made-up ref the
// reader gave each part. A part with nothing printed by it has no value in the answer, and any
// value read for it counts as right. A gate without a part number is the chip the site builds it
// with (SN74LS08N AND, SN74LS32N OR, SN74LS04N NOT, SN74LS00N NAND, SN74LS02N NOR, SN74LS86AN XOR),
// and an op-amp or transistor without one is named as the reading names it: "op-amp", "transistor",
// "MOSFET" (pins IN+, IN-, OUT; B, C, E; G, D, S). A chip's supply pins count only where the answer
// has them. A battery counts the same as the supplies it gives, and a part read as another kind (a
// capacitor without its plus) is one part error, its legs taken in order.
//
//   { "parts": [{ "ref": "U1", "kind": "ic", "part": "NE555" }, { "ref": "R1", "kind": "resistor", "value": "1k" }],
//     "nets": [{ "name": "VCC", "pins": ["U1.8", "U1.4", "R1.1"] }],
//     "supplies": [{ "net": "VCC", "volts": 9 }] }
//
// Wire errors count each pin group that is joined but apart on the drawing, and each that is apart
// but joined: a pin on the wrong wire is two. "After" is what is left once every question on the
// Check screen is answered the way the drawing says: the mistakes nobody was asked about.
//
// First sight is how a photo's first read scored with the code of that day, before anything was
// fixed for it: the honest score, since a photo the code was fixed for scores well afterwards
// anyway. It is kept with the read and never scored again, through --fresh too. It is only taken
// while the code is still the code the photo was first read with, so write the answer before
// changing any code. Photos read before first sights were kept have none.
//
// The key comes from .env.local, as in development. Nothing leaves the folder but the pictures sent
// to be read: the pictures as sent, the raw reads and results.md are written into it.

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { parseArgs, parseEnv } from 'node:util';
import type { Circuit } from '../core/src/circuit.ts';
import { createCatalog } from '../core/src/catalog.ts';
import { seenOnce } from '../core/src/compare.ts';
import { readSchematic } from '../core/src/read-flow.ts';
import type { ReadOutcome, Readers, Turn } from '../core/src/read-flow.ts';
import { READING_PROMPT } from '../core/src/reading-prompt.ts';
import type { Look, ReadAnswer } from './protocol.ts';
import { geminiLook, geminiLooks } from './gemini.ts';
import type { GeminiEnv, GeminiUsage } from './gemini.ts';
import { handleRead, looksFrom } from './read.ts';
import type { ReadEnv } from './read.ts';
import { awaitsFirstSight, carried, firstSightOf, parseAnswer, score } from './score.ts';
import type { FirstSight } from './score.ts';

const root = new URL('../', import.meta.url);
const catalog = createCatalog(
  readdirSync(new URL('catalog/parts/', root))
    .filter((f) => f.endsWith('.json'))
    .map((f) => JSON.parse(readFileSync(new URL(`catalog/parts/${f}`, root), 'utf8'))),
  { minReviews: 2 },
);

// Dollars per million tokens. Cache writes are 1.25 times the input price.
const PER_MILLION: Record<string, { input: number; cacheRead: number; cacheWrite: number; output: number }> = {
  'claude-haiku-5-5': { input: 0.1, cacheRead: 0.01, cacheWrite: 0.125, output: 0.5 },
  'claude-sonnet-5-5': { input: 2, cacheRead: 0.1, cacheWrite: 2.5, output: 10 },
  // Paid tier, December 2026. Gemini caches by itself: what is cached costs nothing more the first
  // time, so a write is priced as input. Output includes the thinking.
  'gemini-3.8-flash': { input: 0.75, cacheRead: 0.075, cacheWrite: 0.75, output: 3.75 },
  'gemini-3.5-flash-lite': { input: 0.3, cacheRead: 0.03, cacheWrite: 0.3, output: 2.5 },
  'gemini-4-hydrogen': { input: 1.5, cacheRead: 0.075, cacheWrite: 1.5, output: 7.5 },
  'gemini-4-carbon': { input: 4, cacheRead: 0.2, cacheWrite: 4, output: 20 },
};

// A look's tokens, as measured on two hand-drawn photos: what a cost is guessed from until looks
// are kept in the folder.
const TYPICAL: { input: number; cacheWrite: number; output: Record<Look, number> } = { input: 2550, cacheWrite: 3860, output: { 0: 400, 1: 7000, 2: 7000, 3: 6200 } };

interface Usage {
  look: Look;
  // Set for a look at the picture turned this far.
  turn?: Turn;
  model: string;
  input: number;
  cacheRead: number;
  cacheWrite: number;
  output: number;
}

// What is kept of a photo's reads in <folder>/.reads/<photo>.json.
interface Kept {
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

const PHOTO = /\.(jpe?g|png|webp|bmp|gif|tiff?|heic|heif)$/i;
const promptId = createHash('sha256').update(READING_PROMPT).digest('hex').slice(0, 12);
// Everything that turns a picture into a scored circuit: the reading code, the parts list, the
// scoring and this file.
const codeId = (() => {
  const hash = createHash('sha256');
  const files = [
    ...readdirSync(new URL('core/src/', root)).filter((f) => f.endsWith('.ts')).map((f) => `core/src/${f}`),
    ...readdirSync(new URL('catalog/parts/', root)).filter((f) => f.endsWith('.json')).map((f) => `catalog/parts/${f}`),
    'server/read.ts',
    'server/gemini.ts',
    'server/protocol.ts',
    'server/measure.ts',
    'server/score.ts',
  ].sort();
  for (const f of files) hash.update(f).update('\0').update(readFileSync(new URL(f, root))).update('\0');
  return hash.digest('hex').slice(0, 12);
})();
const cost = (usage: Usage[]) =>
  usage.reduce((sum, u) => {
    const p = PER_MILLION[u.model];
    return p ? sum + (u.input * p.input + u.cacheRead * p.cacheRead + u.cacheWrite * p.cacheWrite + u.output * p.output) / 1e6 : NaN;
  }, 0);
const dollars = (n: number) => (Number.isNaN(n) ? '?' : `$${n.toFixed(3)}`);

// Only this file, never what the machine has set, as in server/dev.ts.
function settings(): ReadEnv & GeminiEnv {
  try {
    return parseEnv(readFileSync(new URL('.env.local', root), 'utf8').replace(/^﻿/, '')) as ReadEnv & GeminiEnv;
  } catch {
    return {};
  }
}

// --- The picture, as web/src/read/image.ts makes it -------------------------------------------

// Turned upright, flattened onto white, 1600 pixels on the long side (a smaller picture is enlarged
// to 2000, at most 2.5 times), and saved as a JPEG.
const scaleFor = (side: number) => (side >= 1600 ? 1600 / side : Math.min(2.5, 2000 / side));

const PREPARE = `
$ProgressPreference = 'SilentlyContinue'
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
try { $src = [System.Drawing.Image]::FromFile($env:CP_IN) } catch { [Console]::Error.WriteLine('not an image this machine can open'); exit 1 }
try {
  if ($src.PropertyIdList -contains 274) {
    $turn = @{ 2 = 'RotateNoneFlipX'; 3 = 'Rotate180FlipNone'; 4 = 'Rotate180FlipX'; 5 = 'Rotate90FlipX'; 6 = 'Rotate90FlipNone'; 7 = 'Rotate270FlipX'; 8 = 'Rotate270FlipNone' }[[int]$src.GetPropertyItem(274).Value[0]]
    if ($turn) { $src.RotateFlip([System.Drawing.RotateFlipType]$turn) }
  }
  if ($env:CP_TURN) { $src.RotateFlip([System.Drawing.RotateFlipType]"Rotate$($env:CP_TURN)FlipNone") }
  $side = [Math]::Max($src.Width, $src.Height)
  $scale = 1600 / $side
  if ($side -lt 1600) { $scale = [Math]::Min(2.5, 2000 / $side) }
  $w = [int][Math]::Round($src.Width * $scale)
  $h = [int][Math]::Round($src.Height * $scale)
  $bmp = New-Object System.Drawing.Bitmap $w, $h
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.Clear([System.Drawing.Color]::White)
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $g.DrawImage($src, 0, 0, $w, $h)
  $codec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }
  $params = New-Object System.Drawing.Imaging.EncoderParameters 1
  $params.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter ([System.Drawing.Imaging.Encoder]::Quality, [long]88)
  $bmp.Save($env:CP_OUT, $codec, $params)
  $g.Dispose()
  $bmp.Dispose()
  "$w $h"
} finally { $src.Dispose() }
`;

// turn: turned clockwise this far as well, as web/src/read/image.ts turns a page that lies turned.
function prepare(file: string, out: string, turn?: Turn): { width: number; height: number } {
  if (process.platform === 'win32') {
    const said = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(PREPARE, 'utf16le').toString('base64')], {
      env: { ...process.env, CP_IN: file, CP_OUT: out, CP_TURN: turn ? String(turn) : '' },
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const [width, height] = said.trim().split(/\s+/).map(Number);
    return { width, height };
  }
  // Elsewhere ImageMagick does it.
  const [w, h] = execFileSync('magick', [file, '-auto-orient', '-format', '%w %h', 'info:'], { encoding: 'utf8' }).trim().split(/\s+/).map(Number);
  const scale = scaleFor(Math.max(w, h));
  const rotate = turn ? ['-rotate', String(turn)] : [];
  execFileSync('magick', [file, '-auto-orient', ...rotate, '-background', 'white', '-flatten', '-resize', `${(scale * 100).toFixed(4)}%`, '-quality', '88', out], { stdio: ['ignore', 'pipe', 'pipe'] });
  const [width, height] = [Math.round(w * scale), Math.round(h * scale)];
  return turn === 90 || turn === 270 ? { width: height, height: width } : { width, height };
}

// --- Reading -----------------------------------------------------------------------------------

// A look that isn't kept and may not be bought. Named like a cancel, so readSchematic() stops.
class NotRead extends Error {
  name = 'AbortError';
}

async function lookNow(look: Look, picture: string, env: ReadEnv, usage: Usage[], turn?: Turn): Promise<unknown> {
  const request = new Request('http://localhost/api/read', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ image: picture, look }) });
  const response = await handleRead(request, env, {
    take: async () => true,
    // The provider's answer says what the look cost.
    fetch: async (input, init) => {
      const answer = await fetch(input, init);
      const body = await answer
        .clone()
        .json()
        .catch(() => undefined);
      const u = body?.usage;
      if (u) usage.push({ look, ...(turn ? { turn } : {}), model: String(body.model), input: u.input_tokens ?? 0, cacheRead: u.cache_read_input_tokens ?? 0, cacheWrite: u.cache_creation_input_tokens ?? 0, output: u.output_tokens ?? 0 });
      return answer;
    },
    log: (line) => console.log(`    look ${look}: ${line}`),
  });
  const answer = (await response.json()) as ReadAnswer;
  if ('error' in answer) throw new Error(`look ${look} failed: ${answer.error}`);
  return answer.reading;
}

async function geminiNow(look: Look, picture: string, env: GeminiEnv, usage: Usage[], turn?: Turn): Promise<unknown> {
  const used = (u: GeminiUsage) => usage.push({ look, ...(turn ? { turn } : {}), model: u.model, input: u.input, cacheRead: u.cacheRead, cacheWrite: 0, output: u.output });
  try {
    const { reading, usage: u } = await geminiLook(look, picture, env, (line) => console.log(`    look ${look}: ${line}`));
    used(u);
    return reading;
  } catch (e) {
    // A look that stopped half way is paid for too.
    const u = (e as { usage?: GeminiUsage }).usage;
    if (u) used(u);
    throw new Error(`look ${look} failed: ${e instanceof Error ? e.message : String(e)}`);
  }
}

// Who reads: the site's own looks by Claude, or Gemini's with --gemini.
interface Provider {
  looks: Record<Look, { model: string; effort: string }>;
  key?: string;
  keyName: string;
  look: (look: Look, picture: string, usage: Usage[], turn?: Turn) => Promise<unknown>;
  // Where its reads are kept in the folder, and where its results are written.
  reads: string;
  results: string;
}

function providerFor(gemini: boolean, env: ReadEnv & GeminiEnv): Provider {
  if (gemini) return { looks: geminiLooks(env), key: env.GEMINI_API_KEY, keyName: 'GEMINI_API_KEY', look: (n, p, u, t) => geminiNow(n, p, env, u, t), reads: '.reads-gemini', results: 'results-gemini.md' };
  return { looks: looksFrom(env), key: env.ANTHROPIC_API_KEY, keyName: 'ANTHROPIC_API_KEY', look: (n, p, u, t) => lookNow(n, p, env, u, t), reads: '.reads', results: 'results.md' };
}

// picture: the picture as sent, turned clockwise this far if a turn is given.
function readersFor(kept: Kept, buy: boolean, picture: (turn?: Turn) => string, provider: Provider): Readers {
  const lookFrom = (looks: Partial<Record<Look, unknown>>, turn?: Turn) => (n: Look) => async () => {
    if (n in looks) return looks[n];
    if (!buy) throw new NotRead(`look ${n}${turn ? ` at the page turned ${turn}°` : ''} is not kept`);
    const raw = await provider.look(n, picture(turn), kept.usage, turn);
    looks[n] = raw;
    return raw;
  };
  const readers = (looks: Partial<Record<Look, unknown>>, photo: Kept['photo'], turn?: Turn): Readers => {
    const look = lookFrom(looks, turn);
    return { first: look(1), twin: look(2), second: look(3), photo };
  };
  return {
    ...readers(kept.looks, kept.photo),
    // Reads kept from before there was a quick look go on without one.
    orient: buy || 0 in kept.looks ? lookFrom(kept.looks)(0) : undefined,
    turned: (turn) => {
      if (kept.turned?.turn !== turn) kept.turned = { turn, looks: {} };
      const { width, height } = kept.photo;
      return readers(kept.turned.looks, turn === 180 ? { width, height } : { width: height, height: width }, turn);
    },
  };
}

const circuitText = (c: Circuit) => [
  `parts: ${c.parts.map((p) => `${p.ref} ${p.kind === 'ic' ? (p.part ?? 'ic') : `${p.kind}${p.value ? ` ${p.value}` : ''}`}`).join(', ')}`,
  ...c.nets.map((n) => `${n.name}${c.supplies.some((s) => s.net === n.name) ? ` (${c.supplies.find((s) => s.net === n.name)!.volts} V)` : ''}: ${n.pins.join(' ')}`),
];

// --- The run -----------------------------------------------------------------------------------

const USAGE = 'Usage: npm run measure -- <folder of photos> [--yes] [--fresh] [--only <name>] [--effort low|medium|high] [--closer-model <id>] [--closer-effort low|medium|high] [--gemini]';

async function main() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { yes: { type: 'boolean' }, fresh: { type: 'boolean' }, only: { type: 'string' }, effort: { type: 'string' }, 'closer-model': { type: 'string' }, 'closer-effort': { type: 'string' }, gemini: { type: 'boolean' } } });
  const folder = positionals[0] ? resolve(positionals[0]) : '';
  if (!folder || !existsSync(folder)) {
    console.log(USAGE);
    process.exitCode = 1;
    return;
  }
  const photos = readdirSync(folder)
    .filter((f) => PHOTO.test(f) && (!values.only || f.includes(values.only)))
    .sort();
  if (!photos.length) {
    console.log(`No photos in ${folder}.`);
    return;
  }
  // --effort tries the cheap looks at another effort than .env.local sets, --closer-* the closer look.
  const env = {
    ...settings(),
    ...(values.effort ? { READ_EFFORT: values.effort } : {}),
    ...(values['closer-model'] ? { CLOSER_MODEL: values['closer-model'] } : {}),
    ...(values['closer-effort'] ? { CLOSER_EFFORT: values['closer-effort'] } : {}),
  };
  const provider = providerFor(!!values.gemini, env);
  const keptDir = join(folder, provider.reads);
  const keptFile = (photo: string) => join(keptDir, `${photo}.json`);
  const kept = new Map<string, Kept>();
  for (const photo of photos) {
    if (!values.fresh && existsSync(keptFile(photo))) kept.set(photo, JSON.parse(readFileSync(keptFile(photo), 'utf8')));
  }
  // A photo read before keeps its first sight through --fresh; only its first read ever gets one.
  const readBefore = (photo: string): Kept | undefined => (existsSync(keptFile(photo)) ? JSON.parse(readFileSync(keptFile(photo), 'utf8')) : undefined);
  const today = new Date().toISOString().slice(0, 10);
  let totals = { photos: 0, parts: 0, partsAfter: 0, wires: 0, wiresAfter: 0 };
  let firstSights = { photos: 0, parts: [0, 0], wires: [0, 0], after: [0, 0] };
  const toRead = photos.filter((p) => !kept.has(p));
  const { looks } = provider;
  console.log(`${photos.length} photo${photos.length === 1 ? '' : 's'} in ${folder}: ${photos.length - toRead.length} read before, ${toRead.length} to read.`);
  if (toRead.length) {
    // What a look cost here before, on average, or else what the typical tokens cost.
    const history: Kept[] = existsSync(keptDir) ? readdirSync(keptDir).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(join(keptDir, f), 'utf8')) as Kept) : [];
    const lookCost = (n: Look) => {
      const seen = history.flatMap((k) => k.usage.filter((u) => u.look === n && u.model === looks[n].model));
      return seen.length ? cost(seen) / seen.length : cost([{ look: n, model: looks[n].model, input: TYPICAL.input, cacheRead: 0, cacheWrite: TYPICAL.cacheWrite, output: TYPICAL.output[n] }]);
    };
    const cheap = lookCost(1) + lookCost(2);
    const closer = lookCost(3);
    const n = toRead.length;
    console.log(
      `Reading them costs about ${dollars(n * cheap)} if the two looks by ${looks[1].model} agree on each, ${dollars(n * (cheap + closer))} if each needs a third look by ${looks[3].model}, as hand drawings mostly do, and up to ${dollars(n * (2 * cheap + closer))} if every page also lies turned and is read again upright.`,
    );
    if (!values.yes) console.log('Nothing was sent. Add --yes to read them.');
    else if (!provider.key?.trim()) {
      console.log(`There is no ${provider.keyName} in .env.local.`);
      process.exitCode = 1;
      return;
    }
  }
  const buy = !!values.yes;
  if (buy) mkdirSync(keptDir, { recursive: true });

  const rows: string[] = [];
  const blocks: string[] = [];
  let spent = 0;
  for (const photo of photos) {
    const fresh = !kept.has(photo);
    if (fresh && !buy) continue;
    console.log(`\n${photo}`);
    const old = kept.has(photo) ? undefined : readBefore(photo);
    const record: Kept = kept.get(photo) ?? { prompt: promptId, photo: { width: 0, height: 0 }, looks: {}, usage: [], ...carried(old, codeId) };
    const pictures = new Map<number, string>();
    const pictureFor = (turn?: Turn) => {
      const made = pictures.get(turn ?? 0);
      if (made) return made;
      const out = join(keptDir, `${photo}.sent${turn ? `.${turn}` : ''}.jpg`);
      const size = prepare(join(folder, photo), out, turn);
      if (!turn) record.photo = size;
      const picture = readFileSync(out).toString('base64');
      pictures.set(turn ?? 0, picture);
      return picture;
    };
    const before = record.usage.length;
    let outcome: ReadOutcome | undefined;
    let failure = '';
    // How long a student would wait, from the first look to the last.
    let waited: number | undefined;
    try {
      if (fresh) pictureFor();
      const started = Date.now();
      outcome = await readSchematic(readersFor(record, buy, pictureFor, provider), catalog);
      if (fresh) waited = Math.round((Date.now() - started) / 1000);
    } catch (e) {
      const said = String((e as { stderr?: unknown }).stderr ?? '').trim().split(/\r?\n/)[0];
      failure = e instanceof NotRead ? `${e.message}; run with --yes to finish it` : said ? `the picture couldn't be opened (${said}). Use a JPG or PNG.` : e instanceof Error ? e.message : String(e);
    }
    if (Object.keys(record.looks).length && (record.usage.length > before || fresh)) writeFileSync(keptFile(photo), JSON.stringify(record, null, 1));
    const paid = cost(record.usage.slice(before));
    if (record.usage.length > before) spent += paid;

    const lines: string[] = [`## ${photo}`, ''];
    const total = cost(record.usage);
    const reads = outcome ? `${outcome.reads}${outcome.turn ? `, page turned ${outcome.turn}°` : ''}` : '-';
    lines.push(`Reads: ${reads}, ${dollars(total)}${waited !== undefined ? `, ${waited} s` : ''}${fresh ? '' : ' (kept from before)'}${record.prompt !== promptId ? '. Read with an older prompt: --fresh reads it again.' : ''}`);
    const answerFile = join(folder, `${photo.slice(0, -extname(photo).length)}.answer.json`);
    let row = `| ${photo} | ${reads} | ${dollars(total)} |`;
    if (!outcome) {
      lines.push(`Not read: ${failure}`);
      row += ' - | - | - | - | - | - |';
    } else if (!existsSync(answerFile)) {
      lines.push('No answer yet: write it beside the photo to score this read.');
      if (awaitsFirstSight(record, codeId)) lines.push('Write it before changing any code, so this read is scored as first sight.');
      row += ' - | - | - | - | - | - |';
    } else {
      const { answer, warnings } = parseAnswer(JSON.parse(readFileSync(answerFile, 'utf8')), catalog);
      const s = score(outcome.circuit, answer, catalog, seenOnce(outcome.notes));
      totals = { photos: totals.photos + 1, parts: totals.parts + s.parts.length, partsAfter: totals.partsAfter + s.partsAfter, wires: totals.wires + s.wiresWrong, wiresAfter: totals.wiresAfter + s.wiresWrongAfter };
      const crossings = s.asked.filter((q) => q.crossing).length;
      const caught = s.asked.filter((q) => q.keep === false).length;
      for (const w of warnings) lines.push(`Warning: ${w}`);
      lines.push(`Parts: ${s.partsRight} of ${answer.parts.length} right${s.parts.length ? '' : '.'}`);
      for (const p of s.parts) lines.push(`- ${p}`);
      if (s.partsAsked) lines.push(`Parts asked about on the Check screen (only one read saw them): ${s.partsAsked}, ${s.partsCaught} of them not on the drawing. Part errors left: ${s.partsAfter}`);
      lines.push(`Wire errors before the questions: ${s.wiresWrong}`);
      for (const w of s.wires) lines.push(`- ${w}`);
      for (const w of s.supplies) lines.push(`- ${w}`);
      lines.push(`Questions on the Check screen: ${s.asked.length}${crossings ? ` (${crossings} about crossing lines)` : ''}, ${caught} of them caught a mistake`);
      for (const q of s.asked) {
        const verdict = q.keep === undefined ? "can't tell (a pin not in the answer)" : q.keep ? 'keep (the read was right)' : q.doubt.turn ? 'turn it round (the read was wrong)' : 'remove (the read was wrong)';
        lines.push(`- ${q.doubt.turn ? `which way round ${q.doubt.pins[0].split('.')[0]} goes` : q.doubt.pins.join(' to ')}${q.crossing ? ' (crossing)' : ''}: ${verdict}`);
      }
      lines.push(`Wire errors left after answering every question right: ${s.wiresWrongAfter}`);
      for (const w of s.after) lines.push(`- ${w}`);
      const sight = firstSightOf(record, codeId, s, today);
      if (sight) {
        record.firstSight = sight;
        writeFileSync(keptFile(photo), JSON.stringify(record, null, 1));
      }
      const first = record.firstSight;
      if (first) {
        lines.push(`First sight (${first.date}, code ${first.code}): ${first.parts} part errors, ${first.wires} wire errors, ${first.asked} questions (${first.caught} caught), ${first.after} wire errors after.`);
        firstSights = {
          photos: firstSights.photos + 1,
          parts: [firstSights.parts[0] + first.parts, firstSights.parts[1] + s.parts.length],
          wires: [firstSights.wires[0] + first.wires, firstSights.wires[1] + s.wiresWrong],
          after: [firstSights.after[0] + first.after, firstSights.after[1] + s.wiresWrongAfter],
        };
      } else if (record.code) lines.push(`First sight: none, as the code changed between this read (code ${record.code}) and its answer.`);
      else lines.push('First sight: none, as this photo was read before first sights were kept.');
      row += ` ${s.parts.length} | ${s.partsAfter} | ${s.wiresWrong} | ${s.asked.length} (${caught} caught) | ${s.wiresWrongAfter} | ${first ? `${first.parts} / ${first.wires} / ${first.after}` : '-'} |`;
    }
    if (outcome) {
      lines.push('', '<details><summary>What was read</summary>', '', '```', ...circuitText(outcome.circuit), ...outcome.notes.map((n) => `note: ${n}`), '```', '</details>');
    }
    rows.push(row);
    blocks.push(lines.join('\n'));
    console.log(lines.slice(2).join('\n'));
  }
  if (!rows.length) return;
  const report = [
    '# Photo reading results',
    '',
    `Prompt ${promptId}, code ${codeId}, looks by ${looks[1].model} (${looks[1].effort}) and ${looks[3].model} (${looks[3].effort}).`,
    '',
    ...(firstSights.photos
      ? [
          `First sight against now, on the ${firstSights.photos} photo${firstSights.photos === 1 ? '' : 's'} with a first sight: part errors ${firstSights.parts[0]} then, ${firstSights.parts[1]} now; wire errors ${firstSights.wires[0]} then, ${firstSights.wires[1]} now; after the questions ${firstSights.after[0]} then, ${firstSights.after[1]} now. First sight is the honest score: nothing had been fixed for those photos yet.`,
          '',
        ]
      : []),
    ...(totals.photos
      ? [`On the ${totals.photos} scored photo${totals.photos === 1 ? '' : 's'}: ${totals.parts} part errors, ${totals.partsAfter} after the questions; ${totals.wires} wire errors, ${totals.wiresAfter} after the questions.`, '']
      : []),
    '| Photo | Reads | Cost | Part errors | Part errors after | Wire errors | Questions | Wire errors after | First sight (parts / wires / after) |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...rows,
    '',
    ...blocks.flatMap((b) => [b, '']),
  ].join('\n');
  writeFileSync(join(folder, provider.results), report);
  console.log(`\nResults: ${join(folder, provider.results)}${spent ? `. This run cost about ${dollars(spent)}.` : ''}`);
}

await main();
