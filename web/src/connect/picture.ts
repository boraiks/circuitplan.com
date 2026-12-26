// The diagram as a picture to send: what goes where, on one page. The board, every module and every wire, the same
// wires in words under it, and the site's mark in a strip at the foot, as on the picture of the breadboard. Drawn here
// from what is known already, twice as fine as it is large: how the screen has it, and how much of it, makes no difference.

import { resistorBands } from '../../../core/src/bands.ts';
import { markOf } from '../../../core/src/beside.ts';
import type { CatalogEntry, CatalogPin } from '../../../core/src/catalog.ts';
import type { ConnectResult } from '../../../core/src/connect.ts';
import { isBoard } from '../../../core/src/packages.ts';
import { formatOhms, parseValue } from '../../../core/src/values.ts';
import { drawStrip } from '../mark.ts';
import type { LibraryItem } from '../parts/library.ts';
import { PICTURE } from '../parts/pictures.ts';
import type { Pictured } from '../parts/pictures.ts';
import { paintAbove } from './above.ts';
import type { BenchOf } from './bench.ts';
import { colourOf, isLow } from './bench.ts';
import { pathOf, SYMBOL, tagsOf } from './loom.ts';
import type { Pt } from './loom.ts';
import { CARD, sheetOf } from './sheet.ts';
import type { Sheet } from './sheet.ts';
import { HEADINGS, jumpersSaid, resistorsSaid } from './texts.ts';

const FINE = 2;
const EDGE = 28;
const TITLE = 54;
// The words under the diagram, in blocks as the page has them: so many columns of them, the room between two, and what
// the parts of a block take.
export const COLUMNS = 3;
export const GAP = 16;
const PAD = 14;
const HEAD = 40;
const LINE = 27;
const MORE = 20;
const SAID = 19;
const INK = '#16191d';
const FAINT = '#5c6168';
const RULE = '#e2e4e0';
// The colours the page has by name, as they are on white.
const inkOf = (css: string): string => (!css.startsWith('var') ? css : css.includes('plus') ? '#d93b3b' : '#222428');
const BANDS: Record<string, string> = { black: '#1b1b1b', brown: '#7a4a1e', red: '#d22f27', orange: '#f28c28', yellow: '#f5d327', green: '#3c9a3c', blue: '#2f63c9', violet: '#8a4fc9', grey: '#8c8c8c', white: '#f2f2f2', gold: '#c9a43a', silver: '#c0c0c0' };

export interface Row {
  label: string;
  // The resistors on it: "1 kΩ + 2 kΩ".
  by?: string;
  at: string;
  colour: string;
  low?: boolean;
}
export interface Group {
  name: string;
  // The module it is of, whose picture is at its head.
  ref?: string;
  rows: Row[];
}
// What else there is to have ready: each with a name, and its wires or a sentence.
export interface Need {
  name: string;
  rows: Row[];
  says?: string;
}
export interface Block {
  group?: Group;
  needs?: Need[];
}

// Every wire in words: a block for each module, and one for what else is needed, the battery with what it goes to. A
// module with no wires says that it has none.
export function wireList(result: ConnectResult, bench: BenchOf, colours: ReadonlyMap<string, string>): Block[] {
  const values = new Map(result.added.map((p) => [p.ref, p.value ?? '']));
  const said = (ref: string) => {
    const ohms = parseValue(values.get(ref) ?? '');
    return ohms === undefined ? (values.get(ref) ?? '') : formatOhms(ohms);
  };
  const groups = result.wires.map((g): Group => ({
    name: g.name,
    ref: g.ref,
    rows: g.rows.flatMap((r): Row[] => {
      // The two wires of a motor can go either way round: one line for both.
      const twins = r.is === 'motor' ? g.rows.filter((x) => x.label === r.label && x.at === r.at) : [r];
      if (twins[0] !== r) return [];
      return [{ label: twins.length > 1 ? `${twins.length} ${r.label}s` : r.label, at: r.at, colour: colourOf(r, colours), ...(isLow(r) ? { low: true } : {}), ...(r.by ? { by: r.by.map(said).join(' + ') } : {}) }];
    }),
  }));
  const resistors = result.added.filter((p) => p.kind === 'resistor');
  const needs: Need[] = [
    ...bench.extras.map((x): Need => ({ name: x.name, rows: x.rows.map((r) => ({ label: r.label, at: r.at, colour: r.colour })) })),
    ...(resistors.length ? [{ name: 'Resistors', rows: [], says: resistorsSaid(resistors.map((r) => said(r.ref))) }] : []),
    ...(result.femaleWires ? [{ name: HEADINGS.jumpers, rows: [], says: jumpersSaid(result.femaleWires) }] : []),
  ];
  return [...groups.map((group) => ({ group })), ...(needs.length ? [{ needs }] : [])];
}

