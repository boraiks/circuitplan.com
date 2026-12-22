// A circuit's schematic as a picture, for the sheet of paper on the start page. With `scan`,
// every part gets a green frame as the scan line reaches it; `lit` is drawn in green. With `least`,
// a small circuit is drawn no bigger than one that size would be. With `power` false, chips get no
// boxes for their supply pins alone.

import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Circuit } from '../../../core/src/circuit.ts';
import { catalog } from '../data.ts';
import { OpenEnds, PartSymbol, Supply, Terminal } from './Schematic.tsx';
import { drawSchematic } from './schematic.ts';

// How long the scan line takes from top to bottom, as in the styles.
export const SCAN_MS = 2600;

// A part, or every wire of a net.
export interface Lit {
  ref?: string;
  net?: string;
}

export function MiniSchematic({ circuit, scan = false, lit, least, power = true }: { circuit: Circuit; scan?: boolean; lit?: Lit; least?: { w: number; h: number }; power?: boolean }) {
  // Doubts are a question for the Check screen; a preview shows the plain circuit.
  const drawing = useMemo(() => drawSchematic({ ...circuit, doubts: undefined }, catalog, false, { power }), [circuit, power]);
  const netOf = useMemo(() => new Map(circuit.nets.flatMap((n) => n.pins.map((p) => [p, n.name] as const))), [circuit]);
  const glows = (pin: string) => (lit?.net !== undefined && netOf.get(pin) === lit.net ? 'lit' : undefined);
  // The picture ends where the drawing does, so it is as big as its place allows.
  const all = useRef<SVGGElement>(null);
  const [v, setView] = useState(drawing.view);
  useLayoutEffect(() => {
    const b = all.current!.getBBox();
    if (!(b.width > 0)) return;
    const [w, h] = [Math.max(b.width + 12, least?.w ?? 0), Math.max(b.height + 12, least?.h ?? 0)];
    const [x, y] = [b.x + b.width / 2, b.y + b.height / 2];
    setView({ minX: x - w / 2, minY: y - h / 2, maxX: x + w / 2, maxY: y + h / 2 });
  }, [drawing, least?.w, least?.h]);
  const w = v.maxX - v.minX;
  const h = v.maxY - v.minY;
  return (
    <svg className="sch mini" viewBox={`${v.minX} ${v.minY} ${w} ${h}`} role="img" aria-label={`Schematic: ${circuit.title}`}>
      <g ref={all}>
        {drawing.wires.map((wire, i) => (
          <polyline key={i} className={glows(wire.pins[0])} points={wire.points.map((p) => `${p.x},${p.y}`).join(' ')} />
        ))}
        {drawing.dots.map((d, i) => (
          <circle key={i} cx={d.x} cy={d.y} r={3} className="sch-dot" />
        ))}
        {drawing.terminals.map((t) => (
          <Terminal key={t.pin} t={t} />
        ))}
        {drawing.supplies.map((s, i) => (
          <g key={i} className={glows(s.pin)}>
            <Supply s={s} />
          </g>
        ))}
        {drawing.parts.map((g) => {
          const middle = ((g.box.minY + g.box.maxY) / 2 - v.minY) / h;
          return (
            <g key={g.key} className={lit?.ref === g.part.ref ? 'lit' : undefined}>
              <PartSymbol g={g} drawing={drawing} />
              {scan && (
                <rect
                  className="scan-box"
                  x={g.box.minX - 7}
                  y={g.box.minY - 7}
                  width={g.box.maxX - g.box.minX + 14}
                  height={g.box.maxY - g.box.minY + 14}
                  rx={6}
                  style={{ animationDelay: `${Math.round(middle * SCAN_MS)}ms` }}
                />
              )}
            </g>
          );
        })}
        <OpenEnds at={drawing.open} />
      </g>
    </svg>
  );
}
