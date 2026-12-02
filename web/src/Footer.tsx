import { useEffect, useRef } from 'react';
import { PinchHandBack, PinchHandFront } from './Hands.tsx';
import { Logo } from './Logo.tsx';

// Who made it. The footer burns this name into the page with a soldering iron.
const BUILT_BY = 'boraiks';
export const SOURCE_URL = 'https://github.com/boraiks/circuitplan.com';

// The name as one hand-drawn stroke, the way a hand would write it in joined-up script:
// upright, baseline at y = 0, x-height 13, ascenders about 29. It is drawn for BUILT_BY
// above; a different name needs a new stroke. The dot of the i is a quick flick of the tip.
const NAME_STROKE =
  'M-3 -2C2 -8 7 -20 7 -26C7 -30 3 -30 2.5 -26C2 -20 2 -8 2 0' +
  'C2.5 -8 9 -13 12 -10C15 -7 12 0 7 0C5 0 5 -1.5 7 -2C10 -3 14 -8 18 -10' +
  'C19.5 -11 21 -13 23 -13C19 -13 17 -6 18.5 -2.5C20 0.5 25 0 26 -5C27 -10 25 -14 22.5 -12.5C25 -11.5 28 -12 31 -13' +
  'C31.5 -9 31.5 -4 31.5 0C31.6 -5 33 -11 37 -12.5C39 -13 40 -12 40.5 -11C41 -11 42 -11.5 44 -12' +
  'C45 -12.5 46 -12.5 47.5 -12C44 -14 40.5 -8 41.5 -3C42.5 0.5 47 0 48 -5L48.6 -12.5C48.4 -8 48 -2 50 -0.5C52 0.5 54 -4 55.5 -10' +
  'C56 -12 56.5 -13 56.5 -12C56.4 -8 56 -2 58 -0.5C60 0.5 62 -5 63 -11' +
  'C64 -18 66.5 -26 65.5 -28.5C64.5 -31 61.5 -28 61.5 -22C61.5 -15 61 -6 61 0C61.3 -5 63.5 -11 67 -12C69.5 -12.5 70 -9.5 67 -7.5' +
  'C65.5 -6.5 64 -6.5 63.5 -6.5C66 -6 67.5 -1 70.5 -0.5C72.5 -0.2 74 -5 75.5 -11' +
  'C76 -12 76.5 -13.5 77 -13C78.5 -10 81.5 -6.5 80 -2.5C79 0.3 75 0.3 74 -1.5C76 -0.5 80 -0.5 84 -2.5';
const DOT_STROKE = 'M54.8 -17.6q1.9 -0.5 3.6 -2';

// Where the writing sits in the drawing: scaled up, slanted like handwriting.
const SCALE = 2.1;
const ORIGIN = { x: 14, y: 138 };
const SLANT = Math.tan((-12 * Math.PI) / 180);
const NAME_TRANSFORM = `translate(${ORIGIN.x} ${ORIGIN.y}) scale(${SCALE}) skewX(-12)`;
// Where the iron waits, lifted off the page, before and after writing.
const REST = { x: 214, y: 106 };
const SPEED = 0.13; // stroke units per millisecond while burning
const EMBER = 9; // length of the still-glowing line right behind the tip
const FADE_LEAD = 500; // on a replay, how long the old name fades before the iron moves

const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

// One burned line is three strokes: a soft singe around it, the charred line with ragged
// edges, and a dark core.
function Burn({ d }: { d: string }) {
  return (
    <>
      <path d={d} className="burn-singe" filter="url(#burn-blur)" />
      <path d={d} className="burn-char" filter="url(#burn-rough)" />
      <path d={d} className="burn-core" filter="url(#burn-rough)" />
    </>
  );
}

// The same gloved hand as on the step pages holds the iron like a pen. Everything is
// drawn along the iron (+x, tip at the origin) and tilted as one piece:
// the arm comes in at right angles to the iron, from the bottom right of the picture.
function HandWithIron() {
  const edge = { stroke: 'var(--ink)', strokeLinejoin: 'round' as const, strokeLinecap: 'round' as const };
  return (
    <g transform="rotate(-55)">
      {/* The cord leaves the grip and drops out of the picture beside the arm. */}
      <path d="M86 0C100 0 106 10 104 26S98 140 104 320" fill="none" stroke="#2b2d30" strokeWidth={3} strokeLinecap="round" />
      <g transform="translate(50 0)">
        <PinchHandBack />
      </g>
      {/* The iron: strain relief, grip, collar, heated shaft, tip. */}
      <path d="M76 -3.8h5l6 1.6v4.4l-6 1.6h-5z" fill="#2b2d30" {...edge} strokeWidth={1.6} />
      <rect x={32} y={-5.5} width={44} height={11} rx={5.5} fill="#2b2d30" {...edge} strokeWidth={2} />
      <rect x={68} y={-4.5} width={4} height={9} fill="var(--accent)" />
      <rect x={26} y={-3.8} width={6} height={7.6} rx={1.2} fill="#9aa0a6" {...edge} strokeWidth={1.6} />
      <rect x={8} y={-2} width={18} height={4} fill="#d5d9dd" {...edge} strokeWidth={1.4} />
      <rect x={8.6} y={-1.3} width={7} height={2.6} fill="#b9a27a" opacity={0.65} />
      <path d="M0.8 -0.7Q0 0 0.8 0.7L8 2V-2Z" fill="#8d939a" {...edge} strokeWidth={1.4} />
      <g transform="translate(50 0)">
        <PinchHandFront />
      </g>
    </g>
  );
}

