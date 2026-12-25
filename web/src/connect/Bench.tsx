// The picture: the board in the middle, the modules around it, and a wire from each label of a module to the
// pin it goes to. The parts are still pictures and the wires are lines over them. On a phone the board is on
// top, and the modules are in a row under it to swipe through.

import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { CatalogEntry } from '../../../core/src/catalog.ts';
import type { ConnectAnswer, ConnectQuestion } from '../../../core/src/connect.ts';
import { isBoard } from '../../../core/src/packages.ts';
import { markOf } from '../../../core/src/beside.ts';
import type { LibraryItem } from '../parts/library.ts';
import { PICTURE } from '../parts/pictures.ts';
import { resistorBands } from '../../../core/src/bands.ts';
import { parseValue } from '../../../core/src/values.ts';
import { PartIcon } from '../build/PartIcon.tsx';
import { useAbove } from './above.ts';
import { arrange, arrangeRow } from './arrange.ts';
import type { InRow, Laid, PinSpot, PrintedPin, Was } from './arrange.ts';
import { GROUND } from './bench.ts';
import type { BenchOf, Cable, Chip, Tile } from './bench.ts';
import { faceOf } from './face.ts';
import { EDGE, joinsOf, loom, pathOf, resistorRoom, resistorsOn, sharedOf, STEP, SYMBOL, tagsOf } from './loom.ts';
import type { ChipEnd, PinEnd, ResistorOn, Room, Side, Strand } from './loom.ts';
import { PinMenu } from './PinMenu.tsx';
import { TileAsk } from './TileAsk.tsx';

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
  pictures: Map<string, string>;
  items: Map<string, LibraryItem>;
  // The pins of each module in the order they are printed, by its ref.
  printed: ReadonlyMap<string, readonly PrintedPin[]>;
  questions: ConnectQuestion[];
  onAnswer: (ref: string, a: ConnectAnswer) => void;
  onRemove: (ref: string) => void;
  opened?: Opened;
  onOpen: (o?: Opened) => void;
  why: (key: string) => string[];
  moves?: Moves;
  onMove: (pin: string) => void;
  // The one that was added last, brought into view on a phone.
  newest?: string;
  // A tile that is pointed at from outside, or one of its labels: "U2.Trig".
  lit?: string;
  children?: ReactNode;
}

// Narrower than this there is no room for modules beside the board.
const WIDE = 860;
// The most a hole pitch of the board is on the bench, and the most the board is high there.
const PITCH = 19;
const HIGH = 345;
const still = (): boolean => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const printed = (e: CatalogEntry, name: string): string => {
  const pin = e.pins.find((p) => p.name === name)!;
  return isBoard(e.package.type) ? markOf(e.package.type, pin) : name.replace(/^GND\d$/, 'GND');
};

interface Placed {
  w: number;
  h: number;
  board?: { x: number; y: number; w: number; h: number };
  ends: Record<string, ChipEnd>;
  row?: { x0: number; x1: number };
  middle?: string;
}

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

