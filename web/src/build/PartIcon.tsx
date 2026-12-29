// Small line drawings of parts, in the spirit of a flat-pack manual: outline first,
// colour only where it carries meaning (resistor bands, LED colour, wire colour, rails).

import { thingBox } from '../../../core/src/module-board.ts';
import type { KitItem } from '../../../core/src/steps.ts';
import { holderEntry } from '../../../core/src/table.ts';
import { BATTERY, BOARD_FACE, TONE, toneOf } from '../scene/module-colours.ts';

const BAND: Record<string, string> = {
  black: '#1b1b1b', brown: '#7a4a1e', red: '#d22f27', orange: '#f28c28', yellow: '#f5d327', green: '#3c9a3c',
  blue: '#2f63c9', violet: '#8a4fc9', grey: '#8c8c8c', white: '#f2f2f2', gold: '#c9a43a', silver: '#c0c0c0',
};
const WIRE: Record<string, string> = { red: '#d93b3b', black: 'var(--wire-black)', blue: '#2f6fd6', other: '#1d9e75' };
const LED: Record<string, string> = { red: '#e0302a', green: '#3c9a3c', yellow: '#f0c419', blue: '#2f63c9', white: '#f4f4f0' };

// What the 3D model of a battery is, by the voltage it is listed with.
function holderOf(label = ''): { count: number; block: boolean } {
  const value = /[\d.]+ V\b/.exec(label)?.[0];
  const [holder] = holderEntry({ ref: 'BT1', kind: 'battery', value }).package.board!.holds!;
  return { count: holder.count!, block: holder.block ?? false };
}