// The iron writes the name into the page: it moves over, touches down, burns the name in
// one stroke, dots the i and lifts off, smoke curling from the tip. It plays when the
// footer comes into view and again on hover. With reduced motion the name is simply
// there, already burned in.
function BurnedName() {
  const svg = useRef<SVGSVGElement>(null);
  const iron = useRef<SVGGElement>(null);
  const name = useRef<SVGGElement>(null);
  const dot = useRef<SVGGElement>(null);
  const ember = useRef<SVGPathElement>(null);

  useEffect(() => {
    const el = svg.current;
    if (!el || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const namePaths = [...name.current!.querySelectorAll('path')];
    const dotPaths = [...dot.current!.querySelectorAll('path')];
    const glow = ember.current!;
    const length = namePaths[0].getTotalLength();
    const dotLength = dotPaths[0].getTotalLength();

    const toPage = (p: DOMPoint) => ({ x: ORIGIN.x + SCALE * (p.x + SLANT * p.y), y: ORIGIN.y + SCALE * p.y });
    const nameAt = (d: number) => toPage(namePaths[0].getPointAtLength(d));
    const dotAt = (d: number) => toPage(dotPaths[0].getPointAtLength(d));
    // A dash of length zero still draws its round cap as a dot, so nothing burned yet
    // means hidden, not a zero dash.
    const burnTo = (paths: SVGPathElement[], d: number, total: number) => {
      for (const p of paths) {
        p.style.visibility = d > 0 ? 'visible' : 'hidden';
        p.style.strokeDasharray = `${d} ${total + 1}`;
      }
    };
    const glowAt = (d: number, opacity: number) => {
      const lit = Math.min(EMBER, d);
      glow.style.visibility = lit > 0 && opacity > 0 ? 'visible' : 'hidden';
      glow.style.strokeDasharray = `${lit} ${length + EMBER + 1}`;
      glow.style.strokeDashoffset = String(lit - d);
      glow.style.opacity = String(opacity);
    };
    const holdIron = (x: number, y: number, touching: boolean) => {
      iron.current!.setAttribute('transform', `translate(${x.toFixed(2)} ${y.toFixed(2)})`);
      el.classList.toggle('touching', touching);
    };
    // Move through the air in a low arc.
    const travel = (from: { x: number; y: number }, to: { x: number; y: number }, t: number, lift: number) => {
      const k = ease(t);
      holdIron(from.x + (to.x - from.x) * k, from.y + (to.y - from.y) * k - lift * Math.sin(Math.PI * k), false);
    };

    const start = nameAt(0);
    const end = nameAt(length);
    const dotStart = dotAt(0);
    const toStart = 700;
    const writing = length / SPEED;
    const hop = 320;
    const dotting = 200;
    const toRest = 750;
    const t1 = toStart;
    const t2 = t1 + writing;
    const t3 = t2 + hop;
    const t4 = t3 + dotting;
    const t5 = t4 + toRest;

    let frame = 0;
    let busy = false;
    let cool = 0;
    let burned = false;

    const clearBurn = () => {
      burnTo(namePaths, 0, length);
      burnTo(dotPaths, 0, dotLength);
    };
    const fadeBurn = (opacity: number) => {
      name.current!.style.opacity = String(opacity);
      dot.current!.style.opacity = String(opacity);
    };

    const play = () => {
      if (busy) return;
      busy = true;
      window.clearTimeout(cool);
      // A name left from an earlier run does not vanish: it fades away slowly while the
      // iron waits a moment and comes over, and the new one is burned in from nothing.
      let fading = burned;
      const lead = fading ? FADE_LEAD : 0;
      glowAt(0, 0);
      el.classList.add('burning');
      const began = performance.now();
      const tick = (now: number) => {
        const t = now - began - lead;
        if (fading && t < t1) fadeBurn(1 - ease((t + lead) / (lead + toStart)));
        if (t < 0) {
          holdIron(REST.x, REST.y, false);
        } else if (t < t1) {
          travel(REST, start, t / toStart, 22);
        } else if (t < t2) {
          if (fading) {
            clearBurn();
            fadeBurn(1);
            fading = false;
          }
          const d = Math.min(length, (t - t1) * SPEED);
          const p = nameAt(d);
          burnTo(namePaths, d, length);
          glowAt(d, 1);
          holdIron(p.x, p.y, true);
        } else if (t < t3) {
          burnTo(namePaths, length, length);
          glowAt(length, 1 - (t - t2) / (t5 - t2));
          travel(end, dotStart, (t - t2) / hop, 10);
        } else if (t < t4) {
          const d = Math.min(dotLength, ((t - t3) / dotting) * dotLength);
          const p = dotAt(d);
          burnTo(dotPaths, d, dotLength);
          glowAt(length, 1 - (t - t2) / (t5 - t2));
          holdIron(p.x, p.y, true);
        } else if (t < t5) {
          burnTo(dotPaths, dotLength, dotLength);
          glowAt(length, 1 - (t - t2) / (t5 - t2));
          travel(dotAt(dotLength), REST, (t - t4) / toRest, 8);
        } else {
          glowAt(length, 0);
          holdIron(REST.x, REST.y, false);
          burned = true;
          busy = false;
          // The tip stays hot for a while; the smoke thins out after it is set down.
          cool = window.setTimeout(() => el.classList.remove('burning'), 2500);
          return;
        }
        frame = requestAnimationFrame(tick);
      };
      frame = requestAnimationFrame(tick);
    };

    clearBurn();
    glowAt(0, 0);
    holdIron(REST.x, REST.y, false);
    const io = new IntersectionObserver(([e]) => e.isIntersecting && play(), { threshold: 0.6 });
    io.observe(el);
    el.addEventListener('pointerenter', play);
    return () => {
      io.disconnect();
      el.removeEventListener('pointerenter', play);
      cancelAnimationFrame(frame);
      window.clearTimeout(cool);
    };
  }, []);

  return (
    <svg ref={svg} viewBox="0 0 300 170" className="burn-art" role="img" aria-label={BUILT_BY}>
      <defs>
        <filter id="burn-rough" x="-5%" y="-20%" width="110%" height="140%">
          <feTurbulence type="fractalNoise" baseFrequency="1.6" numOctaves={2} seed={3} />
          <feDisplacementMap in="SourceGraphic" scale={0.9} />
        </filter>
        <filter id="burn-blur" x="-5%" y="-20%" width="110%" height="140%">
          <feGaussianBlur stdDeviation={0.7} />
        </filter>
        <filter id="burn-glow" x="-10%" y="-30%" width="120%" height="160%">
          <feGaussianBlur stdDeviation={0.6} />
        </filter>
      </defs>
      <g transform={NAME_TRANSFORM}>
        <g ref={name}>
          <Burn d={NAME_STROKE} />
        </g>
        <g ref={dot}>
          <Burn d={DOT_STROKE} />
        </g>
        <path ref={ember} d={NAME_STROKE} className="burn-ember" filter="url(#burn-glow)" />
      </g>
      <g ref={iron} transform={`translate(${REST.x} ${REST.y})`}>
        <g className="burn-smoke" fill="none" stroke="#b4b8bd" strokeWidth={1.6} strokeLinecap="round">
          <path d="M-2 -6c-5-6 4-10-1-16s4-10-1-15" />
          <path d="M-7 -4c-4-5 3-8-1-13s3-8-1-12" />
        </g>
        <circle className="burn-hot" r={5} fill="#ff8a3d" />
        <HandWithIron />
      </g>
    </svg>
  );
}

export function Footer({ onExample }: { onExample: () => void }) {
  return (
    <footer className="site-footer">
      <div className="foot-card">
        <div className="foot-top">
          <div className="foot-brand">
            <div className="brand">
              <Logo size={34} />
              <span className="wordmark">CircuitPlan</span>
            </div>
            <p>Breadboard guides that never guess a pin. Snap your lab schematic, check it, build it step by step. Free and open source.</p>
          </div>
          <nav className="foot-cols" aria-label="Footer">
            <div>
              <div className="foot-h">Build</div>
              <button onClick={onExample}>Try the example</button>
              <a href="#how">How it works</a>
            </div>
            <div>
              <div className="foot-h">Project</div>
              <a href={SOURCE_URL} target="_blank" rel="noreferrer">
                Source code ↗
              </a>
              <a href={`${SOURCE_URL}/blob/main/catalog`} target="_blank" rel="noreferrer">
                Verified parts ↗
              </a>
              <span className="foot-muted">MIT license</span>
            </div>
          </nav>
        </div>
        <div className="foot-bottom">
          <div className="built">Built by</div>
          <BurnedName />
        </div>
      </div>
      <p className="foot-note">
        CircuitPlan is an independent, open source project. Part numbers, datasheets and trademarks belong to their manufacturers.
      </p>
    </footer>
  );
}