const rowsHigh = (rows: Row[]): number => rows.reduce((n, r) => n + LINE + MORE * (r.at.split(', ').length - 1), 0);
// How many lines a sentence takes, by its length: the blocks are placed before anything is drawn.
const linesIn = (says?: string): number => (!says ? 0 : says.length > 52 ? 2 : 1);
export const highOf = ({ group, needs }: Block): number =>
  2 * PAD - 6 + (group ? HEAD + (group.rows.length ? rowsHigh(group.rows) : LINE) : 0) + (needs ? HEAD - 8 + needs.reduce((n, x) => n + 24 + rowsHigh(x.rows) + linesIn(x.says) * SAID + 8, 0) : 0);

// The blocks in columns, each whole and under the shortest so far.
export function columnsOf(blocks: Block[], count = COLUMNS): Block[][] {
  const columns: Block[][] = Array.from({ length: count }, () => []);
  const high = (c: Block[]) => c.reduce((n, b) => n + highOf(b) + GAP, 0);
  for (const b of blocks) columns.reduce((a, c) => (high(c) < high(a) ? c : a)).push(b);
  return columns;
}

const loaded = async (src: string): Promise<HTMLImageElement> => {
  const image = new Image();
  image.src = src;
  await image.decode();
  return image;
};

// The pictures of the parts: those the page has, and any it has not come to yet.
async function imagesOf(parts: Pictured[], have: ReadonlyMap<string, string>): Promise<Map<string, HTMLImageElement>> {
  const out = new Map<string, HTMLImageElement>();
  const missing = parts.filter((p) => !have.has(p.id));
  const painted = new Map<string, string>();
  if (missing.length) {
    try {
      const { createPainter } = await import('../scene/PartScene.ts');
      const painter = createPainter(PICTURE.width, PICTURE.height);
      for (const p of missing) painted.set(p.id, painter.paint(p.model));
      painter.dispose();
    } catch {
      // No 3D on this device: the names alone will do.
    }
  }
  for (const { id } of parts) {
    const src = have.get(id) ?? painted.get(id);
    if (src) out.set(id, await loaded(src));
  }
  return out;
}

interface Asked {
  title: string;
  result: ConnectResult;
  bench: BenchOf;
  colours: ReadonlyMap<string, string>;
  board: LibraryItem;
  parts: Pictured[];
  pictures: ReadonlyMap<string, string>;
}

export async function pictureOf({ title, result, bench, colours, board, parts, pictures }: Asked): Promise<string> {
  // One module alone is not so far from its board.
  const few = bench.tiles.length === 1;
  const sheet = sheetOf(bench, board.chip!, few ? 880 : 1080);
  const [images, above] = await Promise.all([
    imagesOf(parts, pictures),
    paintAbove(board, sheet.face, Math.round(sheet.board.w * FINE)).then(loaded, () => undefined),
  ]);
  // One module and what else it needs: two, each half as wide.
  const blocks = wireList(result, bench, colours);
  const count = Math.max(2, Math.min(COLUMNS, blocks.length));
  const columns = columnsOf(blocks, count);
  const words = Math.ceil(Math.max(...columns.map((c) => c.reduce((n, b) => n + highOf(b) + GAP, 0))));
  const wide = sheet.wide + 2 * EDGE;
  const top = EDGE + TITLE;
  const under = top + sheet.high + 34;
  const mark = 26;
  const high = under + words + 6;

  const page = document.createElement('canvas');
  page.width = wide * FINE;
  page.height = Math.round((high + mark * 1.8) * FINE);
  const g = page.getContext('2d')!;
  g.scale(FINE, FINE);
  g.imageSmoothingQuality = 'high';
  g.fillStyle = '#fff';
  g.fillRect(0, 0, wide, high + 2 * mark);
  const style = getComputedStyle(document.documentElement);
  const fonts = { sans: style.getPropertyValue('--sans').trim() || 'sans-serif', mono: style.getPropertyValue('--mono').trim() || 'monospace' };
  const pen = penOf(g, fonts);
  pen.text(title, EDGE, EDGE + 14, { size: 24, weight: 800, most: sheet.wide });

  g.save();
  g.translate(EDGE, top);
  drawBoard(g, pen, sheet, above);
  for (const card of sheet.cards) drawCard(g, pen, card, images);
  drawWires(g, sheet);
  drawPins(g, pen, sheet, board.chip!);
  g.restore();

  g.fillStyle = RULE;
  g.fillRect(EDGE, under - 18, sheet.wide, 1);
  const across = (sheet.wide + GAP) / count;
  const pictureFor = (ref?: string) => images.get(bench.tiles.find((t) => t.ref === ref)?.picture ?? '');
  columns.forEach((column, i) => {
    let y = under;
    for (const block of column) {
      drawBlock(g, pen, block, EDGE + i * across, y, across - GAP, pictureFor(block.group?.ref));
      y += highOf(block) + GAP;
    }
  });
  drawStrip(g, 0, high, mark, fonts.sans);
  return page.toDataURL('image/png');
}

