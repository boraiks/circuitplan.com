// How well are real photos read? Each photo in a folder is read the way the site reads it (the
// same prompt, models and steps: server/read.ts and core/src/read-flow.ts), and what came out is
// compared with an answer written by hand. Reads cost money, so nothing is sent without --yes.
// What was read is kept beside the photos, so scoring it again costs nothing.
//
//   npm run measure -- <folder>                 what would be read, and about what it costs
//   npm run measure -- <folder> --yes           read the photos not read yet, then score them all
//   npm run measure -- <folder> --yes --fresh   read every photo again (after a prompt change)
//   --only <name>                               just the photos whose file name holds this
//
// Beside each photo (lab-1.jpg) goes its answer (lab-1.answer.json): the circuit as drawn, in the
// site's circuit format. Pins are named as on the Check screen (R1.1, C1.+, D1.A, Q1.B); chip pins
// by number or by name (U1.2 or U1.TRIG). Parts are matched by ref, then by kind and value, so a
// drawing without refs needs no guessing which made-up ref the reader gave each part.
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
import { CIRCUIT_FORMAT, SAME_ENDS } from '../core/src/circuit.ts';
import type { Circuit, Doubt, Part, PartKind } from '../core/src/circuit.ts';
import { createCatalog } from '../core/src/catalog.ts';
import { inUnit, unitsOf } from '../core/src/chip-units.ts';
import type { CatalogEntry } from '../core/src/catalog.ts';
import { SAME_LEGS } from '../core/src/devices.ts';
import { splitNet } from '../core/src/edit.ts';
import { matchPart } from '../core/src/naming.ts';
import { readSchematic } from '../core/src/read-flow.ts';
import type { ReadOutcome, Readers, Turn } from '../core/src/read-flow.ts';
import { DOUBT_CROSSING } from '../core/src/reading.ts';
import { READING_PROMPT } from '../core/src/reading-prompt.ts';
import { validateCircuit } from '../core/src/validate.ts';
import { parseValue } from '../core/src/values.ts';
import type { Look, ReadAnswer } from './protocol.ts';
import { handleRead, looksFrom } from './read.ts';
import type { ReadEnv } from './read.ts';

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
  // The code the photo was first read with (codeId), set on its first read only.
  code?: string;
  firstSight?: FirstSight;
}

// How the first read of a photo scored, with the code it was read with.
interface FirstSight {
  code: string;
  date: string;
  parts: number;
  wires: number;
  asked: number;
  caught: number;
  after: number;
}

