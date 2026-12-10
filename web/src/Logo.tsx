// The mark: a firefly with an LED for a body and circuit traces for antennae. One half is drawn,
// the other is its mirror image. Its shapes are in mark.ts, which also draws it into pictures.
import { useId } from 'react';
import { MARK } from './mark.ts';

const INK = 'var(--text)';
const GREEN = 'var(--accent)';
const VIEW = `${MARK.view.x} ${MARK.view.y} ${MARK.view.size} ${MARK.view.size}`;

const half = (
  <>
    <path d={MARK.antenna} fill="none" stroke={INK} strokeWidth="32" strokeLinecap="round" strokeLinejoin="round" />
    <circle cx={MARK.tip.x} cy={MARK.tip.y} r={MARK.tip.r} fill="none" stroke={INK} strokeWidth="24" />
    <path d={MARK.wing} fill={INK} fillRule="evenodd" />
  </>
);

export function Logo({ size = 38 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox={VIEW} aria-hidden="true">
      <g transform={`rotate(${MARK.turn} 500 514)`}>
        {half}
        <g transform="matrix(-1 0 0 1 1000 0)">{half}</g>
        <path d={MARK.head} fill={INK} />
        <rect x={MARK.neck.x} y={MARK.neck.y} width={MARK.neck.width} height={MARK.neck.height} rx={MARK.neck.r} fill={INK} />
        <path d={MARK.body} fill={GREEN} />
        <path d={MARK.shine} fill="none" stroke="#fff" strokeOpacity="0.9" strokeWidth="22" strokeLinecap="round" />
        <path d={MARK.legs} fill="none" stroke={GREEN} strokeWidth="34" strokeLinecap="round" />
      </g>
    </svg>
  );
}

// The light's three rays, where the static mark has its legs: each shoots out from the LED.
const RAYS = [
  [500, 764, 500, 896],
  [400.8, 739.1, 321.2, 840.9],
  [599.2, 739.1, 678.8, 840.9],
] as const;

// The mark with its LED blinking, as docs/logo.svg draws it, for while something is being made.
// The blink is in styles.css (.logo-lit), in the colours of the theme; it holds still for a visitor
// who asked for less motion.
export function LitLogo({ size = 48 }: { size?: number }) {
  const id = useId().replace(/[^\w-]/g, '');
  return (
    <svg className="logo-lit" width={size} height={size} viewBox="84 62 858 858" aria-hidden="true">
      <defs>
        <radialGradient id={`${id}-aura`} cx="50%" cy="52%" r="50%">
          <stop offset="0%" style={{ stopColor: 'var(--led-glow)', stopOpacity: 0.96 }} />
          <stop offset="52%" style={{ stopColor: 'var(--led-glow)', stopOpacity: 0.38 }} />
          <stop offset="100%" style={{ stopColor: 'var(--led-glow)', stopOpacity: 0 }} />
        </radialGradient>
        <radialGradient id={`${id}-lit`} cx="50%" cy="62%" r="62%">
          <stop offset="0%" style={{ stopColor: 'var(--led-hot)' }} />
          <stop offset="56%" style={{ stopColor: 'var(--led-lit)' }} />
          <stop offset="100%" style={{ stopColor: 'var(--led-lit)' }} />
        </radialGradient>
      </defs>
      <g transform={`rotate(${MARK.turn} 500 514)`}>
        <circle className="led-aura" cx="500" cy="635" r="255" fill={`url(#${id}-aura)`} />
        {half}
        <g transform="matrix(-1 0 0 1 1000 0)">{half}</g>
        <path d={MARK.head} fill={INK} />
        <rect x={MARK.neck.x} y={MARK.neck.y} width={MARK.neck.width} height={MARK.neck.height} rx={MARK.neck.r} fill={INK} />
        <path d={MARK.body} fill="var(--led-off)" />
        <path className="led-on" d={MARK.body} fill={`url(#${id}-lit)`} />
        <path className="led-spec" d={MARK.shine} fill="none" stroke="#fff" strokeWidth="22" strokeLinecap="round" />
        {RAYS.map(([x1, y1, x2, y2]) => (
          <line key={x2} className="led-ray" x1={x1} y1={y1} x2={x2} y2={y2} pathLength="100" stroke="var(--led-ray)" strokeWidth="34" strokeLinecap="round" />
        ))}
      </g>
    </svg>
  );
}
