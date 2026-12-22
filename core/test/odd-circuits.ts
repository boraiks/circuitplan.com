// Circuits as odd as a photo, a file or a hand on the keys can make them, for the tests that every
// link opens (web/test/share-links.test.ts): each printable ASCII character and a sample of others in
// every text a circuit has, texts of every length, circuits from one part to far more than a board
// holds, and drawings no link can hold.

import { CIRCUIT_FORMAT } from '../src/circuit.ts';
import type { Circuit } from '../src/circuit.ts';

export interface Odd {
  name: string;
  circuit: Circuit;
  // It gets no link, but a sentence that says so: nonsense, or more than any link holds.
  never?: true;
}

const ASCII = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i));
const OTHERS = {
  tab: 'a\tb',
  'new line': 'a\nb',
  'a file\'s new line': 'a\r\nb',
  nul: 'a\u0000b',
  bell: '\u0007',
  'next line': 'a\u0085b',
  'line separator': 'a\u2028b',
  'curly quotes': '“a” ‘b’',
  'percent code': '%2F%23%00',
  'an address': 'https://example.com/?a=1&b=2#/c/2abc/flat',
  markup: '<b>&amp;</b>',
  slashes: 'a/flat/check\\',
  emoji: '🎛️ 555',
  'a family emoji': '👨‍👩‍👧‍👦',
  'half an emoji': 'a\ud83d',
  'right to left': 'مقاومة ١٠',
  'turned round': '\u202E555\u202C',
  'a space that keeps': 'a\u00a0b',
  'a space of no width': 'a\u200bb',
  'combining marks': 'e\u0301\u0302\u0303',
  Chinese: '电阻',
  Turkish: 'ışık ĞÜŞİÖÇ',
  units: '4,7 kΩ ±5% µ μ °',
  minus: '\u221212V',
  'a mark of byte order': '\uFEFFa',
  'the last character there is': '\u{10FFFF}',
  'an object\'s own': '__proto__',
  constructor: 'constructor',
};

const base = (): Circuit => ({
  format: CIRCUIT_FORMAT,
  title: 'Odd',
  supplies: [{ net: 'VCC', volts: 5 }, { net: 'GND', volts: 0 }],
  parts: [
    { ref: 'R1', kind: 'resistor', value: '330' },
    { ref: 'D1', kind: 'led', value: 'red' },
    { ref: 'U1', kind: 'ic', part: 'NE555P' },
  ],
  nets: [
    { name: 'VCC', pins: ['R1.1', 'U1.VCC'] },
    { name: 'N2', pins: ['R1.2', 'D1.A'] },
    { name: 'GND', pins: ['D1.K', 'U1.GND'] },
  ],
  terminals: [{ name: 'OUT', pin: 'U1.OUT' }],
  layout: { parts: { R1: { x: 100, y: 100, rot: 90 }, D1: { x: 100, y: 200, rot: 90 }, U1: { x: 300, y: 150 } } },
});

// The same circuit with this text in one place. A ref goes to its pins and its place in the drawing
// too, and a supply's name to its net.
const PUT: Record<string, (c: Circuit, text: string) => Circuit> = {
  title: (c, text) => ({ ...c, title: text }),
  value: (c, text) => ({ ...c, parts: c.parts.map((p) => (p.ref === 'R1' ? { ...p, value: text } : p)) }),
  'part number': (c, text) => ({ ...c, parts: c.parts.map((p) => (p.ref === 'U1' ? { ...p, part: text } : p)) }),
  ref: (c, text) => ({
    ...c,
    parts: c.parts.map((p) => (p.ref === 'R1' ? { ...p, ref: text } : p)),
    nets: c.nets.map((n) => ({ ...n, pins: n.pins.map((p) => p.replace(/^R1\./, () => `${text}.`)) })),
    layout: { ...c.layout!, parts: Object.fromEntries(Object.entries(c.layout!.parts).map(([ref, at]) => [ref === 'R1' ? text : ref, at])) },
  }),
  'net name': (c, text) => ({ ...c, nets: c.nets.map((n) => (n.name === 'N2' ? { ...n, name: text } : n)) }),
  'supply name': (c, text) => ({ ...c, supplies: c.supplies.map((s) => (s.net === 'VCC' ? { ...s, net: text } : s)), nets: c.nets.map((n) => (n.name === 'VCC' ? { ...n, name: text } : n)) }),
  'signal name': (c, text) => ({ ...c, terminals: [{ name: text, pin: 'U1.OUT' }] }),
  'words for mains': (c, text) => ({ ...c, runsOn: { is: 'mains', words: text } }),
};

// Resistors and LEDs from one supply to ground.
const rowOf = (parts: number, drawn: boolean): Circuit => {
  const refs = Array.from({ length: parts }, (_, i) => (i % 2 ? `D${(i + 1) / 2}` : `R${i / 2 + 1}`));
  const next = (i: number) => (i % 2 ? 'GND' : i + 1 < parts ? `N${i}` : 'GND');
  const nets = new Map<string, string[]>([['VCC', []], ['GND', []]]);
  const join = (net: string, pin: string) => nets.set(net, [...(nets.get(net) ?? []), pin]);
  refs.forEach((ref, i) => {
    join(i % 2 ? `N${i - 1}` : 'VCC', `${ref}.${i % 2 ? 'A' : '1'}`);
    join(next(i), `${ref}.${i % 2 ? 'K' : '2'}`);
  });
  return {
    ...base(),
    parts: refs.map((ref, i) => (i % 2 ? { ref, kind: 'led', value: 'red' } : { ref, kind: 'resistor', value: '330' })),
    nets: [...nets].map(([name, pins]) => ({ name, pins })),
    terminals: undefined,
    layout: drawn ? { parts: Object.fromEntries(refs.map((ref, i) => [ref, { x: (i % 40) * 90, y: Math.floor(i / 40) * 200, rot: 90 as const }])) } : undefined,
  };
};