const PHOTO = /\.(jpe?g|png|webp|bmp|gif|tiff?|heic|heif)$/i;
const promptId = createHash('sha256').update(READING_PROMPT).digest('hex').slice(0, 12);
// Everything that turns a picture into a scored circuit: the reading code, the parts list and
// this file.
const codeId = (() => {
  const hash = createHash('sha256');
  const files = [
    ...readdirSync(new URL('core/src/', root)).filter((f) => f.endsWith('.ts')).map((f) => `core/src/${f}`),
    ...readdirSync(new URL('catalog/parts/', root)).filter((f) => f.endsWith('.json')).map((f) => `catalog/parts/${f}`),
    'server/read.ts',
    'server/protocol.ts',
    'server/measure.ts',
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
function settings(): ReadEnv {
  try {
    return parseEnv(readFileSync(new URL('.env.local', root), 'utf8').replace(/^﻿/, '')) as ReadEnv;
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

// picture: the picture as sent, turned clockwise this far if a turn is given.
function readersFor(kept: Kept, buy: boolean, picture: (turn?: Turn) => string, env: ReadEnv): Readers {
  const lookFrom = (looks: Partial<Record<Look, unknown>>, turn?: Turn) => (n: Look) => async () => {
    if (n in looks) return looks[n];
    if (!buy) throw new NotRead(`look ${n}${turn ? ` at the page turned ${turn}°` : ''} is not kept`);
    const raw = await lookNow(n, picture(turn), env, kept.usage, turn);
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

// --- Scoring -----------------------------------------------------------------------------------

interface Answer {
  parts: Part[];
  nets: { name: string; pins: string[] }[];
  supplies: { net: string; volts: number }[];
}

const refOf = (pin: string) => pin.slice(0, pin.indexOf('.'));
const legOf = (pin: string) => pin.slice(pin.indexOf('.') + 1);
const family = (kind: PartKind) => (kind === 'ic' ? 'ic' : 'two');
const entryOf = (p: Part): CatalogEntry | undefined => (p.part ? (catalog.entry(p.part) ?? matchPart(p.part, catalog).entry) : undefined);
const describe = (p: Part) => `${p.ref} (${[p.kind === 'ic' ? '' : p.kind, p.part ?? p.value ?? ''].filter(Boolean).join(' ')})`;

function sameValue(x?: string, y?: string): boolean {
  if (!x || !y) return !x && !y;
  const u = parseValue(x);
  const v = parseValue(y);
  if (u !== undefined && v !== undefined) return Math.abs(u - v) <= 1e-9 * Math.max(Math.abs(u), Math.abs(v));
  return x.toLowerCase() === y.toLowerCase();
}
function samePart(x?: string, y?: string): boolean {
  if (!x || !y) return !x && !y;
  const a = catalog.entry(x) ?? matchPart(x, catalog).entry;
  const b = catalog.entry(y) ?? matchPart(y, catalog).entry;
  return a && b ? a.id === b.id : x.toUpperCase() === y.toUpperCase();
}

// The answer's pins in the names the site uses: a chip pin number becomes its name.
function loadAnswer(file: string): { answer: Answer; warnings: string[] } {
  const raw = JSON.parse(readFileSync(file, 'utf8')) as Partial<Answer>;
  const parts = (raw.parts ?? []).map((p) => ({ ...p, ref: p.ref.toUpperCase() }));
  const warnings: string[] = [];
  const pinName = (pin: string) => {
    const ref = refOf(pin).toUpperCase();
    const leg = legOf(pin);
    const part = parts.find((p) => p.ref === ref);
    if (!part) warnings.push(`the answer has a pin ${pin} of no part`);
    const entry = part && entryOf(part);
    const name = entry && (/^\d+$/.test(leg) ? entry.pins.find((x) => x.number === Number(leg)) : entry.pins.find((x) => x.name.toUpperCase() === leg.toUpperCase()))?.name;
    return `${ref}.${(name ?? leg).toUpperCase()}`;
  };
  const answer: Answer = { parts, nets: (raw.nets ?? []).map((n) => ({ name: n.name, pins: n.pins.map(pinName) })), supplies: raw.supplies ?? [] };
  const circuit: Circuit = { format: CIRCUIT_FORMAT, title: 'answer', ...answer, parts: parts.map((p) => ({ ...p, part: entryOf(p)?.id ?? p.part })) };
  for (const issue of validateCircuit(circuit, catalog)) warnings.push(`answer: ${issue.message}`);
  return { answer, warnings };
}

// Which read part is which part of the answer: the same ref, then the same kind and value, then
// the same kind.
function pairUp(read: Part[], answer: Part[]): Map<string, Part> {
  const pairs = new Map<string, Part>();
  const taken = new Set<string>();
  const pass = (ok: (r: Part, a: Part) => boolean) => {
    for (const r of read) {
      if (pairs.has(r.ref)) continue;
      const a = answer.find((x) => !taken.has(x.ref) && ok(r, x));
      if (!a) continue;
      pairs.set(r.ref, a);
      taken.add(a.ref);
    }
  };
  // A name only counts first when the part matches too: a reading may number two chips the other way round.
  const same = (r: Part, a: Part) => r.kind === a.kind && sameValue(r.value, a.value) && samePart(r.part, a.part);
  pass((r, a) => r.ref.toUpperCase() === a.ref && same(r, a));
  pass(same);
  pass((r, a) => r.ref.toUpperCase() === a.ref && family(r.kind) === family(a.kind));
  pass((r, a) => r.kind === a.kind);
  return pairs;
}

interface Score {
  parts: string[];
  partsRight: number;
  wires: string[];
  wiresWrong: number;
  supplies: string[];
  asked: { doubt: Doubt; crossing: boolean; keep: boolean | undefined }[];
  wiresWrongAfter: number;
  after: string[];
}

function score(read: Circuit, answer: Answer): Score {
  const pairs = pairUp(read.parts, answer.parts);
  const parts: string[] = [];
  let partsRight = 0;
  for (const r of read.parts) {
    const a = pairs.get(r.ref);
    if (!a) {
      parts.push(`extra part ${describe(r)}`);
      continue;
    }
    const wrong: string[] = [];
    if (r.kind !== a.kind) wrong.push(`kind ${r.kind}, is ${a.kind}`);
    else if (r.kind === 'ic' && !samePart(r.part, a.part)) wrong.push(`part ${r.part ?? 'none'}, is ${a.part ?? 'none'}`);
    if (r.kind !== 'ic' && !sameValue(r.value, a.value)) wrong.push(`value ${r.value ?? 'none'}, is ${a.value ?? 'none'}`);
    if (wrong.length) parts.push(`${a.ref}${r.ref !== a.ref ? ` (read as ${r.ref})` : ''}: ${wrong.join('; ')}`);
    else partsRight++;
  }
  const paired = new Set([...pairs.values()].map((a) => a.ref));
  for (const a of answer.parts) if (!paired.has(a.ref)) parts.push(`missing part ${describe(a)}`);

  // Only pins of parts both have count: a missing part is already counted above.
  const answerNet = new Map<string, number>();
  answer.nets.forEach((n, i) => n.pins.forEach((p) => paired.has(refOf(p)) && answerNet.set(p, i)));
  // Which leg of a resistor is leg 1 is anyone's guess: each such part is turned the way that agrees best.
  const turned = new Set<string>();
  const swaps = (a: Part): [string, string][] | undefined => {
    if (SAME_ENDS.has(a.kind)) return [['1', '2']];
    const f = entryOf(a)?.family;
    return f ? SAME_LEGS[f] : undefined;
  };
  // Which of a chip's gates or flip-flops is which is anyone's guess too: each read piece is
  // taken for the answer's piece that agrees best.
  const pieces = new Map<string, Map<number, number>>(); // answer ref -> read piece -> answer piece
  const piecesOf = (a: Part) => {
    const entry = a.kind === 'ic' ? entryOf(a) : undefined;
    return entry && unitsOf(entry).size > 1 ? { entry, units: [...unitsOf(entry).keys()].sort((x, y) => x - y) } : undefined;
  };
  // So is which input of an AND, OR or XOR gate a wire goes to: each gate's inputs may be swapped.
  const inputs = new Map<string, Map<string, string>>(); // answer ref -> answer input -> the one it is taken for
  const SWAPPABLE = new Set(['and', 'or', 'nand', 'nor', 'xor', 'xnor']);
  const inputsOf = (a: Part): string[][] => {
    const entry = a.kind === 'ic' ? entryOf(a) : undefined;
    if (!entry?.gate || !SWAPPABLE.has(entry.gate)) return [];
    return [...unitsOf(entry).values()].map((pins) => pins.filter((p) => p.type === 'input').map((p) => p.name.toUpperCase())).filter((l) => l.length > 1);
  };
  const toAnswer = (pin: string): string | undefined => {
    const a = pairs.get(refOf(pin));
    if (!a) return undefined;
    let leg = legOf(pin).toUpperCase();
    const chip = piecesOf(a);
    const own = chip?.entry.pins.find((x) => x.name.toUpperCase() === leg);
    const piece = own?.unit !== undefined ? pieces.get(a.ref)?.get(own.unit) : undefined;
    if (own && piece !== undefined && piece !== own.unit) {
      const twin = chip!.entry.pins.find((x) => x.unit === piece && inUnit(x) === inUnit(own));
      if (twin) leg = twin.name.toUpperCase();
    }
    leg = inputs.get(a.ref)?.get(leg) ?? leg;
    const pair = turned.has(a.ref) ? swaps(a)?.find((x) => x.includes(leg)) : undefined;
    if (pair) leg = pair[1 - pair.indexOf(leg)];
    return `${a.ref}.${leg}`;
  };
  const mapped = (c: Circuit) => c.nets.map((n) => n.pins.map(toAnswer).filter((p): p is string => !!p));
  const agreement = () => {
    let n = 0;
    for (const net of mapped(read)) for (let i = 0; i < net.length; i++) for (let j = i + 1; j < net.length; j++) if (answerNet.has(net[i]) && answerNet.get(net[i]) === answerNet.get(net[j])) n++;
    return n;
  };
  for (let round = 0; round < 3; round++) {
    let changed = false;
    for (const a of answer.parts) {
      if (!paired.has(a.ref)) continue;
      const chip = piecesOf(a);
      for (const [i, x] of (chip?.units ?? []).entries()) {
        for (const y of chip!.units.slice(i + 1)) {
          const map = new Map(pieces.get(a.ref) ?? chip!.units.map((u) => [u, u]));
          const swap = () => {
            const [from, to] = [[...map].find(([, v]) => v === x)![0], [...map].find(([, v]) => v === y)![0]];
            map.set(from, y).set(to, x);
            pieces.set(a.ref, map);
          };
          const before = agreement();
          swap();
          if (agreement() > before) changed = true;
          else swap();
        }
      }
      for (const group of inputsOf(a)) {
        for (const [i, x] of group.entries()) {
          for (const y of group.slice(i + 1)) {
            const map = inputs.get(a.ref) ?? new Map<string, string>();
            inputs.set(a.ref, map);
            const swap = () => {
              const [to, from] = [map.get(x) ?? x, map.get(y) ?? y];
              map.set(x, from).set(y, to);
            };
            const before = agreement();
            swap();
            if (agreement() > before) changed = true;
            else swap();
          }
        }
      }
      if (!swaps(a)) continue;
      const before = agreement();
      turned.has(a.ref) ? turned.delete(a.ref) : turned.add(a.ref);
      if (agreement() > before) changed = true;
      else turned.has(a.ref) ? turned.delete(a.ref) : turned.add(a.ref);
    }
    if (!changed) break;
  }

  // Wires: a read wire that joins pins the answer keeps apart, and an answer wire the read split.
  const wiresOf = (c: Circuit) => {
    const lines: string[] = [];
    let wrong = 0;
    const nets = mapped(c);
    const readNet = new Map<string, number>();
    nets.forEach((n, i) => n.forEach((p) => readNet.set(p, i)));
    const groups = (pins: string[], by: Map<string, number>) => {
      const out = new Map<string, string[]>();
      for (const p of pins) out.set(by.has(p) ? String(by.get(p)) : p, [...(out.get(by.has(p) ? String(by.get(p)) : p) ?? []), p]);
      return [...out.values()];
    };
    for (const net of nets) {
      const g = groups(net, answerNet);
      if (g.length < 2) continue;
      wrong += g.length - 1;
      lines.push(`joined, but apart on the drawing: ${g.map((x) => x.join(' ')).join(' | ')}`);
    }
    for (const net of answer.nets) {
      const pins = net.pins.filter((p) => paired.has(refOf(p)));
      const g = groups(pins, readNet);
      if (g.length < 2) continue;
      wrong += g.length - 1;
      lines.push(`apart, but joined on the drawing (${net.name}): ${g.map((x) => x.join(' ')).join(' | ')}`);
    }
    return { lines, wrong };
  };
  const before = wiresOf(read);

  // Supplies, on the wire they power.
  const supplies: string[] = [];
  const readNetOf = (pin: string) => read.nets.find((n) => n.pins.some((p) => toAnswer(p) === pin));
  for (const s of answer.supplies) {
    const net = answer.nets.find((n) => n.name === s.net);
    const there = net?.pins.map(readNetOf).find((n) => !!n);
    const volts = there && read.supplies.find((x) => x.net === there.name)?.volts;
    if (volts === undefined) supplies.push(`no supply read on ${s.net} (${s.volts} V)`);
    else if (volts !== s.volts) supplies.push(`${s.net} read as ${volts} V, is ${s.volts} V`);
  }

  // The questions, answered the way the drawing says: keep a doubted wire if its two pins are on
  // one wire of the answer. Removing one takes its pins away, as on the Check screen.
  const truth = (d: Doubt) => {
    const [p, q] = d.pins.map(toAnswer);
    if (!p || !q) return undefined;
    return answerNet.has(p) && answerNet.get(p) === answerNet.get(q);
  };
  const asked: Score['asked'] = [];
  let left = read;
  for (let i = 0; left.doubts?.length && i < 100; i++) {
    const [doubt, ...rest] = left.doubts;
    const keep = truth(doubt);
    asked.push({ doubt, crossing: doubt.note === DOUBT_CROSSING, keep });
    const settled = { ...left, doubts: rest.length ? rest : undefined };
    const net = left.nets.find((n) => n.pins.includes(doubt.pins[0]));
    left = keep === false && doubt.away && net ? splitNet(settled, net.name, doubt.away) : settled;
  }
  const after = wiresOf(left);
  return { parts, partsRight, wires: before.lines, wiresWrong: before.wrong, supplies, asked, wiresWrongAfter: after.wrong, after: after.lines };
}

const circuitText = (c: Circuit) => [
  `parts: ${c.parts.map((p) => `${p.ref} ${p.kind === 'ic' ? (p.part ?? 'ic') : `${p.kind}${p.value ? ` ${p.value}` : ''}`}`).join(', ')}`,
  ...c.nets.map((n) => `${n.name}${c.supplies.some((s) => s.net === n.name) ? ` (${c.supplies.find((s) => s.net === n.name)!.volts} V)` : ''}: ${n.pins.join(' ')}`),
];

// --- The run -----------------------------------------------------------------------------------

const USAGE = 'Usage: npm run measure -- <folder of photos> [--yes] [--fresh] [--only <name>] [--effort low|medium|high]';

async function main() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { yes: { type: 'boolean' }, fresh: { type: 'boolean' }, only: { type: 'string' }, effort: { type: 'string' } } });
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
  const keptDir = join(folder, '.reads');
  // --effort tries the cheap looks at another effort than .env.local sets.
  const env = { ...settings(), ...(values.effort ? { READ_EFFORT: values.effort } : {}) };
  const keptFile = (photo: string) => join(keptDir, `${photo}.json`);
  const kept = new Map<string, Kept>();
  for (const photo of photos) {
    if (!values.fresh && existsSync(keptFile(photo))) kept.set(photo, JSON.parse(readFileSync(keptFile(photo), 'utf8')));
  }
  // A photo read before keeps its first sight through --fresh; only its first read ever gets one.
  const readBefore = (photo: string): Kept | undefined => (existsSync(keptFile(photo)) ? JSON.parse(readFileSync(keptFile(photo), 'utf8')) : undefined);
  const today = new Date().toISOString().slice(0, 10);
  let firstSights = { photos: 0, parts: [0, 0], wires: [0, 0], after: [0, 0] };
  const toRead = photos.filter((p) => !kept.has(p));
  const looks = looksFrom(env);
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
    else if (!env.ANTHROPIC_API_KEY?.trim()) {
      console.log('There is no ANTHROPIC_API_KEY in .env.local.');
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
    const since = old ? (old.firstSight ? { firstSight: old.firstSight } : {}) : { code: codeId };
    const record: Kept = kept.get(photo) ?? { prompt: promptId, photo: { width: 0, height: 0 }, looks: {}, usage: [], ...since };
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
      outcome = await readSchematic(readersFor(record, buy, pictureFor, env), catalog);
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
      row += ' - | - | - | - | - |';
    } else if (!existsSync(answerFile)) {
      lines.push('No answer yet: write it beside the photo to score this read.');
      if (!record.firstSight && record.code === codeId) lines.push('Write it before changing any code, so this read is scored as first sight.');
      row += ' - | - | - | - | - |';
    } else {
      const { answer, warnings } = loadAnswer(answerFile);
      const s = score(outcome.circuit, answer);
      const crossings = s.asked.filter((q) => q.crossing).length;
      const caught = s.asked.filter((q) => q.keep === false).length;
      for (const w of warnings) lines.push(`Warning: ${w}`);
      lines.push(`Parts: ${s.partsRight} of ${answer.parts.length} right${s.parts.length ? '' : '.'}`);
      for (const p of s.parts) lines.push(`- ${p}`);
      lines.push(`Wire errors before the questions: ${s.wiresWrong}`);
      for (const w of s.wires) lines.push(`- ${w}`);
      for (const w of s.supplies) lines.push(`- ${w}`);
      lines.push(`Questions on the Check screen: ${s.asked.length}${crossings ? ` (${crossings} about crossing lines)` : ''}, ${caught} of them caught a wrong wire`);
      for (const q of s.asked) {
        const verdict = q.keep === undefined ? "can't tell (a part not in the answer)" : q.keep ? 'keep (the read was right)' : 'remove (the read was wrong)';
        lines.push(`- ${q.doubt.pins.join(' to ')}${q.crossing ? ' (crossing)' : ''}: ${verdict}`);
      }
      lines.push(`Wire errors left after answering every question right: ${s.wiresWrongAfter}`);
      for (const w of s.after) lines.push(`- ${w}`);
      if (!record.firstSight && record.code === codeId) {
        record.firstSight = { code: codeId, date: today, parts: s.parts.length, wires: s.wiresWrong, asked: s.asked.length, caught, after: s.wiresWrongAfter };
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
      row += ` ${s.parts.length} | ${s.wiresWrong} | ${s.asked.length} (${caught} caught) | ${s.wiresWrongAfter} | ${first ? `${first.parts} / ${first.wires} / ${first.after}` : '-'} |`;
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
    '| Photo | Reads | Cost | Part errors | Wire errors | Questions | Wire errors after | First sight (parts / wires / after) |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
    ...rows,
    '',
    ...blocks.flatMap((b) => [b, '']),
  ].join('\n');
  writeFileSync(join(folder, 'results.md'), report);
  console.log(`\nResults: ${join(folder, 'results.md')}${spent ? `. This run cost about ${dollars(spent)}.` : ''}`);
}

await main();
