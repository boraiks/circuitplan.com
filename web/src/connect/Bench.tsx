// The picture: the board in the middle, the modules around it, and a wire from each label of a module to the
// pin it goes to. The parts are still pictures and the wires are lines over them. Where there is no room for that, on
// a phone, the board and a list are there instead (BoardStrip.tsx).
//
// The wires are worked out again only where something came, went or moved. What is lit is none of that: it is a few
// attributes and the lit wires once more over the others (Lit), and nothing else is drawn for it.

import { Fragment, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { CatalogEntry } from '../../../core/src/catalog.ts';
import type { ConnectAnswer, ConnectQuestion } from '../../../core/src/connect.ts';
import { isBoard } from '../../../core/src/packages.ts';
import { markOf } from '../../../core/src/beside.ts';
import type { LibraryItem } from '../parts/library.ts';
import { PICTURE, usePicture } from '../parts/pictures.ts';
import { resistorBands } from '../../../core/src/bands.ts';
import { parseValue } from '../../../core/src/values.ts';
import { PartIcon } from '../build/PartIcon.tsx';
import { useAbove } from './above.ts';
import { arrange, fitOf } from './arrange.ts';
import type { Laid, PinSpot, Was } from './arrange.ts';
import { GROUND } from './bench.ts';
import type { BenchOf, Cable, Chip, Tile } from './bench.ts';
import { faceOf } from './face.ts';
import { EDGE, joinsOf, liftOf, loom, pathOf, resistorRoom, resistorsOn, sharedOf, STEP, SYMBOL, tagsOf } from './loom.ts';
import type { ChipEnd, PinEnd, Pt, ResistorOn, ResistorsOn, Room, Side, Strand } from './loom.ts';
import { isLit, useKept, useLit } from './pick.ts';
import type { Picker } from './pick.ts';
import { PinMenu } from './PinMenu.tsx';
import { waitedFor } from './state.ts';
import { BUTTONS, SAYS, showsSaid } from './texts.ts';
import { ShortAsk, TileAsk } from './TileAsk.tsx';

// The pins a wire may be moved to, and the one it is on.
export interface Moves {
  now: string;
  pins: { name: string; at: string }[];
}
// The wire that is looked at: "U2.Trig", from its row in the table or its pin in the picture.
export interface Opened {
  key: string;
  from: 'table' | 'bench';
}

interface Props {
  bench: BenchOf;
  board?: LibraryItem;
  items: Map<string, LibraryItem>;
  // What is lit, and kept so.
  picker: Picker;
  questions: ConnectQuestion[];
  // The modules that can't be wired. One that waits for another part is none of them.
  refused: ReadonlySet<string>;
  onAnswer: (ref: string, a: ConnectAnswer) => void;
  onRemove: (ref: string) => void;
  opened?: Opened;
  onOpen: (o?: Opened) => void;
  why: (key: string) => string[];
  moves?: Moves;
  onMove: (pin: string) => void;
  children?: ReactNode;
}

// Narrower than this there is no room for modules on both sides of a board: all of it is drawn smaller then.
const WIDE = 860;
// The most a hole pitch of the board is on the bench, and the most the board is high there.
const PITCH = 19;
const HIGH = 345;
// The air under the stage, where it ends with the window. In a low window it is as high as this all the same.
const UNDER = 14;
const LOW = 420;
// With more modules than this one question is open at a time, and the others are a button.
const FEW = 3;
// A pin as its board prints it.
export const printed = (e: CatalogEntry, name: string): string => {
  const pin = e.pins.find((p) => p.name === name)!;
  return isBoard(e.package.type) ? markOf(e.package.type, pin) : name.replace(/^GND\d$/, 'GND');
};

interface Placed {
  w: number;
  h: number;
  board?: { x: number; y: number; w: number; h: number };
  ends: Record<string, ChipEnd>;
  // The tiles it is of: with others, it is measured again before anything is drawn.
  of: unknown;
}
type Line = { cable: Cable; points: Pt[]; joins: Pt[]; resistors?: ResistorsOn };

const Cross = () => (
  <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
    <path d="M2.5 2.5l7 7M9.5 2.5l-7 7" />
  </svg>
);

// A resistor on its wire, which ends where the leads of the resistor start.
function Resistor({ of: { value, at, upright } }: { of: ResistorOn }) {
  const { reach, body, high } = SYMBOL;
  return (
    <g className="cn-resistor" transform={`translate(${at.x} ${at.y})${upright ? ' rotate(90)' : ''}`}>
      <rect className="cn-resistor-gap" x={-reach} y={-3.5} width={2 * reach} height={7} />
      <path d={`M${-reach} 0H${reach}`} />
      <rect x={-body} y={-high / 2} width={2 * body} height={high} rx={3.5} />
      {(resistorBands(parseValue(value) ?? 0) ?? []).slice(0, 4).map((b, i) => (
        <rect key={i} className="cn-band" x={[-6.5, -3, 0.5, 5][i]} y={-high / 2} width={1.9} height={high} fill={BAND[b] ?? b} />
      ))}
    </g>
  );
}
const BAND: Record<string, string> = { black: '#1b1b1b', brown: '#7a4a1e', red: '#d22f27', orange: '#f28c28', yellow: '#f5d327', green: '#3c9a3c', blue: '#2f63c9', violet: '#8a4fc9', grey: '#8c8c8c', white: '#f2f2f2', gold: '#c9a43a', silver: '#c0c0c0' };

// All that go to one place are drawn as one: first the gap round them, then the wires, black last.
const netsOf = (some: Line[]): Line[][] => [...new Set(some.map((l) => l.cable.to))].map((to) => some.filter((l) => l.cable.to === to).sort((a, b) => Number(a.cable.colour === GROUND) - Number(b.cable.colour === GROUND)));
const dotsOf = (net: Line[]) => {
  const { cable, joins } = net.at(-1)!;
  return joins.map((p) => net.some((l) => l.points.some((q) => q.x === p.x && q.y === p.y)) && <circle key={`${cable.to} ${p.x} ${p.y}`} cx={p.x} cy={p.y} r={3.6} fill={cable.colour} />);
};
function Net({ net, n, lit = false }: { net: Line[]; n: number; lit?: boolean }) {
  const { cable, joins } = net.at(-1)!;
  const paths = net.map((l) => ({ ...l.cable, d: pathOf(l.points, joins), end: l.points.at(-1)! }));
  return (
    <g className={lit ? 'cn-wire cn-wire-lit' : 'cn-wire'} style={{ '--n': Math.min(n, 8) } as React.CSSProperties}>
      {paths.map((p) => <path key={`${p.key} edge`} className="cn-wire-edge" d={p.d} pathLength={1} />)}
      {paths.map((p) => (
        <Fragment key={p.key}>
          {p.colour === GROUND && <path className="cn-wire-rim" d={p.d} pathLength={1} />}
          <path className="cn-wire-line" d={p.d} pathLength={1} stroke={p.colour} />
          {p.low && <path className="cn-wire-low" d={p.d} />}
        </Fragment>
      ))}
      {lit && dotsOf(net)}
      <circle cx={paths[0].end.x} cy={paths[0].end.y} r={4.2} fill={cable.colour} />
    </g>
  );
}

// What is lit is drawn once more over the rest, and the tiles, labels and names that go with it say so to the styles.
function Lit({ lines, box, picker }: { lines: Line[]; box: React.RefObject<HTMLDivElement | null>; picker: Picker }) {
  const lit = useLit(picker);
  const kept = useKept(picker);
  const mine = lit ? lines.filter((l) => isLit(l.cable, lit)) : [];
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const on = new Set(mine.flatMap((l) => [l.cable.from, l.cable.to]));
    const tiles = new Set(!lit ? [] : lit.includes('.') ? mine.map((l) => l.cable.refs[0]) : [lit]);
    const set = (x: Element, name: string, is: boolean) => is !== x.hasAttribute(name) && x.toggleAttribute(name, is);
    set(el, 'data-focus', !!lit);
    for (const x of el.querySelectorAll<HTMLElement>('[data-tile]')) {
      set(x, 'data-lit', tiles.has(x.dataset.tile!));
      x.querySelector('.cn-mod-pic')?.setAttribute('aria-pressed', String(kept === x.dataset.tile));
    }
    for (const x of el.querySelectorAll<HTMLElement>('[data-chip]')) set(x, 'data-lit', !!lit && (x.dataset.chip === lit || (lit.includes('.') && on.has(x.dataset.chip!))));
    for (const x of el.querySelectorAll<HTMLElement>('[data-pin]')) set(x, 'data-dim', !!lit && !on.has(x.dataset.pin!));
    for (const x of el.querySelectorAll<HTMLElement>('[data-wire]')) set(x, 'data-dim', !!lit && !on.has(x.dataset.wire!));
  });
  return mine.length > 0 && <g>{netsOf(mine).map((net, i) => <Net key={net[0].cable.to} net={net} n={i} lit />)}</g>;
}
// What is kept lit, in words, and the way back to all.
function Kept({ names, picker }: { names: (what: string) => string; picker: Picker }) {
  const kept = useKept(picker);
  return (
    <>
      {kept && (
        <button className="cn-all" onClick={() => picker.act({ do: 'clear' })}>
          {BUTTONS.all}
        </button>
      )}
      <span className="sr-only" role="status">{kept ? showsSaid(names(kept)) : ''}</span>
    </>
  );
}