// `tint`: the colour of a wire that can have any, as the board shows it.
export function PartIcon({ item, size = 56, tint }: { item: Pick<KitItem, 'kind' | 'bands' | 'colour' | 'pack' | 'board'> & { label?: string }; size?: number; tint?: string }) {
  const s = { fill: 'none', stroke: 'var(--text)', strokeWidth: 1.6, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  const body = (() => {
    switch (item.kind) {
      case 'board':
        return (
          <>
            {/* White in either theme, like the real board and the one in 3D. */}
            <rect x={4} y={8} width={56} height={28} rx={2} {...s} fill="var(--board-face)" stroke="var(--board-edge)" />
            <path d="M7 12H57" stroke="#d93b3b" strokeWidth={1.2} />
            <path d="M7 32H57" stroke="#2f6fd6" strokeWidth={1.2} />
            {[16, 20, 24, 28].map((y) => (
              <path key={y} d={`M10 ${y}H54`} stroke="var(--board-hole)" strokeWidth={1.4} strokeDasharray="1.4 2.6" />
            ))}
          </>
        );
      case 'supply':
        return (
          <>
            <rect x={10} y={8} width={44} height={28} rx={3} {...s} fill="var(--card)" />
            <rect x={16} y={13} width={20} height={9} rx={1} {...s} />
            <circle cx={22} cy={29} r={2.6} fill="#d93b3b" stroke="none" />
            <circle cx={32} cy={29} r={2.6} fill="var(--wire-black)" stroke="var(--rim)" />
            <circle cx={46} cy={20} r={4} {...s} />
          </>
        );
      case 'ic':
        return (
          <>
            {[18, 26, 34, 42].map((x) => (
              <path key={x} d={`M${x} 10V5M${x} 34V39`} {...s} />
            ))}
            <rect x={12} y={10} width={36} height={24} rx={1.5} {...s} fill="var(--chip)" stroke="var(--chip-edge)" />
            <path d="M12 18a4 4 0 0 1 0 8" fill="var(--card)" stroke="none" />
            <circle cx={17} cy={30} r={1.3} fill="#9aa0a6" />
          </>
        );
      case 'controller':
        // An ESP32 board: black, its silver module at the end away from the USB socket; the
        // DevKitC's antenna sticks out past the board.
        if (item.pack === 'DEVKITC' || item.pack === 'DEVKIT-V1') {
          const out = item.pack === 'DEVKITC';
          return (
            <>
              <rect x={7} y={9} width={out ? 44 : 50} height={26} rx={1.5} fill="#1d1f22" />
              {[11, 16, 21, 26, 31, 36, 41, 46].map((x) => (
                <g key={x} fill="#c9ccd0">
                  <circle cx={x} cy={12.5} r={1.4} />
                  <circle cx={x} cy={31.5} r={1.4} />
                </g>
              ))}
              {out && <rect x={46} y={16} width={12} height={12} rx={1} fill="#1d1f22" />}
              <rect x={out ? 34 : 35} y={16} width={17} height={12} rx={1} fill="#c4c8cc" />
              <rect x={3} y={18} width={7} height={8} rx={1} fill="#c4c8cc" />
            </>
          );
        }
        // A Raspberry Pi Pico: green, gold pads along both long edges, its chip square, the BOOTSEL
        // button white, and the micro USB socket past the right end. It and the Nano below are turned
        // half round: in the breadboard their USB socket is on the left.
        if (item.pack === 'PICO') {
          return (
            <g transform="rotate(180 30 22)">
              <rect x={4} y={9} width={50} height={26} rx={1} fill="#106b3a" />
              {[7, 12, 17, 22, 27, 32, 37, 42, 47, 52].map((x) => (
                <g key={x} fill="#e0c278">
                  <rect x={x - 1.5} y={9} width={3} height={4.5} />
                  <rect x={x - 1.5} y={30.5} width={3} height={4.5} />
                </g>
              ))}
              <rect x={20} y={16} width={12} height={12} rx={0.8} fill="var(--chip)" />
              <rect x={38} y={16.5} width={5} height={6} rx={0.8} fill="#eceae4" />
              <rect x={49} y={17.5} width={10} height={9} rx={1} fill="#c4c8cc" />
            </g>
          );
        }
        return (
          <g transform="rotate(180 30 22)">
            <rect x={4} y={8} width={52} height={28} rx={1.5} {...s} fill="#1d5f8a" stroke="#1d5f8a" />
            {[9, 15, 21, 27, 33, 39, 45].map((x) => (
              <g key={x} fill="#e0c278">
                <circle cx={x} cy={12.5} r={1.6} />
                <circle cx={x} cy={31.5} r={1.6} />
              </g>
            ))}
            <rect x={23} y={17} width={10} height={10} fill="var(--chip)" transform="rotate(45 28 22)" />
            <rect x={50} y={17} width={10} height={10} rx={1} fill="#c4c8cc" />
          </g>
        );
      case 'module': {
        // Its board from above, pins at the bottom, with what stands on it, as big as they are beside
        // each other.
        const { across, deep, pins, holds = [], print = [], bare, header } = item.board ?? { across: 40, deep: 20, pins: 4, bare: undefined, header: undefined };
        const blocks = holds.flatMap((t) => t.pins ?? []).length;
        // A part with wires of its own has those; a board only the pins of its header.
        const count = header === 'none' && !bare ? 0 : pins - blocks;
        const k = Math.min(56 / across, 32 / deep);
        const [x0, y0] = [32 - (across * k) / 2, 3 + (32 - deep * k) / 2];
        return (
          <>
            {Array.from({ length: count }, (_, i) => 4 * i - 2 * (count - 1)).map((x) => (
              <path key={x} d={`M${32 + x} ${y0 + deep * k}v6`} stroke={bare ? '#8d939a' : '#c9a85a'} strokeWidth={1.8} />
            ))}
            {!bare && <rect x={x0} y={y0} width={across * k} height={deep * k} rx={1.5} fill={BOARD_FACE[item.board?.colour ?? 'blue'].top} />}
            {print.map((p, i) => p.draw === 'strips' && (
              <path key={i} d={Array.from({ length: Math.min(p.count, 5) }, (_, n, of = Math.min(p.count, 5)) => `M${x0 + (p.x + (p.across * (n + 0.5)) / of - p.across / 2) * k} ${y0 + (p.y - p.deep / 2) * k}v${p.deep * k}`).join('')} stroke={TONE.metal} strokeWidth={(p.across * k) / Math.min(p.count, 5) / 2} />
            ))}
            {print.map((p, i) => p.draw === 'coil' && (
              <rect key={i} x={x0 + (p.x - p.across / 2) * k} y={y0 + (p.y - p.deep / 2) * k} width={p.across * k} height={p.deep * k} rx={1.5} fill="none" stroke={BOARD_FACE[item.board?.colour ?? 'blue'].edge} strokeWidth={1.6} />
            ))}
            {holds.filter((t) => !t.under && t.shape !== 'smd').map((t, i) => {
              const b = thingBox(t);
              const [x, y, wide, high] = [x0 + b.x0 * k, y0 + b.y0 * k, (b.x1 - b.x0) * k, (b.y1 - b.y0) * k];
              const fill = TONE[toneOf(t)];
              if (t.shape === 'can' || t.shape === 'mic') {
                return (
                  <g key={i}>
                    <circle cx={x + wide / 2} cy={y + wide / 2} r={wide / 2} fill={fill} />
                    <circle cx={x + wide / 2} cy={y + wide / 2} r={wide * 0.4} fill="#2b2d30" />
                  </g>
                );
              }
              if (t.shape === 'gearmotor') {
                // Its shaft across the gearbox, and the motor at the end its wires are at.
                const mid = x + wide / 2;
                return (
                  <g key={i}>
                    <rect x={x} y={y + high * 0.11} width={wide} height={high * 0.06} fill={TONE.white} stroke="var(--rim)" strokeWidth={0.4} />
                    <rect x={mid - wide * 0.24} y={y + high * 0.5} width={wide * 0.48} height={high * 0.5} rx={1} fill={TONE.metal} />
                    <rect x={mid - wide * 0.3} y={y} width={wide * 0.6} height={high * 0.6} rx={1.5} fill={fill} />
                  </g>
                );
              }
              if (t.shape === 'servo') {
                // Its ears at both ends, and the horn along its body, over the far one.
                return (
                  <g key={i}>
                    <rect x={x + wide * 0.05} y={y} width={wide * 0.9} height={high} rx={0.8} fill={fill} opacity={0.75} />
                    <rect x={x} y={y + high * 0.15} width={wide} height={high * 0.7} rx={1} fill={fill} />
                    <path d={`M${x + wide / 2} ${y + high * 0.06}V${y + high * 0.6}`} stroke={TONE.white} strokeWidth={wide * 0.2} strokeLinecap="round" />
                  </g>
                );
              }
              if (t.shape === 'stepper') {
                return (
                  <g key={i}>
                    <circle cx={x + wide / 2} cy={y + high / 2} r={wide / 2} fill={fill} />
                    <circle cx={x + wide / 2} cy={y + high * 0.24} r={wide * 0.1} fill={TONE.brass} />
                    <rect x={x + wide * 0.25} y={y + high * 0.84} width={wide * 0.5} height={high * 0.18} fill={TONE.blue} />
                  </g>
                );
              }
              if (t.shape === 'cell') {
                return (
                  <g key={i}>
                    <circle cx={x + wide / 2} cy={y + wide / 2} r={wide / 2} fill={TONE.dark} />
                    <circle cx={x + wide / 2} cy={y + wide / 2} r={wide * 0.42} fill={TONE.metal} />
                  </g>
                );
              }
              if (t.shape === 'lcd' || t.shape === 'glass' || t.shape === 'digits') {
                // Its window, or its digits as bars along the longer side.
                const along = high > wide;
                const [inX, inY] = t.shape === 'lcd' ? (along ? [0.16, 0.06] : [0.06, 0.16]) : [0.1, t.shape === 'glass' ? 0.24 : 0.1];
                return (
                  <g key={i}>
                    <rect x={x} y={y} width={wide} height={high} rx={0.8} fill={fill} />
                    {t.shape !== 'digits' ? (
                      <rect x={x + wide * inX} y={y + high * inY} width={wide * (1 - 2 * inX)} height={high * (1 - 2 * inY)} fill={t.shape === 'lcd' ? '#2f5bc0' : '#39435e'} />
                    ) : (
                      Array.from({ length: t.count! }, (_, n) => (n + 0.5) / t.count!).map((n) => (
                        <rect key={n} x={along ? x + wide * 0.22 : x + wide * n - wide * 0.07} y={along ? y + high * n - high * 0.07 : y + high * 0.22} width={wide * (along ? 0.56 : 0.14)} height={high * (along ? 0.14 : 0.56)} fill="none" stroke="#e8473d" strokeWidth={0.9} />
                      ))
                    )}
                  </g>
                );
              }
              if (t.shape === 'buzzer') {
                return (
                  <g key={i}>
                    <circle cx={x + wide / 2} cy={y + wide / 2} r={wide / 2} fill={fill} stroke="#fff3" strokeWidth={0.6} />
                    <circle cx={x + wide / 2} cy={y + wide / 2} r={wide * 0.12} fill="#000" stroke="#fff5" strokeWidth={0.5} />
                  </g>
                );
              }
              if (t.shape === 'pixel') {
                return (
                  <g key={i}>
                    <rect x={x} y={y} width={wide} height={high} rx={0.6} fill={fill} stroke="#0003" strokeWidth={0.6} />
                    <circle cx={x + wide / 2} cy={y + high / 2} r={wide * 0.36} fill="#d9d6c4" stroke="#0004" strokeWidth={0.4} />
                  </g>
                );
              }
              if (t.shape === 'dots') {
                const dots = Array.from({ length: t.count! }, (_, n) => (n + 0.5) / t.count!);
                return (
                  <g key={i}>
                    <rect x={x} y={y} width={wide} height={high} rx={0.8} fill={fill} />
                    {dots.flatMap((u) => dots.map((v) => <circle key={`${u} ${v}`} cx={x + wide * u} cy={y + high * v} r={(wide / t.count!) * 0.36} fill="#e3ded7" />))}
                  </g>
                );
              }
              if (t.shape === 'grille') {
                return (
                  <g key={i}>
                    <rect x={x} y={y} width={wide} height={high} rx={1} fill={fill} stroke="#0003" strokeWidth={0.6} />
                    <path d={[0.18, 0.34, 0.5, 0.66, 0.82].map((n) => `M${x + wide * 0.15} ${y + high * n}h${wide * 0.7}`).join('')} stroke={TONE.dark} strokeWidth={high * 0.08} />
                  </g>
                );
              }
              const rx = ['post', 'shaft', 'dome', 'lens', 'lamp', 'cap', 'capacitor', 'led', 'crystal', 'mic', 'basket', 'tube', 'transistor', 'ldr', 'bead'].includes(t.shape) ? Math.min(wide, high) / 2 : 1;
              return <rect key={i} x={x} y={y} width={wide} height={high} rx={rx} fill={fill} stroke="#0003" strokeWidth={0.6} />;
            })}
          </>
        );
      }
      case 'usb':
        return (
          <>
            <path d="M6 22H26c6 0 6 8 12 8H46" {...s} />
            <rect x={44} y={25} width={12} height={10} rx={1.5} {...s} fill="#c4c8cc" />
            <rect x={2} y={18} width={8} height={8} rx={1.5} {...s} fill="#c4c8cc" />
          </>
        );
      case 'adapter':
        return (
          <>
            <rect x={12} y={3} width={40} height={38} rx={2} {...s} fill="#1f7a4d" stroke="#1f7a4d" />
            {[19, 27.7, 36.3, 45].map((x, i) => (
              <g key={x} fill="#e0c278">
                <circle cx={x} cy={8.5} r={2.2} />
                {i === 0 ? <rect x={x - 2.2} y={33.3} width={4.4} height={4.4} /> : <circle cx={x} cy={35.5} r={2.2} />}
              </g>
            ))}
            <path d="M26 13v3M30 13v3M34 13v3M38 13v3M26 28v3M30 28v3M34 28v3M38 28v3" stroke="#d9dde3" strokeWidth={1.6} />
            <rect x={22} y={15.5} width={20} height={13} rx={1} fill="var(--chip)" />
            <circle cx={25} cy={25.5} r={1.1} fill="#9aa0a6" />
          </>
        );
      case 'resistor': {
        const bands = item.bands ?? [];
        return (
          <>
            <path d="M4 22H16M48 22H60" {...s} />
            <path d="M16 16q0-3 4-3h5q2 2 7 2t7-2h5q4 0 4 3v12q0 3-4 3h-5q-2-2-7-2t-7 2h-5q-4 0-4-3z" {...s} fill="#efe0bd" />
            {bands.map((b, i) => (
              <rect key={i} x={i === 3 ? 41 : 21 + i * 5} y={i === 0 || i === 3 ? 13.5 : 15.5} width={2.6} height={i === 0 || i === 3 ? 17 : 13} fill={BAND[b]} />
            ))}
          </>
        );
      }
      case 'inductor':
        return (
          <>
            <path d="M4 22H17M47 22H60" {...s} />
            <rect x={17} y={14} width={30} height={16} rx={6} {...s} fill="#7cc4ba" />
            <path d="M24 14.5V29.5M30 14.5V29.5M36 14.5V29.5" stroke="var(--text)" strokeWidth={1.4} />
          </>
        );
      case 'photoresistor':
        return (
          <>
            <path d="M27 30L26 42M37 30L38 42" {...s} />
            <ellipse cx={32} cy={18} rx={15} ry={12.5} {...s} fill="#e6dcc0" />
            <path d="M22 11H39V15H25V19H39V23H25" fill="none" stroke="#c2452f" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          </>
        );
      case 'thermistor':
        return (
          <>
            <path d="M28 27L26 42M36 27L38 42" {...s} />
            <ellipse cx={32} cy={18} rx={10} ry={11} {...s} fill="#a3a8ac" />
            <circle cx={32} cy={11} r={3} fill="#2f63c9" />
          </>
        );
      case 'capacitor':
        return (
          <>
            <path d="M26 30L24 42M38 30L40 42" {...s} />
            <ellipse cx={32} cy={18} rx={13} ry={12} {...s} fill="#f0b45a" />
          </>
        );
      case 'capacitor-polarized':
        return (
          <>
            <path d="M27 36V43M37 36V40" {...s} />
            <rect x={21} y={4} width={22} height={32} rx={3} {...s} fill="#3a5a96" />
            <rect x={36} y={5} width={5} height={30} fill="#d9dde3" />
            <path d="M37 10h3M37 17h3M37 24h3M37 31h3" stroke="#3a5a96" strokeWidth={1.2} />
          </>
        );
      case 'led': {
        const c = LED[item.colour ?? 'red'] ?? LED.red;
        return (
          <>
            <path d="M27 30V43M37 30V39" {...s} />
            <path d="M22 30V16a10 10 0 0 1 20 0V30Z" {...s} fill={c} fillOpacity={0.85} />
            <path d="M20 30H44" {...s} />
          </>
        );
      }
      case 'photodiode':
      case 'phototransistor': {
        // A clear 5 mm lens. The short leg is on the flat side: the cathode, or the collector.
        const short = item.kind === 'photodiode' ? 'M27 30V43M37 30V39' : 'M27 30V39M37 30V43';
        return (
          <>
            <path d={short} {...s} />
            <path d="M22 30V16a10 10 0 0 1 20 0V30Z" {...s} fill="#dfe8ec" />
            <rect x={29} y={19} width={6} height={4} fill="#3a3d40" />
            <path d="M20 30H44" {...s} />
          </>
        );
      }
      case 'battery': {
        // In the colours of its 3D model (scene/robotics.ts): dark, gold at its plus end.
        const { count, block } = holderOf(item.label);
        // A 9 V battery: its two snaps on top, the small round one plus.
        if (block) {
          return (
            <>
              <rect x={24} y={5} width={6} height={5} rx={1.5} {...s} fill={TONE.metal} />
              <path d="M35 5H41L42.5 7.5L41 10H35L33.5 7.5Z" {...s} fill={TONE.metal} />
              <rect x={20} y={10} width={24} height={32} rx={2} fill={BATTERY.sleeve} />
              <path d="M20 20V12a2 2 0 0 1 2-2H42a2 2 0 0 1 2 2V20Z" fill={BATTERY.band} />
              <path d="M24.8 15.2H29.2M27 13V17.4M35.8 15.2H40.2" stroke={BATTERY.sleeve} strokeWidth={1.4} />
              <rect x={20} y={10} width={24} height={32} rx={2} {...s} />
            </>
          );
        }
        // An open holder from above, each cell the other way round from the one before it.
        const wide = count * 9.4 + 3;
        return (
          <>
            <rect x={32 - wide / 2} y={3} width={wide} height={38} rx={1.5} {...s} fill={BATTERY.holder} stroke="var(--chip-edge)" />
            {Array.from({ length: count }, (_, i) => (
              <g key={i} transform={`translate(${32 + (i - (count - 1) / 2) * 9.4} 22)${i % 2 ? ' rotate(180)' : ''}`}>
                <rect x={-1.7} y={-16.4} width={3.4} height={3} fill={TONE.metal} />
                <rect x={-3.9} y={-14.6} width={7.8} height={30.4} rx={0.8} fill={BATTERY.sleeve} />
                <path d="M-3.9 -5.6V-13.8a.8 .8 0 0 1 .8 -.8H3.1a.8 .8 0 0 1 .8 .8V-5.6Z" fill={BATTERY.band} />
                <path d="M-2.1 -10.1H2.1M0 -12.2V-8" stroke={BATTERY.sleeve} strokeWidth={1.3} />
              </g>
            ))}
          </>
        );
      }
      case 'lamp':
        // A small clear bulb on two wire legs, its filament inside.
        return (
          <>
            <path d="M28 31L27 43M36 31L37 43" {...s} />
            <path d="M23 31V18a9 9 0 0 1 18 0V31Z" {...s} fill="#f4efd8" />
            <path d="M29 31V21M35 31V21M29 21C30 17 34 17 35 21" fill="none" stroke="#e8743b" strokeWidth={1.4} strokeLinecap="round" />
          </>
        );
      case 'microphone':
        // A metal can with felt on top, on two short pins.
        return (
          <>
            <path d="M29 34V42M35 34V42" {...s} />
            <rect x={18} y={16} width={28} height={18} rx={2} {...s} fill="#c3c7cc" />
            <rect x={21} y={14} width={22} height={3} rx={1} fill="#2b2d30" />
          </>
        );
      case 'transistor':
      case 'mosfet':
      case 'jfet':
      case 'scr':
      case 'triac':
      case 'put':
      case 'ujt':
      case 'regulator':
      case 'sensor':
        if (item.pack === 'TO-18')
          // A metal can with a tab on its rim.
          return (
            <>
              <path d="M25 30V42M32 30V42M39 30V42" {...s} />
              <rect x={20} y={11} width={24} height={16} rx={2.5} {...s} fill="#c3c7cc" />
              <rect x={18} y={26} width={28} height={4} rx={1} {...s} fill="#aeb3b9" />
              <rect x={13} y={26} width={6} height={4} {...s} fill="#aeb3b9" />
            </>
          );
        if (item.pack === 'TO-220' || item.pack === 'TO-225') {
          const tab = item.pack === 'TO-220';
          return (
            <>
              <path d="M25 31V42M32 31V42M39 31V42" {...s} />
              {tab && <rect x={20} y={2} width={24} height={14} rx={1.5} {...s} fill="#c3c7cc" />}
              {tab && <circle cx={32} cy={8.5} r={3.2} {...s} fill="var(--card)" />}
              <rect x={20} y={tab ? 14 : 6} width={24} height={tab ? 17 : 25} rx={1} {...s} fill="var(--chip)" stroke="var(--chip-edge)" />
              {!tab && <circle cx={32} cy={13} r={3.2} fill="var(--card)" />}
              <path d={tab ? 'M25 20H39M25 24H35' : 'M26 22H38M26 26H34'} stroke="#9aa0a6" strokeWidth={1.3} />
            </>
          );
        }
        return (
          <>
            <path d="M24 26L18 42M32 26V42M40 26L46 42" {...s} />
            <path d="M20 26V14a12 10 0 0 1 24 0V26Z" {...s} fill="var(--chip)" stroke="var(--chip-edge)" />
            <path d="M25 17H39M25 21H35" stroke="#9aa0a6" strokeWidth={1.3} />
          </>
        );
      case 'potentiometer':
        return (
          <>
            <path d="M24 32V42M32 32V42M40 32V42" {...s} />
            <rect x={17} y={8} width={30} height={24} rx={1.5} {...s} fill="#2158b8" />
            <rect x={19} y={3} width={8} height={5} rx={1} {...s} fill="#c9a24a" />
          </>
        );
      case 'switch':
        return (
          <>
            <path d="M24 32V42M32 32V42M40 32V42" {...s} />
            <rect x={25} y={5} width={7} height={11} rx={1} fill="var(--chip)" />
            <rect x={14} y={15} width={36} height={17} rx={1.5} {...s} fill="#c3c7cc" />
          </>
        );
      case 'button':
        return (
          <>
            <path d="M14 14H8M14 30H8M50 14H56M50 30H56" {...s} />
            <rect x={14} y={4} width={36} height={36} rx={3} {...s} fill="var(--card)" />
            <circle cx={32} cy={22} r={10} {...s} fill="var(--chip)" />
          </>
        );
      case 'display':
        return (
          <>
            <rect x={18} y={2} width={28} height={40} rx={2} {...s} fill="#4b4f55" />
            <path d="M27 8H39M27 22H39M27 36H39M26 10V20M40 10V20M26 24V34M40 24V34" stroke="#e8473d" strokeWidth={2.6} strokeLinecap="round" />
          </>
        );
      case 'buzzer':
        return (
          <>
            <path d="M26 34V43M38 34V40" {...s} />
            <rect x={15} y={8} width={34} height={26} rx={4} {...s} fill="var(--chip)" stroke="var(--chip-edge)" />
            <path d="M20 14h6m-3-3v6" stroke="#f2f2ee" strokeWidth={1.6} />
            <circle cx={35} cy={13} r={2} fill="#777" />
          </>
        );
      case 'dipswitch':
        // A blue box from above, a white slider in each window.
        return (
          <>
            <rect x={8} y={10} width={48} height={24} rx={1.5} {...s} fill="#5b8fc9" />
            {[14, 24, 34, 44].map((x) => (
              <g key={x}>
                <rect x={x} y={14} width={6} height={16} fill="#26282b" />
                <rect x={x + 1} y={22} width={4} height={7} fill="#f2f2ee" />
              </g>
            ))}
          </>
        );
      case 'relay':
        // A black box from the side, its legs further apart at the coil end on the left.
        return (
          <>
            <path d="M21.5 34V42M30.5 34V42M36.5 34V42M42.5 34V42" {...s} />
            <rect x={14} y={6} width={36} height={28} rx={2} {...s} fill="var(--chip)" stroke="var(--chip-edge)" />
            <path d="M22 15H42M22 20H36" stroke="#9aa0a6" strokeWidth={1.3} />
            <rect x={17} y={11} width={2} height={14} fill="#9aa0a6" />
          </>
        );
      case 'speaker':
        return (
          <>
            <path d="M27 34V42M37 34V42" {...s} />
            <ellipse cx={32} cy={20} rx={20} ry={14} {...s} fill="var(--chip)" stroke="var(--chip-edge)" />
            <ellipse cx={32} cy={20} rx={14} ry={9.5} fill="#3a3b3d" />
            <ellipse cx={32} cy={20} rx={5} ry={3.4} fill="#0c0d0e" />
          </>
        );
      case 'zener':
        return (
          <>
            <path d="M4 22H20M44 22H60" {...s} />
            <rect x={20} y={16} width={24} height={12} rx={4} {...s} fill="#c9622c" />
            <rect x={36} y={16} width={3} height={12} fill="#1b1b1b" />
          </>
        );
      case 'diac':
        return (
          <>
            <path d="M4 22H20M44 22H60" {...s} />
            <rect x={20} y={16} width={24} height={12} rx={4} {...s} fill="#3d6fb8" />
          </>
        );
      case 'diode':
        return (
          <>
            <path d="M4 22H20M44 22H60" {...s} />
            <rect x={20} y={16} width={24} height={12} rx={4} {...s} fill="var(--chip)" />
            <rect x={36} y={16} width={3} height={12} fill="#d9dde3" />
          </>
        );
      case 'wire': {
        const c = (item.colour === 'other' && tint) || (WIRE[item.colour ?? 'other'] ?? WIRE.other);
        // A jumper wire arches; a flat wire is bent square, to lie on the board.
        const flat = item.label?.startsWith('Flat');
        const d = flat ? 'M12 32V20H52V32' : 'M12 30C12 6 52 6 52 30';
        return (
          <>
            <path d={flat ? 'M12 38V32M52 38V32' : 'M12 36V30M52 36V30'} stroke="#9aa0a6" strokeWidth={2} strokeLinecap="round" />
            {item.colour === 'black' && <path d={d} fill="none" stroke="var(--rim)" strokeWidth={6.5} strokeLinecap="round" strokeLinejoin="round" />}
            <path d={d} fill="none" stroke={c} strokeWidth={4.5} strokeLinecap="round" strokeLinejoin="round" />
            {/* A female end, for a board's pin: a black housing in place of the metal tip. */}
            {item.label?.startsWith('Female-to-male') && <rect x={8} y={27} width={8} height={12} rx={1.5} fill="#26282b" />}
          </>
        );
      }
    }
  })();
  return (
    <svg width={size} height={(size * 44) / 64} viewBox="0 0 64 44" aria-hidden="true">
      {body}
    </svg>
  );
}
