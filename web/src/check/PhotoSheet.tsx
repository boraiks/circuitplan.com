import { useEffect, useRef, useState } from 'react';
import { isPhone } from '../phone.ts';

export interface Photo {
  url: string;
  width: number;
  height: number;
}

// The student's photo, with a ring around the place to look at. The place is only roughly
// known, so the ring is drawn wide.
export function PhotoSheet({ photo, look }: { photo: Photo; look?: { x: number; y: number; wide: number } }) {
  const { width: W, height: H } = photo;
  const at = look && { x: (look.x / 1000) * W, y: (look.y / 1000) * H };
  const r = look && look.wide * Math.min(W, H * 1.4);
  // A phone starts close up, as soon as there is something to look at.
  const [chosen, setClose] = useState<boolean>();
  const close = chosen ?? (!!at && isPhone());
  const [centre, setCentre] = useState({ x: W / 2, y: H / 2 });
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<{ x: number; y: number; cx: number; cy: number; scale: number } | null>(null);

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
        onPointerDown={(e) => {
          if (!close) return;
          drag.current = { x: e.clientX, y: e.clientY, cx, cy, scale: 1 / (svg.current!.getScreenCTM()?.a || 1) };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (d) setCentre({ x: keep(d.cx - (e.clientX - d.x) * d.scale, w, W), y: keep(d.cy - (e.clientY - d.y) * d.scale, h, H) });
        }}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
      >
        <image href={photo.url} width={W} height={H} />
        {at && r && (
          <>
            <circle cx={at.x} cy={at.y} r={r} className="look-edge" />
            <circle cx={at.x} cy={at.y} r={r} className="look" />
          </>
        )}
      </svg>
      <div className="sch-zoom" role="group" aria-label="Zoom of the photo">
        <button onClick={() => setClose(true)} disabled={close} aria-label="Zoom in on the photo">+</button>
        <button onClick={() => setClose(false)} disabled={!close}>Fit</button>
      </div>
    </div>
  );
}