const Wires = memo(function Wires({ lines, w, h, box, picker }: { lines: Line[]; w: number; h: number; box: React.RefObject<HTMLDivElement | null>; picker: Picker }) {
  const nets = netsOf(lines);
  const point = (what: string) => ({ onPointerEnter: (e: React.PointerEvent) => e.pointerType === 'mouse' && picker.act({ do: 'over', what }), onPointerLeave: () => picker.act({ do: 'out' }), onClick: () => picker.act({ do: 'tap', what }) });
  return (
    <svg className="cn-wires" width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
      <g className="cn-under">
        {nets.map((net, i) => <Net key={net[0].cable.to} net={net} n={i} />)}
        {/* The dots where they join come over every wire, so that the gap of none cuts them. */}
        <g className="cn-wire" style={{ '--n': Math.min(8, lines.length) } as React.CSSProperties}>{nets.map(dotsOf)}</g>
      </g>
      <Lit lines={lines} box={box} picker={picker} />
      {/* To point at: each wire, and over those the part several of them share. */}
      {lines.map(({ cable, points }) => <path key={cable.key} className="cn-wire-hit" d={pathOf(points)} {...point(cable.from)} />)}
      {nets.filter((net) => net.length > 1).flatMap((net) => sharedOf(net.map((l) => l.points)).map(([a, b]) => <path key={`${net[0].cable.to} ${a.x} ${a.y} ${b.x} ${b.y}`} className="cn-wire-hit" d={pathOf([a, b])} {...point(net[0].cable.to)} />))}
      {lines.map(({ cable, resistors }) => resistors && (
        <g key={cable.key} className="cn-wire cn-resistors" data-wire={cable.from}>
          {resistors.stub && (
            <>
              <path className="cn-wire-edge" d={pathOf(resistors.stub)} />
              <path className="cn-wire-rim" d={pathOf(resistors.stub)} />
              <path className="cn-wire-line" d={pathOf(resistors.stub)} stroke={GROUND} />
              {resistors.stub.map((p, i) => <circle key={i} cx={p.x} cy={p.y} r={3.6} fill={i ? GROUND : cable.colour} />)}
            </>
          )}
          {resistors.symbols.map((r) => <Resistor key={r.ref} of={r} />)}
        </g>
      ))}
    </svg>
  );
});