// --- drawing ---

type Pen = ReturnType<typeof penOf>;
interface Say {
  size: number;
  weight?: number;
  mono?: boolean;
  colour?: string;
  align?: CanvasTextAlign;
  // As wide as it may be: a longer text is drawn smaller.
  most?: number;
}
function penOf(g: CanvasRenderingContext2D, fonts: { sans: string; mono: string }) {
  const set = ({ size, weight = 400, mono }: Say, shrink = 1) => (g.font = `${weight} ${size * shrink}px ${mono ? fonts.mono : fonts.sans}`);
  return {
    wide(text: string, say: Say): number {
      set(say);
      return g.measureText(text).width;
    },
    text(text: string, x: number, y: number, say: Say): void {
      set(say);
      const wide = g.measureText(text).width;
      if (say.most && wide > say.most) set(say, say.most / wide);
      g.fillStyle = say.colour ?? INK;
      g.textAlign = say.align ?? 'left';
      g.textBaseline = 'middle';
      g.fillText(text, x, y);
    },
  };
}

function box(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number, fill: string, line?: string): void {
  g.beginPath();
  g.roundRect(x, y, w, h, r);
  g.fillStyle = fill;
  g.fill();
  if (!line) return;
  g.strokeStyle = line;
  g.lineWidth = 1;
  g.stroke();
}
const dot = (g: CanvasRenderingContext2D, { x, y }: Pt, r: number, colour: string) => {
  g.beginPath();
  g.arc(x, y, r, 0, 2 * Math.PI);
  g.fillStyle = colour;
  g.fill();
  g.strokeStyle = '#fff';
  g.lineWidth = 1.5;
  g.stroke();
};

function drawBoard(g: CanvasRenderingContext2D, pen: Pen, { board, face, pitch }: Sheet, above?: HTMLImageElement): void {
  if (above) return void g.drawImage(above, board.x, board.y, board.w, board.h);
  box(g, board.x, board.y, board.w, board.h, 10, '#ebedea');
  for (const p of face.at.values()) dot(g, { x: board.x + board.w / 2 + p.x * pitch, y: board.y + board.h / 2 + p.y * pitch }, 3, '#9aa098');
}

