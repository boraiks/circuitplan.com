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

// A pointing hand: the fingertip at the origin, the finger up, the arm coming in from
// below and to the right.
export function PointingHand({ className }: { className?: string }) {
  return (
    <g className={className}>
      <g transform="rotate(-25 6 48)">
        <rect x={-8} y={44} width={28} height={SLEEVE} rx={4} {...glove} />
        <path d="M-8 55h28" {...glove} />
      </g>
      <rect x={-9} y={22} width={27} height={30} rx={11} {...glove} />
      <rect x={-16} y={30} width={8.5} height={19} rx={4.25} transform="rotate(-18 -12 40)" {...glove} />
      <rect x={3} y={25} width={15} height={8} rx={4} {...glove} />
      <rect x={4} y={32.5} width={14} height={8} rx={4} {...glove} />
      <rect x={5} y={40} width={12} height={8} rx={4} {...glove} />
      <rect x={-4.5} y={0} width={9} height={32} rx={4.5} {...glove} />
      <path d="M-4.5 14h9" {...crease} />
    </g>
  );
}
