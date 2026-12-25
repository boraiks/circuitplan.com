// A part in 3D with its leg names around it. The names are buttons placed over the picture.

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { No3D } from '../No3D.tsx';
import type { LabelSpot, PartScene, PartView } from '../scene/PartScene.ts';
import type { LibraryItem } from './library.ts';

// The widest a name gets on a narrow screen before it is cut short, as in the styles.
// The list next to the picture always has the whole name.
const MAX_NAME = 72;

interface Props {
  item: LibraryItem;
  view: PartView;
  leg: number | null;
  onLeg: (leg: number | null) => void;
}

export function PartView3D({ item, view, leg, onLeg }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<PartScene | null>(null);
  const [spots, setSpots] = useState<LabelSpot[]>([]);
  const [failed, setFailed] = useState(false);
  // How big each name is drawn, measured after drawing, to keep names from covering each other.
  const [sizes, setSizes] = useState(new Map<number, [number, number]>());
  // The 3D code is loaded with the first part shown (as in SceneView.tsx); once it is there the
  // effects below give the scene its part.
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let s: PartScene | undefined;
    let gone = false;
    import('../scene/PartScene.ts').then(
      ({ PartScene }) => {
        if (gone) return;
        try {
          s = new PartScene(host.current!);
        } catch {
          return setFailed(true);
        }
        s.onLabels = setSpots;
        scene.current = s;
        setReady(true);
      },
      () => {
        if (!gone) setFailed(true);
      },
    );
    return () => {
      gone = true;
      s?.dispose();
      scene.current = null;
    };
  }, []);

  useEffect(() => {
    scene.current?.setModel(item.model);
  }, [item, ready]);

  useEffect(() => {
    scene.current?.setView(view);
  }, [view, ready]);

  useEffect(() => {
    scene.current?.highlight(leg);
  }, [leg, item, ready]);

  // A name changes size when it moves to another side of the part or the screen narrows.
  useLayoutEffect(() => {
    const found = new Map<number, [number, number]>();
    host.current?.parentElement?.querySelectorAll<HTMLElement>('.pin-label[data-leg]').forEach((b) => found.set(Number(b.dataset.leg), [b.offsetWidth, b.offsetHeight]));
    const same = found.size === sizes.size && [...found].every(([n, [w, h]]) => sizes.get(n)?.[0] === w && sizes.get(n)?.[1] === h);
    if (!same) setSizes(found);
  });

  // How far above and below a name a finger may land: halfway to the next one.
  const reach = (s: LabelSpot) => {
    const next = Math.min(...spots.filter((o) => o !== s && o.side === s.side && (s.side === 'left' || s.side === 'right')).map((o) => Math.abs(o.y - s.y)), 44);
    return Math.max(0, Math.round((next - 18) / 2));
  };

  // A board's sockets and a Nano's or a Pico's pins are a pitch apart, with many in a row: names along a row
  // stand upright, as printed on the board, and without the numbers the board doesn't print.
  const { model } = item;
  const rows = model.type === 'board' || (model.type === 'device' && (model.pack.type === 'NANO' || model.pack.type === 'PICO'));
  const upright = (s: LabelSpot) => rows && (s.side === 'up' || s.side === 'down');
  // Legs that are close together on screen: many of them, or a tall body above them.
  const tight = !rows && model.type === 'device' && (item.legs.length > 6 || model.pack.type === 'TO-220' || model.pack.type === 'TO-225');
  // The names stay in one row on each side; how much more room the tightest two of them need than
  // they have, measured on the screen. Zooming out stops before they touch.
  let crowding = 0;
  for (const side of ['up', 'down', 'left', 'right'] as const) {
    const across = side === 'up' || side === 'down';
    const along = (s: LabelSpot) => (across ? s.x : s.y);
    const row = spots.filter((s) => s.side === side).sort((a, b) => along(a) - along(b));
    row.slice(1).forEach((s, i) => {
      const [a, b] = [sizes.get(row[i].number), sizes.get(s.number)];
      if (!a || !b) return;
      const need = (across ? a[0] + b[0] : a[1] + b[1]) / 2 + 2;
      crowding = Math.max(crowding, need / Math.max(1, along(s) - along(row[i])));
    });
  }
  useEffect(() => {
    if (crowding > 0) scene.current?.fitLabels(crowding);
  }, [crowding]);

  // A module's are one row under it. Where it is shown small and they would touch, they stand a little
  // further apart than its pins.
  const below = item.chip?.module ? spots.filter((s) => s.side === 'down').map((s) => s.x) : [];
  const middle = below.reduce((sum, x) => sum + x, 0) / below.length;
  const spread = below.length ? Math.min(Math.max(1, crowding), 2) : 1;

  if (failed) return <No3D />;
  return (
    <>
      <div className="scene-host" ref={host} />
      {spots.map((s) => {
        const l = item.legs.find((x) => x.number === s.number);
        if (!l) return null;
        // On a narrow screen a long name beside a leg moves inwards rather than off the edge.
        const width = host.current?.clientWidth ?? 0;
        const room = Math.min(width < 420 ? MAX_NAME : Infinity, l.name.length * 8) + 42;
        const x = s.side === 'left' ? Math.max(s.x, room) : s.side === 'right' ? Math.min(s.x, width - room) : s.side === 'down' && spread > 1 ? middle + (s.x - middle) * spread : s.x;
        return (
          <button
            key={s.number}
            className="pin-label"
            data-type={l.tone}
            data-leg={s.number}
            data-side={s.side}
            data-tight={tight ? '' : undefined}
            data-upright={upright(s) ? '' : undefined}
            aria-pressed={leg === s.number}
            style={{ left: x, top: s.y, '--reach': reach(s) } as CSSProperties}
            title={l.name}
            onClick={() => onLeg(leg === s.number ? null : s.number)}
          >
            {/* Only chips have pin numbers; a basic part's leg gets a plain dot. */}
            {!rows && <span className={item.chip ? 'pin-number' : 'pin-dot'}>{item.chip ? s.number : ''}</span>}
            <span className="pin-name">{l.name}</span>
          </button>
        );
      })}
    </>
  );
}