export function oddCircuits(): Odd[] {
  const out: Odd[] = [];
  const put = (where: string, what: string, text: string, never?: boolean) => out.push({ name: `${what} in the ${where}`, circuit: PUT[where](base(), text), ...(never ? { never } : {}) });
  for (const where of Object.keys(PUT)) {
    // A pin is written REF.PIN, so a circuit whose ref has a dot is nonsense: the reading leaves it off.
    for (const ch of ASCII) put(where, `"${ch}"`, ch, where === 'ref' && ch === '.');
    for (const [what, text] of Object.entries(OTHERS)) put(where, what, text, where === 'ref' && text.includes('.'));
    put(where, 'nothing', '', where === 'ref');
    put(where, 'only spaces', '   ');
    for (const n of [40, 41, 200, 201, 1000]) put(where, `${n} letters`, 'x'.repeat(n));
    put(where, '999 letters of all sorts', Array.from({ length: 333 }, (_, i) => String.fromCodePoint(0x100 + i * 7, 32 + (i % 13), 0x4e00 + i)).join(''));
    put(where, '1001 letters', 'x'.repeat(1001), where !== 'title');
  }
  put('title', 'emoji over the end', `${'x'.repeat(199)}🎛️🎛️`);
  put('title', 'a page of new lines', '\n'.repeat(500));

  const whole = base();
  const as = (name: string, change: Partial<Circuit>, never?: true) => out.push({ name, circuit: { ...whole, ...change }, ...(never ? { never } : {}) });
  as('no parts', { parts: [], nets: [], supplies: [], terminals: [], layout: { parts: {} } }, true);
  as('one part, joined to nothing', { parts: [whole.parts[0]], nets: [], supplies: [], terminals: undefined, layout: undefined });
  as('parts with no wires', { nets: [], supplies: [], terminals: undefined });
  as('a wire with no pins', { nets: [...whole.nets, { name: 'LOOSE', pins: [] }] });
  const loose = { nets: whole.nets.map((n) => ({ ...n, pins: n.pins.filter((p) => p !== 'D1.K') })) };
  as('a leg left open', { ...loose, open: ['D1.K'] });
  as('legs left open that have wires, or are on no part', { ...loose, open: ['D1.K', 'R1.1', 'R9.1', 'x'] });
  as('volts of every size', { supplies: [{ net: 'VCC', volts: 1500.123456789 }, { net: 'GND', volts: 0 }, { net: 'N2', volts: -1e-7 }] });
  as('volts that are none', { supplies: [{ net: 'VCC', volts: NaN }, { net: 'GND', volts: 0 }] }, true);
  as('two parts of one name', { parts: [...whole.parts, whole.parts[0]] }, true);
  as('a pin on two wires', { nets: [...whole.nets, { name: 'X', pins: ['R1.1', 'D1.A'] }] }, true);
  as('a supply on no wire', { supplies: [...whole.supplies, { net: 'NONE', volts: 3 }] }, true);
  as('doubts not settled', { doubts: [{ pins: ['R1.2', 'D1.A'], note: 'x' }] });
  as('a drawing with places that are none', { layout: { parts: { R1: { x: NaN, y: Infinity }, D1: { x: 1, y: 2 } } } });
  as('a drawing far off the page', { layout: { parts: { R1: { x: 5e8, y: 0 } } } });
  as('a drawing of parts that are not there', { layout: { parts: { ...whole.layout!.parts, Q9: { x: 1, y: 1 } } } });
  as('a drawing off every grid', { layout: { parts: { R1: { x: 1 / 3, y: -0 }, D1: { x: 0.1 + 0.2, y: 1e-9, rot: 270 } }, seen: { R1: [{ x: 1, y: 2 }] }, scale: { x: 1, y: 1 }, sheet: true } });
  as('many signal names', { terminals: Array.from({ length: 300 }, (_, i) => ({ name: `SIGNAL ${i}`, pin: 'U1.OUT' })) });
  // A long breadboard is full with about 60 of these.
  for (const n of [1, 2, 60, 61, 200, 201, 1000]) out.push({ name: `${n} parts, drawn`, circuit: rowOf(n, true) });
  out.push({ name: '240 parts, not drawn', circuit: rowOf(240, false) });
  out.push({ name: '1001 parts', circuit: rowOf(1001, true), never: true });
  // More than fits in a link's 20,000 letters, whichever way it is written.
  out.push({ name: '200 parts with a page of text each', circuit: { ...rowOf(200, true), parts: rowOf(200, true).parts.map((p, i) => ({ ...p, value: Array.from({ length: 300 }, (_, k) => String.fromCodePoint(0x4e00 + ((i * 7919 + k * 104729) % 20000))).join('') })) }, never: true });
  return out;
}

// The circuit a link must open to: without its doubts and where things were in the photo, the title
// cut to 200 letters. A drawing no link can hold is left out (undefined).
export function asSent(c: Circuit): Omit<Circuit, 'title'> {
  const { doubts: _, title: __, layout, ...rest } = c;
  if (!layout) return JSON.parse(JSON.stringify(rest));
  const { seen: ___, scale: ____, sheet: _____, ...drawn } = layout;
  const places = Object.entries(drawn.parts).filter(([ref]) => c.parts.some((p) => p.ref === ref));
  if (places.some(([, at]) => ![at.x, at.y].every((v) => Number.isFinite(v) && Math.abs(v) <= 100_000))) return JSON.parse(JSON.stringify(rest));
  return JSON.parse(JSON.stringify({ ...rest, layout: { ...drawn, parts: Object.fromEntries(places) } }));
}
