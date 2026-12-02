// A chip in 3D with its pin names around it. The names are buttons placed over the picture.

import { useEffect, useRef, useState } from 'react';
import type { CatalogEntry } from '../../../core/src/catalog.ts';
import { ChipScene } from '../scene/ChipScene.ts';
import type { ChipView, LabelSpot } from '../scene/ChipScene.ts';

// The widest a name gets on a narrow screen before it is cut short, as in the styles.
// The pin list next to the picture always has the whole name.
const MAX_NAME = 72;

interface Props {
  entry: CatalogEntry;
  view: ChipView;
  pin: number | null;
  onPin: (pin: number | null) => void;
}

export function ChipView3D({ entry, view, pin, onPin }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<ChipScene | null>(null);
  const [spots, setSpots] = useState<LabelSpot[]>([]);

  useEffect(() => {
    const s = new ChipScene(host.current!);
    s.onLabels = setSpots;
    scene.current = s;
    return () => {
      s.dispose();
      scene.current = null;
    };
  }, []);

  useEffect(() => {
    scene.current?.setChip(entry.partNumber, entry.package.pins);
  }, [entry]);

  useEffect(() => {
    scene.current?.setView(view);
  }, [view]);

  useEffect(() => {
    scene.current?.highlight(pin);
  }, [pin, entry]);

  return (
    <>
      <div className="scene-host" ref={host} />
      {spots.map((s) => {
        const p = entry.pins.find((x) => x.number === s.number);
        if (!p) return null;
        // On a narrow screen a long name moves inwards rather than off the edge.
        const width = host.current?.clientWidth ?? 0;
        const room = Math.min(width < 420 ? MAX_NAME : Infinity, p.name.length * 8) + 42;
        const x = s.left ? Math.max(s.x, room) : Math.min(s.x, width - room);
        return (
          <button
            key={s.number}
            className="pin-label"
            data-type={p.type}
            data-side={s.left ? 'left' : 'right'}
            aria-pressed={pin === s.number}
            style={{ left: x, top: s.y }}
            title={p.name}
            onClick={() => onPin(pin === s.number ? null : s.number)}
          >
            <span className="pin-number">{s.number}</span>
            <span className="pin-name">{p.name}</span>
          </button>
        );
      })}
    </>
  );
}
