// The board over the list of modules, where there is no room for them beside it: its whole width, with the pins of the
// module that is read, or was tapped, marked in the colours of their wires and named. No wires: the list says those.

import { memo, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CatalogEntry } from '../../../core/src/catalog.ts';
import type { LibraryItem } from '../parts/library.ts';
import { useAbove } from './above.ts';
import { GROUND } from './bench.ts';
import type { BenchOf } from './bench.ts';
import { faceOf } from './face.ts';
import { isLit, tileIn, useLit } from './pick.ts';
import type { Picker } from './pick.ts';
import { spread } from './strip.ts';
import { goesToSaid } from './texts.ts';

// The room for the names at each edge, and how high a name is.
const FLAGS = 34;
const FLAG = 24;
const wideOf = (text: string): number => Math.max(26, text.length * 8.6 + 14);

export const BoardStrip = memo(function BoardStrip({ bench, board, printed, picker }: { bench: BenchOf; board: LibraryItem; printed: (e: CatalogEntry, pin: string) => string; picker: Picker }) {
  const box = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState<{ wide: number; high: number }>();
  useLayoutEffect(() => {
    const look = () => box.current && setRoom((was) => {
      // The height of the window goes by its width alone: a phone's address bar comes and goes.
      const now = { wide: box.current!.clientWidth, high: was?.wide === box.current!.clientWidth ? was.high : window.innerHeight };
      return was?.wide === now.wide ? was : now;
    });
    look();
    const watch = new ResizeObserver(look);
    watch.observe(box.current!);
    return () => watch.disconnect();
  }, []);
  const chip = board.chip!;
  const face = useMemo(() => faceOf(chip.package, chip.pins), [chip]);
  // As wide as the page, unless that would leave no room for the list under it.
  const most = room && Math.min(room.wide, 560, Math.max(190, room.high * 0.3) * (face.wide / face.high));
  const w = Math.round(most ?? 0);
  const h = Math.round((w * face.high) / face.wide);
  const picture = useAbove(board, face, w || undefined);
  const lit = useLit(picker);
  const pins = useMemo(() => {
    const pitch = w / (face.wide * 2);
    return new Map<string, { x: number; y: number; row: 'top' | 'bottom'; text: string }>(chip.pins.map((p) => {
      const at = face.at.get(p.number)!;
      return [`U1.${p.name}`, { x: w / 2 + at.x * pitch, y: h / 2 + at.y * pitch, row: at.row, text: printed(chip, p.name) }] as const;
    }));
  }, [chip, face, w, h, printed]);
  const used = useMemo(() => new Map(bench.cables.flatMap((c) => (pins.has(c.to) ? [[c.to, c] as const] : []))), [bench, pins]);
  const mine = lit ? [...new Map(bench.cables.filter((c) => isLit(c, lit) && c.refs[0] === (tileIn(lit) ?? c.refs[0]) && pins.has(c.to)).map((c) => [c.to, c])).values()] : [];
  const flags = (['top', 'bottom'] as const).flatMap((row) => {
    const here = mine.filter((c) => pins.get(c.to)!.row === row);
    const side = room ? (room.wide - w) / 2 : 0;
    const at = spread(here.map((c) => ({ x: side + pins.get(c.to)!.x, wide: wideOf(pins.get(c.to)!.text) })), room?.wide ?? 0);
    return here.map((c, i) => ({ c, row, x: at[i] - side, pin: pins.get(c.to)! }));
  });
  const tile = bench.tiles.find((t) => t.ref === tileIn(lit));
  const elsewhere = tile && !mine.length ? bench.cables.find((c) => c.refs[0] === tile.ref) : undefined;
  const host = elsewhere && bench.tiles.find((t) => t.ref === tileIn(elsewhere.to));
  return (
    <div className="cn-strip" onClick={() => picker.act({ do: 'clear' })}>
      <div className="cn-strip-in" ref={box}>
        <div className="cn-strip-board" role="img" aria-label={board.name} style={{ width: w, height: h, margin: `${FLAGS}px auto` }}>
          {picture ? (
            <img src={picture} alt="" draggable={false} />
          ) : (
            <svg className="cn-board-plain" viewBox={`${-face.wide} ${-face.high} ${face.wide * 2} ${face.high * 2}`} aria-hidden="true">
              <rect x={-face.wide + 1} y={-face.high + 0.3} width={face.wide * 2 - 2} height={face.high * 2 - 0.6} rx={0.6} />
              {[...face.at].map(([n, p]) => <circle key={n} cx={p.x} cy={p.y} r={0.3} />)}
            </svg>
          )}
          <svg className="cn-strip-pins" width={w} height={h} aria-hidden="true">
            {[...used].map(([to, c]) => <circle key={to} cx={pins.get(to)!.x} cy={pins.get(to)!.y} r={4.6} fill={c.colour} data-dim={(lit && !mine.some((m) => m.to === to)) || undefined} />)}
            {flags.map(({ c, row, x, pin }) => c.colour === GROUND && <path key={`${c.to} rim`} className="cn-strip-rim" d={`M${pin.x} ${pin.y}L${x} ${row === 'top' ? FLAG - FLAGS : h + FLAGS - FLAG}`} />)}
            {flags.map(({ c, row, x, pin }) => <path key={c.to} d={`M${pin.x} ${pin.y}L${x} ${row === 'top' ? FLAG - FLAGS : h + FLAGS - FLAG}`} stroke={c.colour} />)}
            {flags.map(({ c, pin }) => <circle key={c.to} cx={pin.x} cy={pin.y} r={5.4} fill={c.colour} />)}
          </svg>
          {flags.map(({ c, row, x, pin }) => (
            <span key={c.to} className="cn-flag mono" style={{ left: x, top: row === 'top' ? -FLAGS : h + FLAGS - FLAG, width: wideOf(pin.text), '--wire': c.colour } as React.CSSProperties}>
              {pin.text}
            </span>
          ))}
        </div>
        {host && <p className="cn-strip-says">{goesToSaid(host.name)}</p>}
      </div>
    </div>
  );
});
