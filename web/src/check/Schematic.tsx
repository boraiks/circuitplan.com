import { useEffect, useRef, useState } from 'react';
import type { Drawing, PartGeo, Pt } from './schematic.ts';


export type Selection =
  | { kind: 'part'; ref: string }
  | { kind: 'wire'; index: number }
  | { kind: 'supply'; pin: string }
  | undefined;

interface Props {
  drawing: Drawing;
  selection: Selection;
  // While joining two pins, pins become the things to tap.
  connecting: boolean;
  connectFrom?: string;
  onSelect: (s: Selection) => void;
  onPickPin: (pin: string) => void;
}

// Symbols are drawn along +x around (0, 0) and rotated into place.
function Symbol({ g }: { g: PartGeo }) {
  switch (g.part.kind) {
    case 'resistor':
      return (
        <>
          <path d="M-30 0H-20M20 0H30" />
          <rect x={-20} y={-7} width={40} height={14} className="sch-fill" />
        </>
      );
    case 'capacitor':
      return (
        <>
          <path d="M-20 0H-4M4 0H20" />
          <path d="M-4 -12V12M4 -12V12" className="sch-thick" />
        </>
      );
    case 'capacitor-polarized':
      return (
        <>
          <path d="M-20 0H-4M5 0H20" />
          <path d="M-4 -12V12" className="sch-thick" />
          <path d="M8 -12Q2 0 8 12" className="sch-thick" />
          <path d="M-15 -15h6M-12 -18v6" />
        </>
      );
    case 'led':
    case 'diode':
      return (
        <>
          <path d="M-20 0H-8M8 0H20" />
          <path d="M-8 -9L-8 9L8 0Z" className="sch-fill" />
          <path d="M8 -9V9" className="sch-thick" />
          {g.part.kind === 'led' && <path d="M1 -12l7 -7m-3 0h3v3M6 -9l7 -7m-3 0h3v3" />}
        </>
      );
    default:
      return null;
  }
}

function Chip({ g }: { g: PartGeo }) {
  const { w, h, sides } = g.chip!;
  const edge = (p: Pt) => ({ x: p.x === 0 ? 0 : (Math.sign(p.x) * w) / 2, y: p.y === 0 ? 0 : (Math.sign(p.y) * h) / 2 });
  return (
    <g>
      <rect x={g.x - w / 2} y={g.y - h / 2} width={w} height={h} className="sch-fill" />
      {Object.entries(sides).flatMap(([side, pins]) =>
        (pins ?? []).map((p) => {
          const e = edge(p.out);
          const start = { x: p.out.x !== 0 ? g.x + e.x : p.at.x, y: p.out.y !== 0 ? g.y + e.y : p.at.y };
          const inside = { x: start.x - p.out.x * 6, y: start.y - p.out.y * 6 };
          const anchor = side === 'left' ? 'start' : side === 'right' ? 'end' : 'middle';
          return (
            <g key={p.id}>
              <path d={`M${start.x} ${start.y}L${p.at.x} ${p.at.y}`} />
              <text
                className="sch-pin"
                x={inside.x}
                y={inside.y + (side === 'top' ? 9 : side === 'bottom' ? -3 : 3.5)}
                textAnchor={anchor}
              >
                {p.name}
              </text>
              {p.number !== undefined && (
                <text
                  className="sch-num"
                  x={(start.x + p.at.x) / 2 + (p.out.y !== 0 ? 5 : 0)}
                  y={(start.y + p.at.y) / 2 + (p.out.x !== 0 ? -4 : 3)}
                  textAnchor={p.out.y !== 0 ? 'start' : 'middle'}
                >
                  {p.number}
                </text>
              )}
            </g>
          );
        }),
      )}
    </g>
  );
}

