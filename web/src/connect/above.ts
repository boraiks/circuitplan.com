// The pictures of the boards on the bench, seen straight from above: drawn once each, when a board is first
// picked. Until one is there, or where there is no 3D, the bench shows the board's outline and its pins.

import { useEffect, useState } from 'react';
import type { LibraryItem } from '../parts/library.ts';
import type { Face } from './face.ts';

const drawn = new Map<string, string>();
const WIDTH = 560;

export function useAbove(item: LibraryItem | undefined, face: Face | undefined): string | undefined {
  const [, redraw] = useState(0);
  useEffect(() => {
    if (!item || !face || drawn.has(item.id)) return;
    let gone = false;
    void import('../scene/PartScene.ts').then(
      ({ createPainter }) => {
        if (gone) return;
        try {
          const painter = createPainter(WIDTH, Math.round((WIDTH * face.high) / face.wide));
          drawn.set(item.id, painter.above(item.model, face.wide * 2));
          painter.dispose();
          redraw((n) => n + 1);
        } catch {
          // No 3D on this device: the outline will do.
        }
      },
      () => {},
    );
    return () => {
      gone = true;
    };
  }, [item, face]);
  return item && drawn.get(item.id);
}