export function Bench({ bench, board, pictures, items, printed: inPrint, questions, onAnswer, onRemove, opened, onOpen, why, moves, onMove, newest, lit, children }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const boardBox = useRef<HTMLDivElement>(null);
  const row = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState(() => typeof window === 'undefined' || window.innerWidth > 1230);
  const [placed, setPlaced] = useState<Placed>();
  // What is pointed at, and what was tapped: a tile, one of its labels, or what several wires go to ("U1.GND").
  const [over, setOver] = useState<string>();
  const [tapped, setTapped] = useState<string>();

  const chip = board?.chip;
  const face = useMemo(() => chip && faceOf(chip.package, chip.pins), [chip]);
  const picture = useAbove(board, face, placed?.board?.w);

  const spots = useMemo(() => new Map<string, PinSpot>(face && chip ? chip.pins.map((p) => [`U1.${p.name}`, face.at.get(p.number)!]) : []), [face, chip]);
  const was = useRef<Was>(new Map());
  const sides = useMemo(() => arrange(bench.tiles, bench.cables, spots, was.current), [bench, spots]);
  const inRow = useMemo(() => arrangeRow(bench.tiles, bench.cables, spots, inPrint), [bench, spots, inPrint]);
  // Room for the lanes on each side: more where more wires go.
  const lanesFor = (side: 'left' | 'right'): number => {
    const own = new Set(sides[side].map((t) => t.ref));
    return new Set(bench.cables.filter((c) => own.has(c.refs[0])).map((c) => c.to)).size;
  };
  const padOf = (side: 'left' | 'right'): number => (sides[side].length ? 2 * EDGE + STEP * Math.min(8, Math.max(4, lanesFor(side) - 1)) : 34);

  // The wires with resistors, and the room those need between a tile and the lanes of the wires.
  const resisted = useMemo(() => bench.cables.flatMap((c) => (c.by ? [{ ...c, by: c.by, tile: c.refs[0] }] : [])), [bench.cables]);
  const roomFor = (side: Side) => resistorRoom(resisted.filter((r) => side === 'row' || sides[side].some((t) => t.ref === r.tile)));

  // Where everything is, once it is laid out.
  const measure = useCallback(() => {
    const el = box.current;
    if (!el || !el.clientWidth) return;
    const isWide = el.clientWidth >= WIDE;
    setWide(isWide);
    const at = el.getBoundingClientRect();
    const b = boardBox.current?.getBoundingClientRect();
    const r = isWide ? undefined : row.current?.getBoundingClientRect();
    const ends: Placed['ends'] = {};
    let middle: string | undefined;
    let least = Infinity;
    for (const c of el.querySelectorAll<HTMLElement>('[data-chip]')) {
      const q = c.getBoundingClientRect();
      const side = (c.closest('[data-side]') as HTMLElement).dataset.side as Side;
      ends[c.dataset.chip!] = side === 'row' ? { side, x: q.left + q.width / 2 - at.left, y: q.top - at.top } : { side, x: (side === 'left' ? q.right : q.left) - at.left, y: q.top + q.height / 2 - at.top };
    }
    if (r && row.current!.scrollWidth > row.current!.clientWidth + 8) {
      for (const t of row.current!.querySelectorAll<HTMLElement>('[data-tile]')) {
        const q = t.getBoundingClientRect();
        // At either end of the row the first or the last is the one looked at.
        const share = row.current!.scrollLeft / (row.current!.scrollWidth - row.current!.clientWidth);
        const off = Math.abs(q.left + q.width / 2 - (r.left + r.width * (0.2 + 0.6 * share)));
        if (off < least) [least, middle] = [off, t.dataset.tile];
      }
    }
    const next: Placed = {
      w: el.clientWidth,
      h: el.clientHeight,
      ...(b ? { board: { x: b.left - at.left, y: b.top - at.top, w: b.width, h: b.height } } : {}),
      ends,
      ...(r ? { row: { x0: r.left - at.left, x1: r.right - at.left } } : {}),
      middle,
    };
    setPlaced((old) => (JSON.stringify(old) === JSON.stringify(next) ? old : next));
  }, []);
  useLayoutEffect(measure);
  useEffect(() => {
    const watch = new ResizeObserver(measure);
    watch.observe(box.current!);
    for (const t of box.current!.querySelectorAll('[data-tile]')) watch.observe(t);
    void document.fonts?.ready.then(measure);
    return () => watch.disconnect();
  }, [measure, bench.tiles, wide]);
  const waiting = useRef(0);
  const scrolled = () => {
    if (waiting.current) return;
    waiting.current = requestAnimationFrame(() => {
      waiting.current = 0;
      measure();
    });
  };
  useEffect(() => () => cancelAnimationFrame(waiting.current), []);

  // On a phone the newest module comes into the row's view.
  useEffect(() => {
    if (!newest) return;
    setTapped(undefined);
    const [strip, t] = [row.current, row.current?.querySelector<HTMLElement>(`[data-tile="${newest}"]`)];
    if (strip && t) strip.scrollTo({ left: t.offsetLeft - (strip.clientWidth - t.offsetWidth) / 2, behavior: still() ? 'auto' : 'smooth' });
  }, [newest]);
  useEffect(() => {
    const there = (what: string) => bench.tiles.some((t) => t.ref === what) || bench.cables.some((c) => c.from === what || c.to === what);
    if (tapped && !there(tapped)) setTapped(undefined);
    if (over && !there(over)) setOver(undefined);
  }, [bench, tapped, over]);

  const pinAt = useMemo(() => {
    const out = new Map<string, PinEnd>();
    if (!placed?.board || !face || !chip) return out;
    const { x, y, w, h } = placed.board;
    const pitch = w / (face.wide * 2);
    for (const p of chip.pins) {
      const at = face.at.get(p.number)!;
      out.set(p.name, { pin: p.name, row: at.row, x: x + w / 2 + at.x * pitch, y: y + h / 2 + at.y * pitch });
    }
    return out;
  }, [placed?.board, face, chip]);

  // On a phone that shows some of its modules, only the wires of the one in the middle: the others go to what is out
  // of sight.
  const only = placed?.middle && (bench.tiles.find((t) => t.ref === tapped?.replace(/[.>].*/, ''))?.ref ?? placed.middle);
  const drawnOnes = useMemo(() => (only ? bench.cables.filter((c) => c.refs.includes(only)) : bench.cables), [bench, only]);

  const lines = useMemo(() => {
    if (!placed) return [];
    const strands = drawnOnes.flatMap((c): (Strand & { cable: Cable })[] => {
      const from = placed.ends[c.from];
      const to = c.to.startsWith('U1.') ? pinAt.get(c.to.slice(3)) : placed.ends[c.to];
      return from && to ? [{ key: c.key, from, to, cable: c }] : [];
    });
    const b = placed.board;
    if (!strands.length || !b) return [];
    const ends = Object.values(placed.ends);
    const [lefts, rights] = [ends.filter((e) => e.side === 'left').map((e) => e.x), ends.filter((e) => e.side === 'right').map((e) => e.x)];
    const under = placed.row ? Math.min(...ends.map((e) => e.y)) - 6 - roomFor('row') : placed.h;
    const room: Room = {
      board: { x0: b.x, y0: b.y, x1: b.x + b.w, y1: b.y + b.h },
      left: [lefts.length ? Math.max(...lefts) + roomFor('left') : 0, b.x],
      right: [b.x + b.w, rights.length ? Math.min(...rights) - roomFor('right') : placed.w],
      above: [placed.row ? 0 : Math.max(0, b.y - 84), b.y],
      below: [b.y + b.h, Math.min(under, b.y + b.h + 84)],
    };
    const paths = loom(strands, room);
    const chips = bench.tiles.flatMap((t) => t.chips.flatMap((c) => (placed.ends[c.key] ? [{ tile: t.ref, at: placed.ends[c.key], ground: c.colour === GROUND }] : [])));
    const resistors = resistorsOn(resisted.flatMap((r) => (placed.ends[r.from] ? [{ ...r, from: placed.ends[r.from] }] : [])), chips);
    const joins = new Map([...new Set(strands.map((s) => s.cable.to))].map((to) => [to, joinsOf(strands.filter((s) => s.cable.to === to).map((s) => paths.get(s.key)!))]));
    return strands.map((s) => ({ cable: s.cable, points: paths.get(s.key)!, joins: joins.get(s.cable.to)!, resistors: resistors.get(s.key) }));
  }, [bench, drawnOnes, resisted, sides, placed, pinAt]);

  // What is lit: the wire that is looked at, all that go to one pin, or the wires of one module. With none, all are.
  const focus = over ?? lit ?? opened?.key ?? tapped ?? placed?.middle;
  const isLit = (c: Cable) => !focus || c.refs.includes(focus) || c.from === focus || c.to === focus;
  const isTileLit = (t: Tile) => !!focus && (focus === t.ref || (focus.includes('.') && bench.cables.some((c) => isLit(c) && c.refs[0] === t.ref)));
  // `back`: what it is on, which is pointed at again after it.
  const point = (what: string, back?: string) => ({ onPointerEnter: (e: React.PointerEvent) => e.pointerType === 'mouse' && setOver(what), onPointerLeave: () => setOver((now) => now && back) });
  const tap = (what: string) => setTapped(tapped === what ? undefined : what);
  // All that go to one place are drawn as one: first the gap round them, then the wires, black last. The dots where they
  // join come over every wire, so that the gap of none cuts them. Those that are lit are drawn once more over the rest, which stay where they are.
  const netsOf = (some: typeof lines) => [...new Set(some.map((l) => l.cable.to))].map((to) => some.filter((l) => l.cable.to === to).sort((a, b) => Number(a.cable.colour === GROUND) - Number(b.cable.colour === GROUND)));
  const dotsOf = (net: typeof lines) => {
    const { cable, joins } = net.at(-1)!;
    return joins.map((p) => net.some((l) => l.points.some((q) => q.x === p.x && q.y === p.y)) && <circle key={`${cable.to} ${p.x} ${p.y}`} cx={p.x} cy={p.y} r={3.6} fill={cable.colour} />);
  };
  const netOf = (net: typeof lines, i: number, over: boolean) => {
    const { cable, joins } = net.at(-1)!;
    const paths = net.map((l) => ({ ...l.cable, d: pathOf(l.points, joins), end: l.points.at(-1)! }));
    return (
      <g key={cable.to} className={over ? 'cn-wire cn-wire-lit' : 'cn-wire'} data-dim={(!over && !!focus) || undefined} style={{ '--n': Math.min(i, 8) } as React.CSSProperties}>
        {paths.map((p) => <path key={`${p.key} edge`} className="cn-wire-edge" d={p.d} pathLength={1} />)}
        {paths.map((p) => (
          <Fragment key={p.key}>
            {p.colour === GROUND && <path className="cn-wire-rim" d={p.d} pathLength={1} />}
            <path className="cn-wire-line" d={p.d} pathLength={1} stroke={p.colour} />
            {p.low && <path className="cn-wire-low" d={p.d} />}
          </Fragment>
        ))}
        {over && dotsOf(net)}
        <circle cx={paths[0].end.x} cy={paths[0].end.y} r={4.2} fill={cable.colour} />
      </g>
    );
  };

  // The names at the pins that have a wire, or that a wire can go to.
  const marks = useMemo(() => {
    if (!chip || !placed?.board) return [];
    const used = new Map<string, Cable[]>();
    for (const c of drawnOnes) if (c.to.startsWith('U1.')) used.set(c.to.slice(3), [...(used.get(c.to.slice(3)) ?? []), c]);
    const pitch = placed.board.w / (face!.wide * 2);
    const tags = tagsOf([...used.keys()].map((name) => printed(chip, name)), pitch, chip.package.type === 'UNO');
    return [...used].flatMap(([name, cables]) => {
      const at = pinAt.get(name);
      if (!at) return [];
      const text = printed(chip, name);
      const tag = tags.get(text)!;
      // Over the name that is printed there, which starts clear of the pin.
      return [{ name, cables, at, text, tag, far: tag.upright ? 0.62 * pitch + tag.long / 2 : Math.max(0.84 * pitch, 6 + tag.high / 2) }];
    });
  }, [drawnOnes, pinAt, chip, face, placed?.board]);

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
  const chipOf = (c: Chip, place = false) => (
    <span key={c.key} className="cn-chip" data-chip={c.key} data-place={place || undefined} data-lit={(focus && (focus === c.key || bench.cables.some((x) => isLit(x) && focus.includes('.') && (x.from === c.key || x.to === c.key)))) || undefined} {...point(c.key, c.key.replace(/[.>].*/, ''))} onClick={() => tap(c.key)} style={{ '--wire': c.colour } as React.CSSProperties}>
      <span>{c.label}</span>
    </span>
  );
  const tileOf = (t: Tile & Partial<Laid & InRow>, side: Side) => {
    const item = t.part ? items.get(t.part) : undefined;
    const ask = questions.find((q) => q.ref === t.ref);
    const src = t.picture && pictures.get(t.picture);
    return (
      <div
        key={t.ref}
        className="cn-mod"
        data-tile={t.ref}
        data-side={side}
        data-pull={t.pull}
        data-lit={isTileLit(t) || undefined}
        data-split={resisted.some((r) => r.tile === t.ref && r.split) || undefined}
        data-asks={ask ? '' : undefined}
        data-out={(board && t.part && !ask && !t.chips.length) || undefined}
        role="group"
        aria-label={t.name}
        {...point(t.ref)}
      >
        <div className="cn-mod-body">
          <button className="cn-mod-pic" aria-pressed={tapped === t.ref} aria-label={`Show the wires of ${t.name}`} onClick={() => tap(t.ref)}>
            {src ? <img src={src} alt="" width={PICTURE.width} height={PICTURE.height} draggable={false} /> : !item && <PartIcon item={{ kind: t.picture ? 'battery' : 'supply' }} size={72} />}
            <span className="cn-mod-name">{t.name}</span>
          </button>
          {t.chips.length + t.places.length > 0 && (
            <div className="cn-chips">
              {(t.row ?? t.chips).map((c) => chipOf(c, 'place' in c))}
              {!t.row && t.places.map((c) => chipOf(c, true))}
            </div>
          )}
        </div>
        {ask && <TileAsk ask={ask} onAnswer={(a) => onAnswer(t.ref, a)} />}
        {t.part && (
          <button className="cn-off" aria-label={`Remove ${t.name}`} title="Remove" onClick={() => onRemove(t.ref)}>
            <Cross />
          </button>
        )}
      </div>
    );
  };

  return (
    <div className="cn-bench" ref={box} data-wide={wide || undefined} data-focus={focus ? '' : undefined} style={wide ? ({ '--cols': `${sides.left.length ? '196px' : '0px'} minmax(0, 1fr) ${sides.right.length ? '196px' : '0px'}` } as React.CSSProperties) : undefined}>
      {wide && <div className="cn-side">{sides.left.map((t) => tileOf(t, 'left'))}</div>}
      <div className="cn-middle" style={{ '--left': `${wide ? padOf('left') + roomFor('left') : 0}px`, '--right': `${wide ? padOf('right') + roomFor('right') : 0}px`, '--under': `${wide ? 0 : roomFor('row')}px` } as React.CSSProperties}>
        {board && face && chip ? (
          <div className="cn-board" ref={boardBox} role="img" aria-label={board.name} style={{ aspectRatio: `${face.wide} / ${face.high}`, maxWidth: `${Math.round(Math.min(face.wide * 2 * (wide ? PITCH : 17), (HIGH * face.wide) / face.high))}px` }}>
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
      {wide && <div className="cn-side">{sides.right.map((t) => tileOf(t, 'right'))}</div>}
      {!wide && bench.tiles.length > 0 && (
        <div className="cn-row" ref={row} onScroll={scrolled}>
          {inRow.map((t) => tileOf(t, 'row'))}
        </div>
      )}
      {placed && lines.length > 0 && (
        <svg className="cn-wires" width={placed.w} height={placed.h} viewBox={`0 0 ${placed.w} ${placed.h}`} aria-hidden="true">
          {netsOf(lines).map((net, i) => netOf(net, i, false))}
          <g className="cn-wire" data-dim={!!focus || undefined} style={{ '--n': Math.min(8, lines.length) } as React.CSSProperties}>{netsOf(lines).map(dotsOf)}</g>
          {focus && <g>{netsOf(lines.filter((l) => isLit(l.cable))).map((net, i) => netOf(net, i, true))}</g>}
          {/* To point at: each wire, and over those the part several of them share. */}
          {lines.map(({ cable, points }) => <path key={cable.key} className="cn-wire-hit" d={pathOf(points)} {...point(cable.from)} onClick={() => tap(cable.from)} />)}
          {[...new Set(lines.map((l) => l.cable.to))].flatMap((to) => {
            const all = lines.filter((l) => l.cable.to === to);
            const shared = all.length > 1 ? sharedOf(all.map((l) => l.points)) : [];
            return shared.map(([a, b]) => <path key={`${to} ${a.x} ${a.y} ${b.x} ${b.y}`} className="cn-wire-hit" d={pathOf([a, b])} {...point(to)} onClick={() => tap(to)} />);
          })}
          {lines.map(({ cable, resistors }) => resistors && (
            <g key={cable.key} className="cn-wire cn-resistors" data-dim={!isLit(cable) || undefined}>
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
      )}
      {placed?.board && (
        <div className="cn-marks">
          {free.map((p) => {
            const at = pinAt.get(p.name);
            return at && <button key={`free ${p.name}`} className="cn-free" style={{ left: at.x, top: at.y }} aria-label={`Move to ${p.at}`} title={p.at} onClick={() => onMove(p.name)} />;
          })}
          {marks.map(({ name, cables, at, text, tag, far }) => {
            const mine = cables.length === 1 ? cables[0] : undefined;
            const dim = focus && !cables.some(isLit);
            return (
              <button
                key={name}
                className="cn-mark mono"
                data-dim={dim || undefined}
                data-upright={tag.upright || undefined}
                style={{ left: at.x, top: at.y + (at.row === 'top' ? 1 : -1) * far, width: tag.long, height: tag.high, lineHeight: `${tag.high}px`, fontSize: tag.size }}
                {...point(`U1.${name}`)}
                aria-label={`Pin ${text}, to ${cables.map((c) => saidOf(c.from)).join(', ')}`}
                aria-expanded={mine && opened?.from === 'bench' && opened.key === mine.from}
                onClick={() => {
                  // One that several share: each has a row in the table.
                  const c = mine ?? cables.find(isLit) ?? cables[0];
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
        <div className="cn-pop" ref={pop} tabIndex={-1} role="dialog" aria-label={saidOf(opened.key)} style={{ left: placed.board.x + placed.board.w / 2, top: placed.board.y + placed.board.h / 2 }}>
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
  );
}