// For an upright part, put its label on whichever side has fewer wires and parts in the way.
function labelSide(drawing: Drawing, g: PartGeo): 1 | -1 {
  const busy = (dir: 1 | -1) => {
    const x0 = dir > 0 ? g.x + 8 : g.x - 58;
    const x1 = x0 + 50;
    const y0 = g.y - 16;
    const y1 = g.y + 16;
    const inBox = (p: Pt) => p.x > x0 && p.x < x1 && p.y > y0 && p.y < y1;
    let n = 0;
    for (const w of drawing.wires) {
      for (let i = 1; i < w.points.length; i++) {
        const a = w.points[i - 1];
        const b = w.points[i];
        const steps = 8;
        for (let k = 0; k <= steps; k++) if (inBox({ x: a.x + ((b.x - a.x) * k) / steps, y: a.y + ((b.y - a.y) * k) / steps })) n++;
      }
    }
    for (const o of drawing.parts) if (o !== g && o.box.maxX > x0 && o.box.minX < x1 && o.box.maxY > y0 && o.box.minY < y1) n += 10;
    return n;
  };
  return busy(1) <= busy(-1) ? 1 : -1;
}

export function Schematic({ drawing, selection, connecting, connectFrom, onSelect, onPickPin }: Props) {
  const base = drawing.view;
  const [zoom, setZoom] = useState(1);
  const [centre, setCentre] = useState({ x: (base.minX + base.maxX) / 2, y: (base.minY + base.maxY) / 2 });
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<{ x: number; y: number; cx: number; cy: number; moved: boolean } | null>(null);
  const w = (base.maxX - base.minX) / zoom;
  const h = (base.maxY - base.minY) / zoom;
  // Fully zoomed out, the view always follows the drawing (so a newly added part shows).
  const view = zoom === 1 ? { x: (base.minX + base.maxX) / 2, y: (base.minY + base.maxY) / 2 } : centre;

  const fit = () => {
    setZoom(1);
    setCentre({ x: (base.minX + base.maxX) / 2, y: (base.minY + base.maxY) / 2 });
  };
  const zoomBy = (f: number) =>
    setZoom((z) => {
      if (z === 1) setCentre({ x: (base.minX + base.maxX) / 2, y: (base.minY + base.maxY) / 2 });
      return Math.min(5, Math.max(1, z * f));
    });

  // Wheel zoom on desktop (not passive, so the page doesn't scroll instead).
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      zoomBy(e.deltaY < 0 ? 1.15 : 1 / 1.15);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  // Drag on empty paper to move around once zoomed in.
  const onPointerDown = (e: React.PointerEvent) => {
    if (zoom === 1 || (e.target as Element).closest('.sch-hitable')) return;
    drag.current = { x: e.clientX, y: e.clientY, cx: centre.x, cy: centre.y, moved: false };
    (e.target as Element).setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || !svgRef.current) return;
    const scale = w / svgRef.current.clientWidth;
    d.moved = true;
    setCentre({ x: d.cx - (e.clientX - d.x) * scale, y: d.cy - (e.clientY - d.y) * scale });
  };
  const onPointerUp = () => {
    const d = drag.current;
    drag.current = null;
    if (d && !d.moved) onSelect(undefined);
  };

  const selPart = selection?.kind === 'part' ? selection.ref : undefined;
  return (
    <div className="sch-wrap">
      <svg
        ref={svgRef}
        className={`sch${connecting ? ' sch-connecting' : ''}`}
        viewBox={`${view.x - w / 2} ${view.y - h / 2} ${w} ${h}`}
        role="img"
        aria-label="Schematic as read from your image"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onClick={(e) => {
          if (zoom === 1 && e.target === svgRef.current) onSelect(undefined);
        }}
      >
        {drawing.wires.map((wire, i) => {
          const sel = selection?.kind === 'wire' && selection.index === i;
          const pts = wire.points.map((p) => `${p.x},${p.y}`).join(' ');
          return (
            <g key={i} className="sch-hitable" onClick={() => !connecting && onSelect({ kind: 'wire', index: i })}>
              <polyline points={pts} className={wire.doubt !== undefined ? 'sch-doubt' : sel ? 'sch-wire-sel' : undefined} />
              <polyline points={pts} className="sch-wire-hit" />
            </g>
          );
        })}
        {drawing.dots.map((d, i) => (
          <circle key={i} cx={d.x} cy={d.y} r={3} className="sch-dot" />
        ))}
        {drawing.supplies.map((s, i) => {
          const sel = selection?.kind === 'supply' && selection.pin === s.pin;
          return (
            <g key={i} className={`sch-hitable${sel ? ' sch-selected' : ''}`} onClick={() => !connecting && onSelect({ kind: 'supply', pin: s.pin })}>
              {s.kind === 'gnd' ? (
                <path d={`M${s.at.x} ${s.at.y}v10m-9 0h18m-15 4h12m-9 4h6`} />
              ) : (
                <>
                  <path d={`M${s.at.x} ${s.at.y}v${s.kind === 'pos' ? -10 : 10}m-8 0h16`} />
                  <text className="sch-supply" x={s.at.x} y={s.at.y + (s.kind === 'pos' ? -15 : 24)} textAnchor="middle">
                    {s.label}
                  </text>
                </>
              )}
              <rect className="sch-hit" x={s.at.x - 12} y={s.at.y + (s.kind === 'pos' ? -26 : -2)} width={24} height={28} />
            </g>
          );
        })}
        {drawing.parts.map((g) => {
          const isSel = selPart === g.part.ref;
          const vertical = g.rot === 90 || g.rot === 270;
          const side = vertical && !g.chip ? labelSide(drawing, g) : 1;
          const labelAt = g.chip
            ? { x: g.x, y: g.y - 4, anchor: 'middle' as const }
            : vertical
              ? { x: g.x + side * 20, y: g.y - 3, anchor: side > 0 ? ('start' as const) : ('end' as const) }
              : { x: g.x, y: g.y - 24, anchor: 'middle' as const };
          return (
            <g
              key={g.part.ref}
              className={`sch-part sch-hitable${isSel ? ' sch-selected' : ''}`}
              onClick={() => !connecting && onSelect({ kind: 'part', ref: g.part.ref })}
            >
              {g.chip ? (
                <Chip g={g} />
              ) : (
                <g transform={`translate(${g.x} ${g.y}) rotate(${g.rot})`}>
                  <Symbol g={g} />
                </g>
              )}
              {/* A generous invisible target, so a finger can hit small symbols. */}
              <rect className="sch-hit" x={g.box.minX - 8} y={g.box.minY - 8} width={g.box.maxX - g.box.minX + 16} height={g.box.maxY - g.box.minY + 16} />
              <text className="sch-ref" x={labelAt.x} y={labelAt.y} textAnchor={labelAt.anchor}>
                {g.part.ref}
              </text>
              <text className="sch-value" x={labelAt.x} y={labelAt.y + (g.chip ? 14 : 13)} textAnchor={labelAt.anchor}>
                {g.part.kind === 'ic' ? g.part.part : g.part.value}
              </text>
            </g>
          );
        })}
        {connecting &&
          drawing.pins.map((p) => (
            <g key={p.id} className="sch-hitable" onClick={() => onPickPin(p.id)}>
              <circle cx={p.at.x} cy={p.at.y} r={5} className={`sch-pin-target${connectFrom === p.id ? ' sch-pin-from' : ''}`} />
              <circle cx={p.at.x} cy={p.at.y} r={11} className="sch-hit" />
            </g>
          ))}
      </svg>
      <div className="sch-zoom" role="group" aria-label="Zoom">
        <button onClick={() => zoomBy(1.4)} aria-label="Zoom in">+</button>
        <button onClick={() => zoomBy(1 / 1.4)} aria-label="Zoom out">−</button>
        <button onClick={fit}>Fit</button>
      </div>
    </div>
  );
}
