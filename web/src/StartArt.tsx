import { PinchHandBack, PinchHandFront, PointingHand } from './Hands.tsx';

// Line drawings for the start screen, in the manner of a flat-pack manual: black outlines,
// white fills, chunky arrows, no words. Colour only where it means something (a red LED,
// resistor bands, the green "this is where it goes" rings).

const ink = { fill: 'none', stroke: 'var(--ink)', strokeWidth: 2.4, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
const thin = { ...ink, strokeWidth: 1.6 };
const paper = { ...ink, fill: 'var(--card)' };

// A chunky manual-style arrow along a path, with a solid head at the end.
function Arrow({ d, head }: { d: string; head: [number, number, number] }) {
  const [x, y, angle] = head;
  return (
    <g>
      <path d={d} {...ink} strokeWidth={3.2} />
      <path d="M0 0L-13 -8L-13 8Z" transform={`translate(${x} ${y}) rotate(${angle})`} fill="var(--ink)" />
    </g>
  );
}

// An oblique breadboard: top face, front edge, a few rows of holes.
function Board({ x, y, w, d, rows = 4 }: { x: number; y: number; w: number; d: number; rows?: number }) {
  const skew = d * 0.45;
  const top = `M${x} ${y}H${x + w}L${x + w + skew} ${y - d}H${x + skew}Z`;
  const lines = Array.from({ length: rows }, (_, i) => {
    const t = (i + 1) / (rows + 1);
    const yy = y - d * t;
    const xx = x + skew * t;
    return <path key={i} d={`M${xx + 8} ${yy}H${xx + w - 8}`} stroke="var(--ink)" strokeWidth={2.2} strokeLinecap="round" strokeDasharray="0.1 6.4" />;
  });
  return (
    <g>
      <path d={`M${x} ${y}V${y + 9}H${x + w}V${y}`} {...paper} />
      <path d={`M${x + w} ${y + 9}L${x + w + skew} ${y - d + 9}V${y - d}`} {...paper} />
      <path d={top} {...paper} />
      <path d={`M${x + 6} ${y - 3}H${x + w - 6}`} stroke="#d93b3b" strokeWidth={1.4} />
      <path d={`M${x + skew + 2} ${y - d + 3}H${x + skew + w - 6}`} stroke="#2f6fd6" strokeWidth={1.4} />
      {lines}
    </g>
  );
}

function Resistor({ x, y, len = 34 }: { x: number; y: number; len?: number }) {
  return (
    <g>
      <rect x={x} y={y - 5} width={len} height={10} rx={5} {...paper} fill="#efe0bd" />
      <rect x={x + 7} y={y - 5} width={3} height={10} fill="#e0a419" />
      <rect x={x + 13} y={y - 5} width={3} height={10} fill="#8a4fc9" />
      <rect x={x + 19} y={y - 5} width={3} height={10} fill="#f28c28" />
      <rect x={x + len - 8} y={y - 5} width={2.5} height={10} fill="#c9a43a" />
    </g>
  );
}

function Led({ x, y, s = 1 }: { x: number; y: number; s?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <path d="M-4 0V14M4 0V10" {...thin} />
      <path d="M-9 0V-12a9 9 0 0 1 18 0V0Z" {...ink} fill="#e0302a" />
      <path d="M-11 0H11" {...ink} />
    </g>
  );
}

function Chip({ x, y, w = 40 }: { x: number; y: number; w?: number }) {
  return (
    <g>
      {Array.from({ length: 4 }, (_, i) => (
        <path key={i} d={`M${x + 6 + i * ((w - 12) / 3)} ${y + 12}v5`} {...thin} />
      ))}
      <rect x={x} y={y} width={w} height={13} rx={2} fill="#2b2d30" stroke="var(--ink)" strokeWidth={2} />
      <path d={`M${x} ${y + 3}a3.5 3.5 0 0 1 0 7`} fill="var(--card)" />
    </g>
  );
}

// A sheet of paper with a hand-drawn-looking schematic on it.
function Sheet({ x, y, w, h, tilt = 0 }: { x: number; y: number; w: number; h: number; tilt?: number }) {
  const cx = x + w / 2;
  const cy = y + h / 2;
  const sx = w / 160;
  const sy = h / 160;
  return (
    <g transform={`rotate(${tilt} ${cx} ${cy})`}>
      <rect x={x} y={y} width={w} height={h} rx={4} {...paper} />
      <g transform={`translate(${x} ${y}) scale(${sx} ${sy})`} {...thin} strokeWidth={2}>
        <path d="M24 40H58l4-7 7 14 7-14 7 14 7-14 4 7H136V70" />
        <rect x={112} y={70} width={40} height={36} rx={2} />
        <path d="M24 40V82M12 82H36M12 90H36M24 90V128M14 128H34M18 134H30M22 140h4" />
        <path d="M132 106V128M120 128H144" />
      </g>
    </g>
  );
}

function Phone({ x, y, tilt = 0, children }: { x: number; y: number; tilt?: number; children?: React.ReactNode }) {
  return (
    <g transform={`rotate(${tilt} ${x + 30} ${y + 55})`}>
      <rect x={x} y={y} width={60} height={110} rx={11} {...paper} />
      <rect x={x + 6} y={y + 12} width={48} height={86} rx={5} fill="var(--bg)" stroke="var(--ink)" strokeWidth={1.4} />
      <circle cx={x + 30} cy={y + 6} r={1.8} fill="var(--ink)" />
      {children}
    </g>
  );
}

// The three step pages are tiny storyboards that loop: a photo is taken, a value is
// corrected by tapping and typing, a part goes in. All motion is CSS and stops for
// viewers who prefer less motion.

function CheckBadge({ x, y, r = 11, className }: { x: number; y: number; r?: number; className?: string }) {
  return (
    <g className={className}>
      <circle cx={x} cy={y} r={r} fill="var(--accent)" />
      <path d={`M${x - r * 0.45} ${y}l${r * 0.33} ${r * 0.33} ${r * 0.6} -${r * 0.66}`} fill="none" stroke="var(--on-accent)" strokeWidth={r * 0.22} strokeLinecap="round" strokeLinejoin="round" />
    </g>
  );
}

export function SnapArt() {
  return (
    <svg viewBox="0 0 220 150" className="art snap" role="img" aria-label="Two hands hold a phone over the schematic, line it up and take the photo">
      <g transform="translate(18 82) skewX(-24)">
        <rect x={40} y={0} width={130} height={56} rx={3} {...paper} />
        <path d="M54 16H82l3-5 5 10 5-10 5 10 3-5H150V38M54 16V42M48 42H60" {...thin} />
      </g>
      <g className="snap-rig">
        {/* Both hands pinch the short sides of the phone: palms behind, thumbs in front. */}
        <g transform="translate(62 44) rotate(70) scale(0.85)">
          <PinchHandBack />
        </g>
        <g transform="translate(158 44) scale(-1 1) rotate(70) scale(0.85)">
          <PinchHandBack />
        </g>
        {/* The phone, sideways, screen towards us showing the live view. */}
        <rect x={64} y={18} width={92} height={54} rx={9} {...paper} />
        <rect x={72} y={24} width={76} height={42} rx={4} fill="var(--bg)" stroke="var(--ink)" strokeWidth={1.4} />
        <path d="M84 40H96l2-4 3 8 3-8 3 8 2-4H124V52M84 40V56" {...thin} opacity={0.55} />
        <path className="snap-brackets" d="M80 30h-4v4M140 30h4v4M80 60h-4v-4M140 60h4v-4" {...ink} />
        <rect className="snap-shutter" x={72} y={24} width={76} height={42} rx={4} fill="#16191d" />
        <g className="snap-photo">
          <rect x={72} y={24} width={76} height={42} rx={4} fill="var(--card)" stroke="var(--ink)" strokeWidth={1.4} />
          <path d="M84 40H96l2-4 3 8 3-8 3 8 2-4H124V52M84 40V56M80 56H88" {...thin} />
        </g>
        <g transform="translate(62 44) rotate(70) scale(0.85)">
          <PinchHandFront />
        </g>
        <g transform="translate(158 44) scale(-1 1) rotate(70) scale(0.85)">
          <PinchHandFront />
        </g>
        <CheckBadge className="snap-ok" x={142} y={60} r={8} />
        <g className="snap-burst">
          <circle cx={110} cy={12} r={6} fill="#fff8d6" stroke="var(--ink)" strokeWidth={1.6} />
          <path d="M110 -2v6M110 20v6M96 12h6M118 12h6M100 2l4 4M120 2l-4 4" {...ink} strokeWidth={2} />
        </g>
      </g>
      <rect className="snap-glow" x={0} y={0} width={220} height={150} fill="var(--flash)" />
    </svg>
  );
}

export function CheckArt() {
  return (
    <svg viewBox="0 0 220 150" className="art check" role="img" aria-label="Tap a value on the schematic, type the right one and press Enter">
      <rect x={30} y={14} width={160} height={118} rx={12} {...paper} />
      <path d="M50 60H76l3-6 5 12 5-12 5 12 5-12 3 6H124V88M50 60V104M42 104H58M42 110H58" {...thin} />
      <rect x={110} y={88} width={36} height={28} rx={2} {...thin} />
      <text x={92} y={46} textAnchor="middle" className="art-mono ck-old">
        47k
      </text>
      <text x={92} y={46} textAnchor="middle" className="art-mono ck-new">
        68k
      </text>
      <circle className="ck-ripple" cx={92} cy={42} r={12} fill="none" stroke="var(--accent)" strokeWidth={2} />
      <g className="ck-pop">
        <rect x={60} y={50} width={64} height={22} rx={6} fill="var(--card)" stroke="var(--accent)" strokeWidth={2} />
        <clipPath id="ck-box">
          <rect x={61} y={51} width={62} height={20} />
        </clipPath>
        {/* The old value is selected, then the new one rolls in over it in one go. */}
        <g clipPath="url(#ck-box)">
          <rect className="ck-sel" x={67} y={53.5} width={30} height={15} rx={3} fill="var(--accent)" opacity={0.22} />
          <text x={70} y={65} className="art-type ck-from">
            47k
          </text>
          <text x={70} y={65} className="art-type ck-to">
            68k
          </text>
          <g className="ck-ready">
            <rect className="ck-caret" x={98} y={55} width={1.6} height={12} fill="var(--ink)" />
          </g>
        </g>
      </g>
      <g className="ck-key">
        <rect x={150} y={102} width={30} height={22} rx={5} fill="var(--card)" stroke="var(--ink)" strokeWidth={2} />
        <path d="M172 108v6h-12m4 -4l-4 4 4 4" fill="none" stroke="var(--ink)" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
      </g>
      <circle className="ck-ripple2" cx={165} cy={113} r={12} fill="none" stroke="var(--accent)" strokeWidth={2} />
      <CheckBadge className="ck-ok" x={116} y={36} r={9} />
      <PointingHand className="ck-finger" />
    </svg>
  );
}

export function BuildArt() {
  return (
    <svg viewBox="0 0 220 150" className="art build" role="img" aria-label="A hand puts a resistor into the holes marked by green rings, and the LED lights up">
      <Board x={20} y={132} w={160} d={50} rows={4} />
      <ellipse className="bd-ring" cx={78} cy={107} rx={7} ry={4} fill="none" stroke="var(--accent)" strokeWidth={2.6} />
      <ellipse className="bd-ring" cx={118} cy={107} rx={7} ry={4} fill="none" stroke="var(--accent)" strokeWidth={2.6} />
      <g className="bd-led">
        <Led x={152} y={104} s={0.8} />
        <circle className="bd-led-on" cx={152} cy={93} r={16} fill="#ff4a3d" />
      </g>
      <g className="bd-res">
        <path d="M78 104V86M118 104V86" {...thin} />
        {/* The hand pinches the resistor from above, presses it in and lets go. */}
        <g className="bd-hand">
          <g transform="translate(110 82) rotate(180) scale(0.85)">
            <PinchHandBack />
          </g>
        </g>
        <Resistor x={70} y={82} len={56} />
        <g className="bd-hand">
          <g transform="translate(110 82) rotate(180) scale(0.85)">
            <PinchHandFront />
          </g>
        </g>
      </g>
      <g className="bd-spark" {...ink} strokeWidth={2.2}>
        <path d="M66 96l-7 -5M64 106h-8M130 96l7 -5M132 106h8" />
      </g>
      <CheckBadge className="bd-ok" x={98} y={58} r={10} />
    </svg>
  );
}
