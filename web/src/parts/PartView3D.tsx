// A part in 3D with its leg names around it. The names are buttons placed over the picture.

import { useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { No3D } from '../No3D.tsx';
import { PartScene } from '../scene/PartScene.ts';
import type { LabelSpot, PartView } from '../scene/PartScene.ts';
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

  useEffect(() => {
    let s: PartScene;
    try {
      s = new PartScene(host.current!);
    } catch {
      return setFailed(true);
    }
    s.onLabels = setSpots;
    scene.current = s;
    return () => {
      s.dispose();
      scene.current = null;
    };
  }, []);

  useEffect(() => {
    scene.current?.setModel(item.model);
  }, [item]);

  useEffect(() => {
    scene.current?.setView(view);
  }, [view]);

  useEffect(() => {
    scene.current?.highlight(leg);
  }, [leg, item]);

  // How far above and below a name a finger may land: halfway to the next one.
  const reach = (s: LabelSpot) => {
    const next = Math.min(...spots.filter((o) => o !== s && o.side === s.side && (s.side === 'left' || s.side === 'right')).map((o) => Math.abs(o.y - s.y)), 44);
    return Math.max(0, Math.round((next - 18) / 2));
  };

  // Legs that are close together on screen: many of them, or a tall body above them.
  const { model } = item;
  const tight = model.type === 'device' && (item.legs.length > 6 || model.pack.type === 'TO-220' || model.pack.type === 'TO-225');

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
        const x = s.side === 'left' ? Math.max(s.x, room) : s.side === 'right' ? Math.min(s.x, width - room) : s.x;
        return (
          <button
            key={s.number}
            className="pin-label"
            data-type={l.tone}
            data-side={s.side}
            data-tight={tight ? '' : undefined}
            aria-pressed={leg === s.number}
            style={{ left: x, top: s.y, '--reach': reach(s) } as CSSProperties}
            title={l.name}
            onClick={() => onLeg(leg === s.number ? null : s.number)}
          >
            {/* Only chips have pin numbers; a basic part's leg gets a plain dot. */}
            <span className={item.chip ? 'pin-number' : 'pin-dot'}>{item.chip ? s.number : ''}</span>
            <span className="pin-name">{l.name}</span>
          </button>
        );
      })}
    </>
  );
}