function Picture({ of, item }: { of: Tile; item?: LibraryItem }) {
  const src = usePicture(of.picture);
  return src ? <img src={src} alt="" width={PICTURE.width} height={PICTURE.height} draggable={false} /> : !item && <PartIcon item={{ kind: of.picture ? 'battery' : 'supply' }} size={72} />;
}

const rounded = (_: string, x: unknown) => (typeof x === 'number' ? Math.round(x * 50) : x);

export const Bench = memo(function Bench({ bench, board, items, picker, questions, refused, onAnswer, onRemove, opened, onOpen, why, moves, onMove, children }: Props) {
  const outer = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  // How large it is drawn.
  const [fit, setFit] = useState(1);
  const fitted = useRef(1);
  const [asking, setAsking] = useState<string>();
  const boardBox = useRef<HTMLDivElement>(null);
  const [placed, setPlaced] = useState<Placed>();

  const chip = board?.chip;
  const face = useMemo(() => chip && faceOf(chip.package, chip.pins), [chip]);
  const picture = useAbove(board, face, placed?.board?.w);

  const spots = useMemo(() => new Map<string, PinSpot>(face && chip ? chip.pins.map((p) => [`U1.${p.name}`, face.at.get(p.number)!]) : []), [face, chip]);
  const was = useRef<Was>(new Map());
  const sides = useMemo(() => arrange(bench.tiles, bench.cables, spots, was.current), [bench, spots]);
  // Room for the lanes on each side: more where more wires go.
  const lanesFor = (side: 'left' | 'right'): number => {
    const own = new Set(sides[side].map((t) => t.ref));
    return new Set(bench.cables.filter((c) => own.has(c.refs[0])).map((c) => c.to)).size;
  };
  const padOf = (side: 'left' | 'right'): number => (sides[side].length ? 2 * EDGE + STEP * Math.min(8, Math.max(4, lanesFor(side) - 1)) : 34);

  // The wires with resistors, and the room those need between a tile and the lanes of the wires.
  const resisted = useMemo(() => bench.cables.flatMap((c) => (c.by ? [{ ...c, by: c.by, tile: c.refs[0] }] : [])), [bench.cables]);
  const roomFor = (side: Side) => resistorRoom(resisted.filter((r) => sides[side].some((t) => t.ref === r.tile)));

  // One module alone is no further off than its wires need, and the two of them are in the middle of the bench.
  const most = face && Math.round(Math.min(face.wide * 2 * PITCH, (HIGH * face.wide) / face.high));
  const beside = most && bench.tiles.length === 1 ? `minmax(0, ${most + padOf('left') + roomFor('left') + padOf('right') + roomFor('right')}px)` : 'minmax(0, 1fr)';

  const crowded = bench.tiles.length > FEW;
  const openAsk = questions.some((q) => q.ref === asking) ? asking : waitedFor(questions)[0]?.ref;

  // Where everything is, once it is laid out. How large it is drawn is set first, on the page itself: then it is laid
  // out once for that, and not once more after it.
  const measure = useCallback(() => {
    const el = box.current;
    const around = outer.current;
    if (!el || !around?.clientWidth) return;
    // All of it in the window as the page opens. A little more room is no reason to draw it again.
    const top = around.getBoundingClientRect().top + window.scrollY;
    const now = fitted.current;
    const best = Math.min(fitOf(el.offsetHeight, Math.max(LOW, window.innerHeight - top - UNDER)), around.clientWidth / WIDE);
    const size = best < now || best > now + 0.015 || best === 1 ? best : now;
    if (size !== now) {
      fitted.current = size;
      el.style.width = size < 1 ? `${100 / size}%` : '';
      el.style.transform = size < 1 ? `scale(${size})` : '';
      setFit(size);
    }
    // Everything is measured in its own pixels, however large it is drawn.
    const seen = el.getBoundingClientRect();
    const k = seen.width / el.offsetWidth || 1;
    const rectOf = (x: Element) => {
      const q = x.getBoundingClientRect();
      return { left: (q.left - seen.left) / k, right: (q.right - seen.left) / k, top: (q.top - seen.top) / k, width: q.width / k, height: q.height / k };
    };
    const b = boardBox.current ? rectOf(boardBox.current) : undefined;
    const ends: Placed['ends'] = {};
    for (const c of el.querySelectorAll<HTMLElement>('[data-chip]')) {
      const q = rectOf(c);
      const side = (c.closest('[data-side]') as HTMLElement).dataset.side as Side;
      ends[c.dataset.chip!] = { side, x: side === 'left' ? q.right : q.left, y: q.top + q.height / 2 };
    }
    const next: Placed = {
      w: el.clientWidth,
      h: el.clientHeight,
      ...(b ? { board: { x: b.left, y: b.top - Number(boardBox.current?.dataset.lift ?? 0), w: b.width, h: b.height } } : {}),
      ends,
      of: sides,
    };
    // A hundredth of a pixel is none.
    setPlaced((old) => (old && old.of === sides && JSON.stringify({ ...old, of: 0 }, rounded) === JSON.stringify({ ...next, of: 0 }, rounded) ? old : next));
  }, [sides]);
  useLayoutEffect(measure, [measure, questions, asking, crowded, openAsk, board, beside]);
  useEffect(() => {
    const watch = new ResizeObserver(measure);
    watch.observe(box.current!);
    watch.observe(outer.current!);
    window.addEventListener('resize', measure);
    for (const t of box.current!.querySelectorAll('[data-tile]')) watch.observe(t);
    void document.fonts?.ready.then(measure);
    return () => {
      watch.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [measure, bench.tiles]);

  // What was lit and is gone is let go.
  useEffect(() => picker.act({ do: 'only', there: (what) => bench.tiles.some((t) => t.ref === what) || bench.cables.some((c) => c.from === what || c.to === what) }), [bench, picker]);

  // The board moves a few pixels up or down from the middle, where a label is right at the height of its edge.
  const lift = useMemo(() => {
    if (!placed?.board) return 0;
    const { y, h } = placed.board;
    return liftOf(bench.cables.flatMap((c) => {
      const [from, row] = [placed.ends[c.from], spots.get(c.to)?.row];
      return from && row ? [{ side: from.side, y: from.y, row }] : [];
    }), { y0: y, y1: y + h });
  }, [bench, placed, spots]);
  const at = useMemo(() => placed?.board && { ...placed.board, y: placed.board.y + lift }, [placed, lift]);

  const pinAt = useMemo(() => {
    const out = new Map<string, PinEnd>();
    if (!at || !face || !chip) return out;
    const { x, y, w, h } = at;
    const pitch = w / (face.wide * 2);
    for (const p of chip.pins) {
      const spot = face.at.get(p.number)!;
      out.set(p.name, { pin: p.name, row: spot.row, x: x + w / 2 + spot.x * pitch, y: y + h / 2 + spot.y * pitch });
    }
    return out;
  }, [at, face, chip]);

  const drawn = useRef<Line[]>([]);
  const lines = useMemo((): Line[] => {
    if (!placed || !at) return (drawn.current = []);
    const strands = bench.cables.flatMap((c): (Strand & { cable: Cable })[] => {
      const from = placed.ends[c.from];
      const to = c.to.startsWith('U1.') ? pinAt.get(c.to.slice(3)) : placed.ends[c.to];
      return from && to ? [{ key: c.key, from, to, cable: c }] : [];
    });
    // What has just come is not laid out yet: those that were there stay until it is, a moment later.
    if (placed.of !== sides || strands.length < bench.cables.length) return drawn.current;
    if (!strands.length) return (drawn.current = []);
    const ends = Object.values(placed.ends);
    const [lefts, rights] = [ends.filter((e) => e.side === 'left').map((e) => e.x), ends.filter((e) => e.side === 'right').map((e) => e.x)];
    const room: Room = {
      board: { x0: at.x, y0: at.y, x1: at.x + at.w, y1: at.y + at.h },
      left: [lefts.length ? Math.max(...lefts) + roomFor('left') : 0, at.x],
      right: [at.x + at.w, rights.length ? Math.min(...rights) - roomFor('right') : placed.w],
      above: [Math.max(0, at.y - 84), at.y],
      below: [at.y + at.h, Math.min(placed.h, at.y + at.h + 84)],
    };
    const paths = loom(strands, room);
    const chips = bench.tiles.flatMap((t) => t.chips.flatMap((c) => (placed.ends[c.key] ? [{ tile: t.ref, at: placed.ends[c.key], ground: c.colour === GROUND }] : [])));
    const resistors = resistorsOn(resisted.flatMap((r) => (placed.ends[r.from] ? [{ ...r, from: placed.ends[r.from] }] : [])), chips);
    const joins = new Map([...new Set(strands.map((s) => s.cable.to))].map((to) => [to, joinsOf(strands.filter((s) => s.cable.to === to).map((s) => paths.get(s.key)!))]));
    return (drawn.current = strands.map((s) => ({ cable: s.cable, points: paths.get(s.key)!, joins: joins.get(s.cable.to)!, resistors: resistors.get(s.key) })));
  }, [bench, resisted, sides, placed, at, pinAt]);

  // The names at the pins that have a wire, or that a wire can go to.
  const marks = useMemo(() => {
    if (!chip || !at) return [];
    const used = new Map<string, Cable[]>();
    for (const c of bench.cables) if (c.to.startsWith('U1.')) used.set(c.to.slice(3), [...(used.get(c.to.slice(3)) ?? []), c]);
    const pitch = at.w / (face!.wide * 2);
    const tags = tagsOf([...used.keys()].map((name) => printed(chip, name)), pitch, chip.package.type === 'UNO');
    return [...used].flatMap(([name, cables]) => {
      const pin = pinAt.get(name);
      if (!pin) return [];
      const text = printed(chip, name);
      const tag = tags.get(text)!;
      // Over the name that is printed there, which starts clear of the pin.
      return [{ name, cables, at: pin, text, tag, far: tag.upright ? 0.62 * pitch + tag.long / 2 : Math.max(0.84 * pitch, 6 + tag.high / 2) }];
    });
  }, [bench, pinAt, chip, face, at]);

  const free = moves?.pins.filter((p) => p.name !== moves.now) ?? [];
  const openCable = opened && bench.cables.find((c) => c.from === opened.key);
  const openPin = openCable?.to.startsWith('U1.') ? pinAt.get(openCable.to.slice(3)) : undefined;

  // What is said of a pin takes the focus, as it is after the pins in the page.
  const pop = useRef<HTMLDivElement>(null);
  const popped = opened?.from === 'bench' ? opened.key : undefined;
  useEffect(() => {
    if (popped) pop.current?.focus({ preventScroll: true });
  }, [popped]);

  // "HC-SR04 Trig" of "U2.Trig".
  const saidOf = (key: string): string => {
    const tile = bench.tiles.find((t) => t.ref === key.slice(0, key.indexOf('.')));
    return `${tile?.name} ${tile?.chips.find((c) => c.key === key)?.label ?? ''}`.trim();
  };
  // Also of a module as a whole, of a place on it and of a pin of the board.
  const nameOf = (what: string): string => (what.startsWith('U1.') && chip ? printed(chip, what.slice(3)) : (bench.tiles.find((t) => t.ref === what)?.name ?? saidOf(what.replace('>', '.'))));
  const over = (what: string, back?: string) => ({ onPointerEnter: (e: React.PointerEvent) => e.pointerType === 'mouse' && picker.act({ do: 'over', what }), onPointerLeave: () => picker.act({ do: 'out', back }) });
  // A tap on a module, a label or a wire keeps it lit, and one on nothing lets all be seen again.
  const tap = (e: React.MouseEvent) => {
    const at = e.target as Element;
    if (at.closest('.cn-ask, .cn-ask-short, .cn-off, .cn-mark, .cn-free, .cn-pop, .cn-wire-hit, .cn-empty, .cn-all')) return;
    const what = at.closest<HTMLElement>('[data-chip]')?.dataset.chip ?? at.closest<HTMLElement>('[data-tile]')?.dataset.tile;
    onOpen();
    picker.act(what ? { do: 'tap', what } : { do: 'clear' });
  };
  const chipOf = (c: Chip, place = false) => (
    <span key={c.key} className="cn-chip" data-chip={c.key} data-place={place || undefined} {...over(c.key, c.key.replace(/[.>].*/, ''))} style={{ '--wire': c.colour } as React.CSSProperties}>
      <span>{c.label}</span>
    </span>
  );
  const tileOf = (t: Laid, side: 'left' | 'right') => {
    const item = t.part ? items.get(t.part) : undefined;
    const ask = questions.find((q) => q.ref === t.ref);
    return (
      <div
        key={t.ref}
        className="cn-mod"
        data-tile={t.ref}
        data-side={side}
        data-pull={t.pull}
        data-split={resisted.some((r) => r.tile === t.ref && r.split) || undefined}
        data-asks={ask ? '' : undefined}
        data-out={(board && t.part && !ask && !t.chips.length && refused.has(t.ref)) || undefined}
        role="group"
        aria-label={t.name}
        {...over(t.ref)}
      >
        <div className="cn-mod-body">
          <button className="cn-mod-pic" aria-pressed={false} aria-label={`Show the wires of ${t.name}`}>
            <Picture of={t} item={item} />
            <span className="cn-mod-name">{t.name}</span>
          </button>
          {t.chips.length + t.places.length > 0 && (
            <div className="cn-chips">
              {t.chips.map((c) => chipOf(c))}
              {t.places.map((c) => chipOf(c, true))}
            </div>
          )}
        </div>
        {ask &&
          (crowded && t.ref !== openAsk ? (
            <ShortAsk ask={ask} onOpen={() => setAsking(t.ref)} />
          ) : (
            <TileAsk
              ask={ask}
              onAnswer={(a) => {
                setAsking(undefined);
                onAnswer(t.ref, a);
              }}
            />
          ))}
        {t.part && (
          <button className="cn-off" aria-label={`Remove ${t.name}`} title="Remove" onClick={() => onRemove(t.ref)}>
            <Cross />
          </button>
        )}
      </div>
    );
  };

  return (
    <div className="cn-fit" ref={outer} data-small={fit < 1 || undefined} style={fit < 1 && placed ? { height: Math.ceil(placed.h * fit) } : undefined}>
    <div className="cn-bench" ref={box} onClick={tap} style={{ '--cols': `${sides.left.length ? '196px' : '0px'} ${beside} ${sides.right.length ? '196px' : '0px'}`, ...(fit < 1 ? { width: `${100 / fit}%`, transform: `scale(${fit})` } : {}) } as React.CSSProperties}>
      <div className="cn-side">{sides.left.map((t) => tileOf(t, 'left'))}</div>
      <div className="cn-middle" style={{ '--left': `${padOf('left') + roomFor('left')}px`, '--right': `${padOf('right') + roomFor('right')}px` } as React.CSSProperties}>
        {board && face && chip ? (
          <div className="cn-board" ref={boardBox} data-lift={lift || undefined} role="img" aria-label={board.name} style={{ ...(lift ? { transform: `translateY(${lift}px)` } : {}), aspectRatio: `${face.wide} / ${face.high}`, maxWidth: `${most}px` }}>
            <svg className="cn-board-plain" viewBox={`${-face.wide} ${-face.high} ${face.wide * 2} ${face.high * 2}`} aria-hidden="true" data-gone={picture ? '' : undefined}>
              <rect x={-face.wide + 1} y={-face.high + 0.3} width={face.wide * 2 - 2} height={face.high * 2 - 0.6} rx={0.6} />
              {[...face.at].map(([n, p]) => (
                <circle key={n} cx={p.x} cy={p.y} r={0.3} />
              ))}
            </svg>
            {picture && <img src={picture} alt="" draggable={false} />}
          </div>
        ) : (
          children
        )}
        {board && children}
      </div>
      <div className="cn-side">{sides.right.map((t) => tileOf(t, 'right'))}</div>
      {placed && <Wires lines={lines} w={placed.w} h={placed.h} box={box} picker={picker} />}
      {placed?.board && (
        <div className="cn-marks">
          {free.map((p) => {
            const at = pinAt.get(p.name);
            return at && <button key={`free ${p.name}`} className="cn-free" style={{ left: at.x, top: at.y }} aria-label={`Move to ${p.at}`} title={p.at} onClick={() => onMove(p.name)} />;
          })}
          {marks.map(({ name, cables, at, text, tag, far }) => {
            const mine = cables.length === 1 ? cables[0] : undefined;
            return (
              <button
                key={name}
                className="cn-mark mono"
                data-pin={`U1.${name}`}
                data-upright={tag.upright || undefined}
                style={{ left: at.x, top: at.y + (at.row === 'top' ? 1 : -1) * far, width: tag.long, height: tag.high, lineHeight: `${tag.high}px`, fontSize: tag.size }}
                {...over(`U1.${name}`)}
                aria-label={`Pin ${text}, to ${cables.map((c) => saidOf(c.from)).join(', ')}`}
                aria-expanded={mine && opened?.from === 'bench' && opened.key === mine.from}
                onClick={() => {
                  // One that several share: each has a row in the table.
                  const c = mine ?? cables.find((x) => isLit(x, picker.get().kept)) ?? cables[0];
                  onOpen(opened?.from === 'bench' && opened.key === c.from ? undefined : { key: c.from, from: 'bench' });
                }}
              >
                {text}
              </button>
            );
          })}
        </div>
      )}
      {opened?.from === 'bench' && openCable && openPin && placed?.board && (
        <div className="cn-pop" ref={pop} tabIndex={-1} role="dialog" aria-label={saidOf(opened.key)} style={{ left: at!.x + at!.w / 2, top: at!.y + at!.h / 2, scale: 1 / fit }}>
          <div className="cn-pop-head">
            <i data-low={openCable.low} style={{ backgroundColor: openCable.colour }} />
            <strong>{saidOf(opened.key)}</strong>
            <button className="cn-off" aria-label="Close" onClick={() => onOpen()}>
              <Cross />
            </button>
          </div>
          <PinMenu why={why(opened.key)} moves={moves} onMove={onMove} />
        </div>
      )}
    </div>
      <Kept names={nameOf} picker={picker} />
    </div>
  );
});