function drawCard(g: CanvasRenderingContext2D, pen: Pen, { tile, side, x, y, high, labels }: Sheet['cards'][number], images: Map<string, HTMLImageElement>): void {
  box(g, x + 0.5, y + 0.5, CARD - 1, high - 1, 14, '#fff', RULE);
  const said = { size: 11.5, weight: 600, mono: true } as const;
  const wide = Math.max(0, ...labels.map((l) => pen.wide(l.chip.label, said) + 18));
  const [from, to] = side === 'left' ? [x + 7, x + CARD - wide - 12] : [x + wide + 12, x + CARD - 7];
  const image = tile.picture ? images.get(tile.picture) : undefined;
  const bare = !labels.length;
  const w = Math.min(bare ? 92 : 118, to - from);
  const h = image ? (w * PICTURE.height) / PICTURE.width : 0;
  const middle = (from + to) / 2;
  const start = y + (high - h - (bare ? 34 : 18)) / 2;
  if (image) g.drawImage(image, middle - w / 2, start, w, h);
  pen.text(tile.name, middle, start + h + 10, { size: 12.5, weight: 700, align: 'center', most: to - from });
  if (bare) pen.text(HEADINGS.loose, middle, start + h + 27, { size: 12, align: 'center', colour: '#6b4d00' });
  for (const { chip, place, y: at } of labels) {
    const own = pen.wide(chip.label, said) + 18;
    const left = side === 'left' ? x + CARD - own : x;
    box(g, left + 0.5, at - 10.5, own - 1, 21, 6, place ? '#f4f5f3' : '#fff', '#cfd3cc');
    // Its mark in the colour of its wire, at the side the wire leaves it.
    g.save();
    g.beginPath();
    g.roundRect(left, at - 11, own, 22, 6);
    g.clip();
    g.fillStyle = inkOf(chip.colour);
    g.fillRect(side === 'left' ? left + own - 4 : left, at - 11, 4, 22);
    g.restore();
    pen.text(chip.label, side === 'left' ? left + 7 : left + 11, at + 0.5, said);
  }
}

function drawWires(g: CanvasRenderingContext2D, sheet: Sheet): void {
  g.lineCap = 'round';
  g.lineJoin = 'round';
  const stroke = (d: Path2D, colour: string, width: number) => {
    g.strokeStyle = colour;
    g.lineWidth = width;
    g.stroke(d);
  };
  const stripe = (d: Path2D) => {
    g.save();
    g.lineCap = 'butt';
    g.setLineDash([5, 6]);
    stroke(d, '#fff', 1);
    g.restore();
  };
  for (const net of sheet.nets) {
    const paths = net.wires.map((w) => ({ ...w.cable, d: new Path2D(pathOf(w.points, net.joins)) }));
    // Where two cross, the one above has a gap on each side of it.
    for (const p of paths) stroke(p.d, '#fff', 7);
    for (const p of paths) {
      stroke(p.d, inkOf(p.colour), 2.6);
      if (p.low) stripe(p.d);
    }
  }
  for (const net of sheet.nets) {
    for (const at of net.joins) dot(g, at, 3.6, inkOf(net.colour));
    dot(g, net.end, 4.2, inkOf(net.colour));
  }
  for (const { cable, on } of sheet.resistors) {
    if (on.stub) {
      const d = new Path2D(pathOf(on.stub));
      stroke(d, '#fff', 7);
      stroke(d, '#222428', 2.6);
      on.stub.forEach((p, i) => dot(g, p, 3.6, i ? '#222428' : inkOf(cable.colour)));
    }
    for (const r of on.symbols) {
      g.save();
      g.translate(r.at.x, r.at.y);
      if (r.upright) g.rotate(Math.PI / 2);
      g.fillStyle = '#fff';
      g.fillRect(-SYMBOL.reach, -3.5, 2 * SYMBOL.reach, 7);
      stroke(new Path2D(`M${-SYMBOL.reach} 0H${SYMBOL.reach}`), '#9aa0a6', 1.8);
      box(g, -SYMBOL.body, -SYMBOL.high / 2, 2 * SYMBOL.body, SYMBOL.high, 3.5, '#efe0bd', '#a88f5c');
      (resistorBands(parseValue(r.value) ?? 0) ?? []).slice(0, 4).forEach((b, i) => {
        g.fillStyle = BANDS[b] ?? b;
        g.fillRect([-6.5, -3, 0.5, 5][i], -SYMBOL.high / 2, 1.9, SYMBOL.high);
      });
      g.restore();
    }
  }
}

// The names at the pins that have a wire, over the board's own print of them.
function drawPins(g: CanvasRenderingContext2D, pen: Pen, { pins, pitch }: Sheet, chip: CatalogEntry): void {
  const printed = (name: string) => (isBoard(chip.package.type) ? markOf(chip.package.type, chip.pins.find((p: CatalogPin) => p.name === name)!) : name.replace(/^GND\d$/, 'GND'));
  const tags = tagsOf(pins.map((p) => printed(p.pin)), pitch, chip.package.type === 'UNO');
  for (const p of pins) {
    const text = printed(p.pin);
    const tag = tags.get(text)!;
    const far = tag.upright ? 0.62 * pitch + tag.long / 2 : Math.max(0.84 * pitch, 6 + tag.high / 2);
    g.save();
    g.translate(p.x, p.y + (p.row === 'top' ? 1 : -1) * far);
    if (tag.upright) g.rotate(-Math.PI / 2);
    box(g, -tag.long / 2, -tag.high / 2, tag.long, tag.high, 3, '#fff');
    pen.text(text, 0, 0.5, { size: tag.size, weight: 700, mono: true, align: 'center' });
    g.restore();
  }
}

