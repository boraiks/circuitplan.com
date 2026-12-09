// The mark: a firefly with an LED for a body and circuit traces for antennae. One half is drawn,
// the other is its mirror image. Its shapes are in mark.ts, which also draws it into pictures.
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
