import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { isPhone } from '../phone.ts';
import type { Spot } from './seen.ts';

export interface Photo {
  url: string;
  width: number;
  height: number;
}

// Where to look, 0 to 1000 across and down the photo, and how wide the ring is. `more` are the
// other pieces of the same chip, ringed more lightly.
export interface Look {
  x: number;
  y: number;
  wide: number;
  more?: Spot[];
}

// A finger that moves this many pixels drags the photo; less is a tap.
const MOVE_PX = 6;

interface Props {
  photo: Photo;
  look?: Look;
  // A tap on the photo, 0 to 1000 across and down it, with how many of its pixels there are to one
  // on the screen.
  onTap?: (at: Spot, px: number) => void;
  // Over the photo, at the bottom.
  children?: ReactNode;
}

// The student's photo, with a ring around the place to look at. The place is only roughly
// known, so the ring is drawn wide.
export function PhotoSheet({ photo, look, onTap, children }: Props) {
  const { width: W, height: H } = photo;
  const at = look && { x: (look.x / 1000) * W, y: (look.y / 1000) * H };
  const r = look && look.wide * Math.min(W, H * 1.4);
  const more = (look?.more ?? []).map((s) => ({ x: (s.x / 1000) * W, y: (s.y / 1000) * H }));
  // A phone starts close up, as soon as there is something to look at.
  const [chosen, setClose] = useState<boolean>();
  const close = chosen ?? (!!at && isPhone());
  const [centre, setCentre] = useState({ x: W / 2, y: H / 2 });
  const svg = useRef<SVGSVGElement>(null);
  // A finger or the mouse on the photo: a tap where it is let go, unless it moved, which close up
  // drags the photo.
  const press = useRef<{ id: number; x: number; y: number; cx: number; cy: number; scale: number; moved: boolean } | null>(null);

  // Close up, the photo follows what is being asked about.
  const [ax, ay] = [at?.x, at?.y];
  useEffect(() => {
    if (close && ax !== undefined && ay !== undefined) setCentre({ x: ax, y: ay });
  }, [close, ax, ay]);

  // Close up, it fills the room there is, whatever the shape of the photo.
  const [shape, setShape] = useState(W / H);
  useEffect(() => {
    const el = svg.current!;
    const watch = new ResizeObserver(() => el.clientHeight && setShape(el.clientWidth / el.clientHeight));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  const zoom = close ? 1.8 : 1;
  // On a phone the room is often wide and low: there it is the photo's width that fills it, with the
  // whole ring in sight.
  const near = Math.min(W, H * shape, Math.max(Math.min(W / zoom, (H / zoom) * shape), 3 * (r ?? 0) * Math.max(1, shape)));
  const [w, h] = !close
    ? [W, H]
    : isPhone()
      ? [near, near / shape]
      : [Math.min(W, Math.max(W / zoom, (H / zoom) * shape)), Math.min(H, Math.max(H / zoom, W / zoom / shape))];
  const keep = (v: number, size: number, all: number) => Math.min(all - size / 2, Math.max(size / 2, v));
  const [cx, cy] = [keep(centre.x, w, W), keep(centre.y, h, H)];

  return (
    <div className="photo-view">
      <svg
        ref={svg}
        style={{ aspectRatio: W / H }}
        viewBox={`${cx - w / 2} ${cy - h / 2} ${w} ${h}`}
        role="img"
        aria-label="Your photo of the schematic"
        data-close={close ? '' : undefined}
        data-tap={onTap ? '' : undefined}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          press.current = { id: e.pointerId, x: e.clientX, y: e.clientY, cx, cy, scale: 1 / (svg.current!.getScreenCTM()?.a || 1), moved: false };
          if (close) e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          const d = press.current;
          if (!d || d.id !== e.pointerId) return;
          if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < MOVE_PX) return;
          d.moved = true;
          if (close) setCentre({ x: keep(d.cx - (e.clientX - d.x) * d.scale, w, W), y: keep(d.cy - (e.clientY - d.y) * d.scale, h, H) });
        }}
        onPointerUp={(e) => {
          const d = press.current;
          press.current = null;
          const m = svg.current?.getScreenCTM();
          if (!d || d.moved || d.id !== e.pointerId || !onTap || !m) return;
          const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
          // Beside the photo, where it doesn't fill its room.
          if (p.x < 0 || p.y < 0 || p.x > W || p.y > H) return;
          onTap({ x: (p.x / W) * 1000, y: (p.y / H) * 1000 }, d.scale);
        }}
        onPointerCancel={() => (press.current = null)}
      >
        <image href={photo.url} width={W} height={H} />
        {at && r && (
          <>
            {more.map((s, i) => (
              <g key={i}>
                <circle cx={s.x} cy={s.y} r={r} className="look-edge look-more" />
                <circle cx={s.x} cy={s.y} r={r} className="look look-more" />
              </g>
            ))}
            <circle cx={at.x} cy={at.y} r={r} className="look-edge" />
            <circle cx={at.x} cy={at.y} r={r} className="look" />
          </>
        )}
      </svg>
      {children}
      <div className="sch-zoom" role="group" aria-label="Zoom of the photo">
        <button onClick={() => setClose(true)} disabled={close} aria-label="Zoom in on the photo">+</button>
        <button onClick={() => setClose(false)} disabled={!close}>Fit</button>
      </div>
    </div>
  );
}

// The parts one at a time, in the order they are in the photo: each is ringed there and picked in
// the drawing. N and P do the same on a keyboard, except while typing.
export function PartSteps({ at, total, onStep, off = false }: { at?: number; total: number; onStep: (to: number) => void; off?: boolean }) {
  const back = off || at === undefined || at <= 0 ? undefined : at - 1;
  const next = off || (at ?? -1) >= total - 1 ? undefined : (at ?? -1) + 1;
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const on = e.target instanceof Element ? e.target : null;
      if (e.ctrlKey || e.metaKey || e.altKey || on?.closest('input, textarea, select, [contenteditable]')) return;
      const k = e.key.toLowerCase();
      if (k !== 'n' && k !== 'p') return;
      e.preventDefault();
      const to = k === 'n' ? next : back;
      if (to !== undefined) onStep(to);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [back, next, onStep]);
  return (
    <div className="photo-steps" role="group" aria-label="Parts one by one">
      <button disabled={back === undefined} onClick={() => back !== undefined && onStep(back)} aria-label="Previous part" title="Previous part (P)">
        <Chevron d="M10 3.5L5.5 8L10 12.5" />
      </button>
      <span aria-live="polite">{at === undefined ? `${total} ${total === 1 ? 'part' : 'parts'}` : `${at + 1} of ${total}`}</span>
      <button disabled={next === undefined} onClick={() => next !== undefined && onStep(next)} aria-label="Next part" title="Next part (N)">
        <Chevron d="M6 3.5L10.5 8L6 12.5" />
      </button>
    </div>
  );
}

// Its own size: the photo's rules size every svg in the photo's box.
const Chevron = ({ d }: { d: string }) => (
  <svg width="16" height="16" style={{ width: 16, height: 16 }} viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d={d} />
  </svg>
);