// A block as the page has it: a frame, the module with its name at the head, and a line for each wire.
function drawBlock(g: CanvasRenderingContext2D, pen: Pen, { group, needs }: Block, x: number, y: number, wide: number, image?: HTMLImageElement): void {
  box(g, x + 0.5, y + 0.5, wide - 1, highOf({ group, needs }) - 1, 14, '#fff', '#d3d6d0');
  const [left, across] = [x + PAD, wide - 2 * PAD];
  let at = y + PAD - 3;
  if (group) {
    if (image) {
      box(g, left, at, 46, 33, 7, '#f4f5f3');
      g.drawImage(image, left, at, 46, (46 * PICTURE.height) / PICTURE.width);
    }
    const from = image ? 56 : 0;
    pen.text(group.name, left + from, at + 17, { size: 15.5, weight: 700, most: across - from });
    at += HEAD;
    if (!group.rows.length) pen.text(HEADINGS.loose, left, at + LINE / 2, { size: 13.5, colour: '#6b4d00' });
    drawRows(g, pen, group.rows, left, at, across);
  }
  if (needs) {
    pen.text(HEADINGS.added, left, at + 13, { size: 15.5, weight: 700, most: across });
    at += HEAD - 8;
    for (const n of needs) {
      pen.text(n.name, left, at + 12, { size: 13.5, weight: 700, most: across });
      at += 24;
      drawRows(g, pen, n.rows, left, at, across);
      at += rowsHigh(n.rows);
      if (n.says) {
        linesOf(pen, n.says, linesIn(n.says) > 1 ? across : Infinity).forEach((line, i) => pen.text(line, left, at + SAID * (i + 0.5), { ...SENTENCE, most: across }));
        at += linesIn(n.says) * SAID;
      }
      at += 8;
    }
  }
}
const SENTENCE = { size: 13.5, colour: FAINT } as const;
// A sentence on two lines where it is longer than one.
function linesOf(pen: Pen, text: string, wide: number): string[] {
  if (pen.wide(text, SENTENCE) <= wide) return [text];
  const words = text.split(' ');
  let n = words.length - 1;
  while (n > 1 && pen.wide(words.slice(0, n).join(' '), SENTENCE) > wide) n--;
  return [words.slice(0, n).join(' '), words.slice(n).join(' ')];
}
// The labels on one side and the pins on the other, in line in every block, with a rule between two rows.
function drawRows(g: CanvasRenderingContext2D, pen: Pen, rows: Row[], x: number, y: number, wide: number): void {
  const half = Math.round(wide * 0.46);
  let top = y;
  rows.forEach((r, i) => {
    if (i) {
      g.fillStyle = RULE;
      g.fillRect(x, top, wide, 1);
    }
    let at = top + LINE / 2 + 0.5;
    box(g, x, at - 2.5, 14, 5, 2.5, inkOf(r.colour));
    if (r.low) {
      g.fillStyle = '#fff';
      g.fillRect(x + 4.5, at - 0.75, 5, 1.5);
    }
    const room = half - 40;
    const say: Say = { size: 14, mono: true, most: room };
    pen.text(r.label, x + 23, at, r.by ? { ...say, most: room / 2 } : say);
    if (r.by) {
      const used = Math.min(pen.wide(r.label, say), room / 2);
      pen.text(r.by, x + 23 + used + 6, at, { size: 11.5, colour: FAINT, most: room - 6 - used });
    }
    g.strokeStyle = '#9aa098';
    g.lineWidth = 1.5;
    g.stroke(new Path2D(`M${x + half - 10} ${at}h14m-4 -3.500l4 3.500l-4 3.500`));
    for (const to of r.at.split(', ')) {
      pen.text(to, x + half + 15, at, { size: 14, weight: 700, mono: true, most: wide - half - 15 });
      at += MORE;
    }
    top += LINE + MORE * (r.at.split(', ').length - 1);
  });
}
