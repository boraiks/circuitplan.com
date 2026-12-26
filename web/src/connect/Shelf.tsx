// The boards and modules there are to pick from, by picture. Each tile is drawn again only where something of it
// changed, and wants its picture only once it is nearly in sight.

import { memo, useEffect, useRef } from 'react';
import type { LibraryItem } from '../parts/library.ts';
import { PICTURE, usePicture, wantInSight } from '../parts/pictures.ts';
import type { Kind } from './have.ts';
import { HEADINGS, SAYS, unknownSaid } from './texts.ts';

const Tick = () => (
  <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M2.5 6.5l2.5 2.5 4.5-5.5" />
  </svg>
);

function Pic({ item }: { item: LibraryItem }) {
  const box = useRef<HTMLSpanElement>(null);
  const src = usePicture(item.id);
  useEffect(() => (src ? undefined : wantInSight(box.current!, item)), [item, src]);
  return (
    <span className="cn-pic" ref={box}>
      {src && <img src={src} alt="" width={PICTURE.width} height={PICTURE.height} draggable={false} />}
    </span>
  );
}

const BoardTile = memo(function BoardTile({ item, on, onPick }: { item: LibraryItem; on: boolean; onPick: (id?: string) => void }) {
  return (
    <button className="cn-tile" aria-pressed={on} onClick={() => onPick(on ? undefined : item.id)}>
      <Pic item={item} />
      <span className="cn-tile-name">{item.name}</span>
      {on && (
        <span className="cn-tick">
          <Tick />
        </span>
      )}
    </button>
  );
});
const ModuleTile = memo(function ModuleTile({ item, n, onAdd, onLess }: { item: LibraryItem; n: number; onAdd: (id: string) => void; onLess: (id: string) => void }) {
  return (
    <div className="cn-tile-box">
      <button className="cn-tile" data-on={n ? '' : undefined} aria-label={n ? `${item.name}, ${n} added` : item.name} title={item.short} onClick={() => onAdd(item.id)}>
        <Pic item={item} />
        <span className="cn-tile-name">{item.name}</span>
      </button>
      {n > 0 && (
        <button className="cn-count" aria-label={`Remove one ${item.name}`} title="Remove one" onClick={() => onLess(item.id)}>
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="M2 5h6" />
          </svg>
          <b>{n}</b>
        </button>
      )}
    </div>
  );
});

interface Props {
  // Not yet all of it: only the boards and the first group, which fill the window.
  whole: boolean;
  boards: LibraryItem[];
  groups: { kind: Kind; items: LibraryItem[] }[];
  // What was typed last, and what it finds.
  query: string;
  hits?: ReadonlySet<string>;
  board?: string;
  // How many of each there are: "HC-SR04,DHT11,HC-SR04".
  parts: string;
  onBoard: (id?: string) => void;
  onAdd: (id: string) => void;
  onLess: (id: string) => void;
}
export const Shelf = memo(function Shelf({ whole, boards, groups, query, hits, board, parts, onBoard, onAdd, onLess }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const shown = (list: LibraryItem[]) => (hits ? list.filter((i) => hits.has(i.id)) : list);
  const count = new Map<string, number>();
  for (const id of parts ? parts.split(',') : []) count.set(id, (count.get(id) ?? 0) + 1);
  const some = groups.map((g) => ({ ...g, items: shown(g.items) })).filter((g) => g.items.length);
  const toKind = (kind: string) => box.current?.querySelector(`[data-kind="${kind}"]`)?.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  return (
    <div className="cn-shelf panel" ref={box}>
      {hits && !shown(boards).length && !some.length && <p className="cn-none">{hits.size ? SAYS.notYet : unknownSaid(query)}</p>}
      {shown(boards).length > 0 && (
        <section aria-label={HEADINGS.board}>
          <h2>{HEADINGS.board}</h2>
          <div className="cn-tiles cn-boards">
            {shown(boards).map((i) => <BoardTile key={i.id} item={i} on={board === i.id} onPick={onBoard} />)}
          </div>
        </section>
      )}
      {some.length > 0 && (
        <section aria-label={HEADINGS.modules}>
          <div className="cn-mods-head">
            <h2>{HEADINGS.modules}</h2>
            {!hits && (
              <div className="kinds cn-kinds" role="group" aria-label="Go to">
                {groups.map((g) => (
                  <button key={g.kind} onClick={() => toKind(g.kind)}>
                    {g.kind}
                  </button>
                ))}
              </div>
            )}
          </div>
          {(whole ? some : some.slice(0, 1)).map((g) => (
            <div key={g.kind} className="cn-kind" data-kind={g.kind} role="group" aria-label={g.kind}>
              <h3>{g.kind}</h3>
              <div className="cn-tiles">
                {g.items.map((i) => <ModuleTile key={i.id} item={i} n={count.get(i.id) ?? 0} onAdd={onAdd} onLess={onLess} />)}
              </div>
            </div>
          ))}
        </section>
      )}
    </div>
  );
});
