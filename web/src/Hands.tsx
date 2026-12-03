// Hands as flat-pack manuals draw them: plain white gloves with a black outline and a
// sleeve that runs out of the picture. Every hand on the site is built from these same
// shapes, so the hands in the step pages and the one in the footer are the same hand.

export const glove = { fill: 'var(--card)', stroke: 'var(--ink)', strokeWidth: 2, strokeLinejoin: 'round' as const, strokeLinecap: 'round' as const };
const crease = { fill: 'none', stroke: 'var(--ink)', strokeWidth: 1.4, strokeLinecap: 'round' as const };

// Long enough to always leave the picture; the picture's edge crops it.
const SLEEVE = 400;

// A hand pinching something that lies along the x axis, gripped at the origin, with the
// arm coming in along +y. The held thing is drawn between the two layers: the palm and
// curled fingers behind it, the thumb and index finger in front.
export function PinchHandBack() {
  return (
    <>
      <rect x={-9} y={14} width={28} height={SLEEVE} rx={4} {...glove} />
      <path d="M-9 25h28" {...glove} />
      <rect x={-13} y={-1} width={34} height={26} rx={11} {...glove} />
      <rect x={-17} y={5} width={15} height={8} rx={4} {...glove} />
      <rect x={-15} y={12.5} width={13} height={8} rx={4} {...glove} />
    </>
  );
}

export function PinchHandFront() {
  return (
    <>
      <rect x={-7} y={-12.5} width={19} height={8.5} rx={4.25} {...glove} />
      <rect x={-19} y={-3.5} width={32} height={9} rx={4.5} {...glove} />
      <path d="M2 -3.5v9" {...crease} />
    </>
  );
}

// A pointing hand: the fingertip at the origin, the index finger up, the other three curled
// in beside it, the thumb on the left. The glove is one outline, and hand and arm lie on one
// line, tilted together so the arm comes in from below and to the right.
export function PointingHand({ className }: { className?: string }) {
  return (
    <g className={className}>
      <g transform="rotate(-24)">
        <rect x={-3} y={42} width={28} height={SLEEVE} rx={4} {...glove} />
        <path d="M-3 65h28" {...glove} />
        <path
          d="M-4.5 30V4.5a4.5 4.5 0 0 1 9 0V19.5a4 4 0 0 1 8 0V21a3.75 3.75 0 0 1 7.5 0V23.5a3.25 3.25 0 0 1 6.5 0V39C26.5 46 24.5 50 23.5 55H-1.5C-2.5 50 -4.5 46.5 -7.5 42.5L-14.5 33a4.2 4.2 0 0 1 6.5 -5.3Z"
          {...glove}
        />
        <path d="M4.5 19.5V27M12.5 21V27.5M20 23.5V28.5" {...crease} />
        <path d="M-4.5 14h9" {...crease} />
      </g>
    </g>
  );
}
