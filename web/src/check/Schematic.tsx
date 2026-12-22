import { useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { isPhone } from '../phone.ts';
import type { RefObject } from 'react';
import type { Gate as GateKind } from '../../../core/src/catalog.ts';
import { partsIn } from './arrange.ts';
import { askedInk, byPartNumber, GATE_REACH, labelBoxes, terminalNames } from './schematic.ts';
import type { Box, Drawing, PartGeo, PinGeo, Pt, SupplyMark, TerminalMark } from './schematic.ts';
import { distanceTo, OVER_LINE, UNDER_BUTTONS, usePaper } from './paper.ts';
import type { Paper } from './paper.ts';
import { inPlace, legsNear, liftOver } from './reach.ts';

export type Selection =
  // The piece of it that was tapped, when it is drawn in pieces.
  | { kind: 'part'; ref: string; key?: string }
  // Several parts, or pieces of them, to move or remove together.
  | { kind: 'parts'; keys: string[] }
  | { kind: 'wire'; index: number }
  | { kind: 'supply'; pin: string }
  // A name printed at a wire.
  | { kind: 'name'; pin: string }
  | undefined;

interface Props {
  drawing: Drawing;
  selection: Selection;
  // While joining two pins, pins become the things to tap.
  connecting: boolean;
  connectFrom?: string;
  // The part being asked about, and how far the ring around it on the photo reaches, across and
  // down, in the drawing's units (ringReach): its wires are tinted that far.
  asked?: string;
  askReach?: Pt;
  // A part picked outside the drawing, in the photo or one by one: zoomed in, the view goes to it.
  // `n` counts the picks, so that the same part picked again is gone to again.
  bring?: { key: string; n: number };
  // Legs that are called 1 and 2, because nothing else tells them apart.
  badges?: string[];
  onSelect: (s: Selection) => void;
  onPickPin: (pin: string) => void;
  // A part on its way to a new place, and dropped there. Without a place it goes back.
  onMove: (key: string, to: Pt | undefined, dropped: boolean) => void;
  // A sheet to draw on: there is room around the parts, and every leg can be wired at any time.
  paper?: RefObject<Paper | null>;
  // A wire that was pulled from a leg to another one, or to nothing.
  onWire?: (from: string, to: string | undefined) => void;
  // With a mouse on the paper: Shift and a click adds a part to what is selected or takes it out,
  // and a box drawn on empty paper selects the parts in it, with Shift as well as those before.
  onToggle?: (key: string) => void;
  onBox?: (keys: string[], add: boolean) => void;
  // What a leg is called, for the question which leg a finger meant.
  legName?: (pin: string) => string;
  // A panel that may rise over the bottom of the paper: what is being changed moves up above it.
  cover?: RefObject<HTMLElement | null>;
  // The view is closer than all of the paper, or not any more.
  onZoomed?: (zoomed: boolean) => void;
  // The photo is shown beside the drawing: there the two are compared whole, so on a bigger screen
  // the drawing does not start closer, however small its names.
  beside?: boolean;
  // Parts the checks found something about, by name: a small mark at each, before it is tapped.
  flagged?: Record<string, 'danger' | 'warning'>;
}

const GRID = 10;
const snap = (v: number) => Math.round(v / GRID) * GRID;

// A part with its legs, its name and its value, and a little room around it: a ring drawn there
// goes round its name, never through it.
function around(g: PartGeo, room: number): { x: number; y: number; width: number; height: number } {
  const texts = labelBoxes(g);
  const xs = [g.box.minX, g.box.maxX, ...g.pins.map((p) => p.at.x), ...texts.flatMap((b) => [b.minX, b.maxX])];
  const ys = [g.box.minY, g.box.maxY, ...g.pins.map((p) => p.at.y), ...texts.flatMap((b) => [b.minY, b.maxY])];
  const [x, y] = [Math.min(...xs) - room, Math.min(...ys) - room];
  return { x, y, width: Math.max(...xs) + room - x, height: Math.max(...ys) + room - y };
}

// Symbols are drawn along +x around (0, 0) and rotated into place, in the style of
// docs/schematic-standard.md.
export function Symbol({ g }: { g: PartGeo }) {
  switch (g.part.kind) {
    case 'resistor':
      return (
        <>
          <path d="M-30 0H-20M20 0H30" />
          <rect x={-20} y={-7} width={40} height={14} className="sch-fill" />
        </>
      );
    case 'photoresistor':
      return (
        <>
          <path d="M-30 0H-20M20 0H30" />
          <rect x={-20} y={-7} width={40} height={14} className="sch-fill" />
          <path d="M-15 -18l7 7m-3 0h3v-3M-5 -18l7 7m-3 0h3v-3" />
        </>
      );
    case 'thermistor':
      return (
        <>
          <path d="M-30 0H-20M20 0H30" />
          <rect x={-20} y={-7} width={40} height={14} className="sch-fill" />
          <path d="M-18 13H-11L12 -13" />
        </>
      );
    case 'inductor':
      return <path d="M-30 0H-20a5 6.5 0 0 1 10 0a5 6.5 0 0 1 10 0a5 6.5 0 0 1 10 0a5 6.5 0 0 1 10 0H30" />;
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
          {/* Both plates straight, the plus one hollow, as in IEC 60617 and KiCad. */}
          <path d="M-20 0H-7M4 0H20" />
          <rect x={-7} y={-12} width={4} height={24} className="sch-fill" />
          <path d="M4 -12V12" className="sch-thick" />
          <path d="M-18 -16h6M-15 -19v6" />
        </>
      );
    case 'diac':
      // Two diodes the opposite ways between two bars, with no gate.
      return (
        <>
          <path d="M-20 0H-6M6 0H20" />
          <path d="M-6 -11V-1L6 -6ZM6 1V11L-6 6Z" className="sch-fill" />
          <path d="M-6 -12V12M6 -12V12" className="sch-thick" />
        </>
      );
    case 'zener':
    case 'led':
    case 'diode':
      return (
        <>
          <path d="M-20 0H-8M8 0H20" />
          <path d="M-8 -9L-8 9L8 0Z" className="sch-fill" />
          <path d={g.part.kind === 'zener' ? 'M3 -13L8 -9V9L13 13' : 'M8 -9V9'} className="sch-thick" />
          {g.part.kind === 'led' && <path d="M1 -12l7 -7m-3 0h3v3M6 -9l7 -7m-3 0h3v3" />}
        </>
      );
    case 'photodiode':
      // A diode with the light coming in.
      return (
        <>
          <path d="M-20 0H-8M8 0H20" />
          <path d="M-8 -9L-8 9L8 0Z" className="sch-fill" />
          <path d="M8 -9V9" className="sch-thick" />
          <path d="M8 -22l-6 6m3 0h-3v-3M15 -19l-6 6m3 0h-3v-3" />
        </>
      );
    case 'phototransistor':
      // A transistor in a circle with no base lead: the light coming in takes its place. The
      // collector is on the left, the emitter, with its arrow, on the right.
      return (
        <>
          <circle cx={0} cy={2} r={12} className="sch-fill" />
          <path d="M-20 0H-10L-3 7M3 7L10 0H20" />
          <path d="M-7 7H7" className="sch-thick" />
          <path d="M10 0l-4.7 1.7M10 0l-1.7 4.7" />
          <path d="M-9 24l5 -7m-3 0h3v3M-2 24l5 -7m-3 0h3v3" />
        </>
      );
    case 'microphone':
      // A circle with a bar on the side of the plus pin.
      return (
        <>
          <path d="M-20 0H-10M10 0H20" />
          <circle cx={0} cy={0} r={10} className="sch-fill" />
          <path d="M-10 -10V10" className="sch-thick" />
          <path d="M-17 -9h5M-14.5 -11.5v5" />
        </>
      );
    case 'battery':
      // A long plate for plus and a short, thick one for minus.
      return (
        <>
          <path d="M-20 0H-3M3 0H20" />
          <path d="M-3 -12V12" />
          <path d="M3 -6V6" className="sch-thick" />
          <path d="M-12 -16h6M-9 -19v6" />
        </>
      );
    case 'lamp':
      // A circle with an X in it.
      return (
        <>
          <path d="M-20 0H-10M10 0H20" />
          <circle cx={0} cy={0} r={10} className="sch-fill" />
          <path d="M-7.07 -7.07L7.07 7.07M-7.07 7.07L7.07 -7.07" />
        </>
      );
    default:
      return null;
  }
}

function Chip({ g }: { g: PartGeo }) {
  const { sides } = g.chip!;
  const { box } = g;
  // Where a pin's leg leaves the box: the edge it points out of.
  const edge = (p: PinGeo) => ({ x: p.out.x < 0 ? box.minX : p.out.x > 0 ? box.maxX : p.at.x, y: p.out.y < 0 ? box.minY : p.out.y > 0 ? box.maxY : p.at.y });
  return (
    <g>
      <rect x={box.minX} y={box.minY} width={box.maxX - box.minX} height={box.maxY - box.minY} className="sch-fill" />
      {Object.entries(sides).flatMap(([side, pins]) =>
        (pins ?? []).map((p) => {
          const start = edge(p);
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

const AND = 'M-18 -18H0A18 18 0 0 1 0 18H-18Z';
const OR = 'M-18 -18H-8Q10 -16 18 0Q10 16 -8 18H-18Q-9 0 -18 -18Z';
const TRIANGLE = 'M-18 -18L16 0L-18 18Z';
// Outline, and where the little circle of an inverted output starts.
const GATE_SHAPE: Record<GateKind, { d: string; tip?: number; extra?: string }> = {
  and: { d: AND },
  nand: { d: AND, tip: 18 },
  or: { d: OR },
  nor: { d: OR, tip: 18 },
  xor: { d: OR, extra: 'M-24 -18Q-15 0 -24 18' },
  xnor: { d: OR, tip: 18, extra: 'M-24 -18Q-15 0 -24 18' },
  buffer: { d: TRIANGLE },
  not: { d: TRIANGLE, tip: 16 },
  opamp: { d: 'M-24 -26L24 0L-24 26Z' },
};

export function GateShape({ gate }: { gate: GateKind }) {
  const shape = GATE_SHAPE[gate];
  return (
    <>
      <path d={shape.d} className="sch-fill" />
      {shape.extra && <path d={shape.extra} />}
      {shape.tip !== undefined && <circle cx={shape.tip + 4} cy={0} r={4} className="sch-fill" />}
    </>
  );
}

function GateSymbol({ g }: { g: PartGeo }) {
  return (
    <g>
      {g.pins.map((p) => {
        const inner = g.gate === 'opamp' && p.out.y !== 0 && g.rot % 180 === 0 ? 14 : 8;
        return <path key={p.id} d={`M${p.at.x} ${p.at.y}L${p.at.x - p.out.x * (GATE_REACH - inner)} ${p.at.y - p.out.y * (GATE_REACH - inner)}`} />;
      })}
      <g transform={`translate(${g.x} ${g.y}) rotate(${g.rot})`}>
        <GateShape gate={g.gate!} />
      </g>
      {g.pins.map((p) => {
        const num = { x: p.at.x - p.out.x * 8, y: p.at.y - p.out.y * 8 };
        const sign = g.gate === 'opamp' && /[+-]$/.exec(p.name) && Math.abs(p.out.x) !== (g.rot % 180 === 0 ? 0 : 1) ? p.name.slice(-1) : '';
        const s = { x: p.at.x - p.out.x * 23, y: p.at.y - p.out.y * 23 };
        return (
          <g key={p.id}>
            {sign && <path d={sign === '+' ? `M${s.x - 3} ${s.y}h6m-3 -3v6` : `M${s.x - 3} ${s.y}h6`} />}
            <text className="sch-num" x={num.x + (p.out.y !== 0 ? 4 : 0)} y={num.y + (p.out.x !== 0 ? -4 : 3)} textAnchor={p.out.y !== 0 ? 'start' : 'middle'}>
              {p.number}
            </text>
          </g>
        );
      })}
    </g>
  );
}

export function Supply({ s }: { s: SupplyMark }) {
  const d = s.dir;
  if (s.side) {
    const m = s.side;
    if (s.kind === 'gnd') return <path d={`M${s.at.x} ${s.at.y}h${10 * m}m0 -9v18m${4 * m} -15v12m${4 * m} -9v6`} />;
    return (
      <>
        <path d={`M${s.at.x} ${s.at.y}h${10 * m}m0 -8v16`} />
        <text className="sch-supply" x={s.at.x + 14 * m} y={s.at.y + 3.5} textAnchor={m > 0 ? 'start' : 'end'}>
          {s.label}
        </text>
      </>
    );
  }
  if (s.kind === 'gnd') return <path d={`M${s.at.x} ${s.at.y}v${10 * d}m-9 0h18m-15 ${4 * d}h12m-9 ${4 * d}h6`} />;
  return (
    <>
      <path d={`M${s.at.x} ${s.at.y}v${10 * d}m-8 0h16`} />
      <text className="sch-supply" x={s.at.x} y={s.at.y + (d < 0 ? -15 : 24)} textAnchor="middle">
        {s.label}
      </text>
    </>
  );
}

// Parts with a symbol of their own, drawn around (0, 0) and rotated into place.
export function DeviceDrawing({ g }: { g: PartGeo }) {
  switch (g.symbol) {
    case 'npn':
    case 'pnp':
      return (
        <>
          <circle cx={2} cy={0} r={18} className="sch-fill" />
          <path d="M-30 0H-6" />
          <path d="M-6 -12V12" className="sch-thick" />
          <path d="M-6 -5L10 -16V-30M-6 5L10 16V30" />
          {/* The arrow is on the emitter: outwards for NPN, inwards for PNP. */}
          <path d={g.symbol === 'npn' ? 'M3 16.5L10 16L7 9.5' : 'M3 -4.5L-2 -8L3 -14'} />
        </>
      );
    case 'nmos':
    case 'pmos': {
      // The source is down, or up for a P-channel one. The arrow, on the body, points into an
      // N channel and out of a P channel.
      const n = g.symbol === 'nmos';
      return (
        <>
          <circle cx={2} cy={0} r={18} className="sch-fill" />
          <path d="M-30 0H-9M-9 -9V9" />
          <path d="M-4 -13V-6M-4 -3.5V3.5M-4 6V13" className="sch-thick" />
          <path d={n ? 'M-4 -9.5H10V-30M-4 9.5H10V30M-4 0H10V9.5' : 'M-4 -9.5H10V-30M-4 9.5H10V30M-4 0H10V-9.5'} />
          <path d={n ? 'M2 -3.5L-3 0L2 3.5' : 'M4 -3.5L9 0L4 3.5'} />
        </>
      );
    }
    case 'njf':
    case 'pjf': {
      const n = g.symbol === 'njf';
      const y = n ? 10 : -10;
      return (
        <>
          <circle cx={2} cy={0} r={18} className="sch-fill" />
          <path d="M-4 -13V13" className="sch-thick" />
          <path d={`M-30 ${y}H-4M-4 -10H10V-30M-4 10H10V30`} />
          <path d={n ? `M-11 ${y - 4}L-5 ${y}L-11 ${y + 4}` : `M-9 ${y - 4}L-15 ${y}L-9 ${y + 4}`} />
        </>
      );
    }
    case 'switch': {
      const both = g.pins.length === 0 || g.pins.some((p) => p.name === '3');
      return (
        <>
          <path d="M-30 0H-13M15 -10H30" />
          <path d="M-10 -2L11 -9" />
          <circle cx={-11} cy={0} r={3} className="sch-fill" />
          <circle cx={13} cy={-10} r={3} className="sch-fill" />
          {both && <path d="M15 10H30" />}
          {both && <circle cx={13} cy={10} r={3} className="sch-fill" />}
        </>
      );
    }
    case 'potentiometer':
      return (
        <>
          <path d="M-30 0H-20M20 0H30" />
          <rect x={-20} y={-7} width={40} height={14} className="sch-fill" />
          <path d="M0 30V9M-4 15L0 8L4 15" />
        </>
      );
    case 'button':
      return (
        <>
          <path d="M-30 0H-13M13 0H30" />
          {g.pins.some((p) => p.name === '2') && <path d="M-30 10H-22V0" />}
          {g.pins.some((p) => p.name === '4') && <path d="M30 10H22V0" />}
          <circle cx={-10} cy={0} r={3} className="sch-fill" />
          <circle cx={10} cy={0} r={3} className="sch-fill" />
          <path d="M-13 -8H13M0 -8V-15" />
        </>
      );
    case 'buzzer':
      return (
        <>
          <path d="M-30 -10H-8M-30 10H-8" />
          <path d="M-8 -18A18 18 0 0 1 -8 18Z" className="sch-fill" />
          <path d="M-24 -18h6m-3 -3v6" />
        </>
      );
    case 'speaker':
      return (
        <>
          <path d="M-30 -10H-8M-30 10H-8" />
          <rect x={-8} y={-12} width={8} height={24} className="sch-fill" />
          <path d="M0 -12L14 -22V22L0 12" className="sch-fill" />
        </>
      );
    case 'scr':
      // A diode, anode up, with the gate at its cathode.
      return (
        <>
          <path d="M0 -30V-8M0 8V30" />
          <path d="M-9 -8H9L0 8Z" className="sch-fill" />
          <path d="M-9 8H9" className="sch-thick" />
          <path d="M-30 20H-12L-5 9" />
        </>
      );
    case 'triac':
      // Two diodes the opposite ways between two bars, MT2 up, with the gate at MT1.
      return (
        <>
          <path d="M0 -30V-8M0 8V30" />
          <path d="M-12 -8H-1L-6.5 8ZM1 8H12L6.5 -8Z" className="sch-fill" />
          <path d="M-12 -8H12M-12 8H12" className="sch-thick" />
          <path d="M-30 20H-13L-8 9" />
        </>
      );
    case 'put':
      // A diode, anode up, with the gate on the anode side.
      return (
        <>
          <path d="M0 -30V-8M0 8V30" />
          <path d="M-9 -8H9L0 8Z" className="sch-fill" />
          <path d="M-9 8H9" className="sch-thick" />
          <path d="M-30 -20H-14L-6 -5" />
        </>
      );
    case 'ujt':
      // A bar with a base at each end, and the emitter slanting into it with its arrow.
      return (
        <>
          <circle cx={2} cy={0} r={18} className="sch-fill" />
          <path d="M2 -12V12" className="sch-thick" />
          <path d="M2 -8H10V-30M2 8H10V30" />
          <path d="M-30 10H-14L1 2" />
          <path d="M-6.6 9.5L-2.8 4L-9.5 4.2" />
        </>
      );
    case 'relay': {
      // The coil, and for each pole a contact that rests on NC until the coil pulls it to NO.
      const two = g.pins.some((p) => p.name === 'COM2');
      const pole = (x: number) => (
        <>
          <path d={`M${x - 10} -30V-12H${x - 4}M${x + 10} -30V-12H${x + 4}M${x} 30V12`} />
          <path d={`M${x} 12L${x - 5} -11`} />
          <circle cx={x} cy={12} r={2.5} className="sch-fill" />
        </>
      );
      return (
        <>
          <path d="M-30 -30V-9M-30 9V30" />
          <rect x={-35} y={-9} width={10} height={18} className="sch-fill" />
          <path d={`M-25 0H${two ? 27 : -3}`} strokeDasharray="3 3" />
          {pole(0)}
          {two && pole(30)}
        </>
      );
    }
    default:
      return null;
  }
}

// A leg left open ends in a ring with no name.
export const OpenEnds = ({ at }: { at: Pt[] }) => at.map((p) => <circle key={`open ${p.x} ${p.y}`} className="sch-fill" data-ink="" cx={p.x} cy={p.y} r={3} />);

export function Terminal({ t }: { t: TerminalMark }) {
  const [a, b] = t.points;
  return (
    <g>
      <path d={`M${a.x} ${a.y}L${b.x} ${b.y}`} />
      <circle cx={b.x} cy={b.y} r={3} className="sch-fill" />
      {/* Several names are stacked, beside the end or away from it (terminalNames). */}
      {terminalNames(t).map(({ name, at }, i) => (
        <text key={i} className="sch-terminal" x={at.x} y={at.y} textAnchor={at.anchor}>
          {name}
        </text>
      ))}
    </g>
  );
}

// One part, or one piece of a chip, with its name and value where the drawing put them, clear of
// everything else (placeLabels in schematic.ts).
export function PartSymbol({ g }: { g: PartGeo; drawing?: Drawing }) {
  const name = g.labels?.name ?? { x: g.x, y: g.box.minY - 5, anchor: 'middle' as const };
  const value = g.labels?.value ?? { x: name.x, y: name.y + 13, anchor: name.anchor };
  return (
    <>
      {g.chip ? (
        <Chip g={g} />
      ) : g.gate ? (
        <GateSymbol g={g} />
      ) : g.symbol ? (
        <g transform={`translate(${g.x} ${g.y}) rotate(${g.rot})`}>
          <g transform={g.mirror ? 'scale(1 -1)' : undefined}>
            <DeviceDrawing g={g} />
          </g>
        </g>
      ) : (
        <g transform={`translate(${g.x} ${g.y}) rotate(${g.rot})`}>
          <Symbol g={g} />
        </g>
      )}
      <text className="sch-ref" x={name.x} y={name.y} textAnchor={name.anchor}>
        {g.name}
      </text>
      {g.value && (
        <text className="sch-value" x={value.x} y={value.y} textAnchor={value.anchor}>
          {g.value}
        </text>
      )}
    </>
  );
}

// Legs with their letter beside them on a drawing of one's own: those of a transistor and the like,
// which only the letter tells apart, the wiper of a potentiometer and the middle of a switch.
const lettered = (g: PartGeo): PinGeo[] =>
  !g.symbol ? [] : byPartNumber(g.symbol) && g.symbol !== 'relay' ? g.pins : g.symbol === 'potentiometer' ? g.pins.filter((p) => p.name === 'W') : g.symbol === 'switch' ? g.pins.filter((p) => p.name === 'COM') : [];

function LegLetter({ p }: { p: PinGeo }) {
  const across = p.out.x !== 0;
  return (
    <text className="sch-leg-name" x={p.at.x - p.out.x * 9 + (across ? 0 : 4)} y={p.at.y - p.out.y * 9 + (across ? -4 : 3)} textAnchor={across ? 'middle' : 'start'}>
      {p.name}
    </text>
  );
}

// How big the drawing is on a phone when a part is asked about, in pixels for each of its units: its
// values are 12 units high.
const READABLE = 1;
// On a bigger screen, a drawing whose names (11 units high) would be smaller than SMALL_NAME pixels
// with all of it shown, as a long schematic file's are, starts closer, its names READABLE_NAME pixels.
const NAME_SIZE = 11;
const SMALL_NAME = 8;
const READABLE_NAME = 9.5;
// And at most this much closer than all of it.
const CLOSEST = 12;

// Room around all that is drawn, in the drawing's units, when it is shown whole.
const INK_ROOM = 12;

// Room between what is being changed and the panel over the paper, in pixels.
const ABOVE_PANEL = 16;
// Two taps this close in time are one double tap.
const DOUBLE_TAP_MS = 320;

export function Schematic({ drawing, selection, connecting, connectFrom, asked, askReach, bring, badges, onSelect, onPickPin, onMove, paper, onWire, onToggle, onBox, legName, cover, onZoomed, beside, flagged }: Props) {
  const svgRef = useRef<SVGSVGElement>(null);
  // A part that is moved makes the paper bigger when it is dropped.
  const [held, setHeld] = useState<{ x: number; y: number; w: number; h: number }>();
  const sheet = usePaper(svgRef, drawing, !!paper, !!held);
  // What is drawn, as it is on the screen, labels and all, in the drawing's units: shown whole, the
  // drawing fills its place as far as its shape lets it, with INK_ROOM around it. Not measured while
  // a part is held, nor on paper, which has a sheet of its own.
  const [inked, setInked] = useState<Box>();
  useLayoutEffect(() => {
    const svg = svgRef.current;
    const m = svg?.getScreenCTM();
    if (paper || held || !svg || !m?.a || !m.d) return;
    let box: Box | undefined;
    for (const el of svg.querySelectorAll<SVGGraphicsElement>('[data-ink] :is(path, polyline, text, rect, circle):not(.sch-hit, .sch-wire-hit), circle[data-ink]')) {
      const r = el.getBoundingClientRect();
      if (!r.width && !r.height) continue;
      const [x0, x1] = [(r.left - m.e) / m.a, (r.right - m.e) / m.a];
      const [y0, y1] = [(r.top - m.f) / m.d, (r.bottom - m.f) / m.d];
      box = box ? { minX: Math.min(box.minX, x0), maxX: Math.max(box.maxX, x1), minY: Math.min(box.minY, y0), maxY: Math.max(box.maxY, y1) } : { minX: x0, maxX: x1, minY: y0, maxY: y1 };
    }
    if (!box) return;
    const next = { minX: Math.floor(box.minX - INK_ROOM), maxX: Math.ceil(box.maxX + INK_ROOM), minY: Math.floor(box.minY - INK_ROOM), maxY: Math.ceil(box.maxY + INK_ROOM) };
    setInked((was) => (was && was.minX === next.minX && was.maxX === next.maxX && was.minY === next.minY && was.maxY === next.maxY ? was : next));
  }, [drawing, paper, held]);
  const base = sheet ?? inked ?? drawing.view;
  const [zoom, setZoom] = useState(1);
  const [centre, setCentre] = useState({ x: (base.minX + base.maxX) / 2, y: (base.minY + base.maxY) / 2 });
  const drag = useRef<{ x: number; y: number; cx: number; cy: number; moved: boolean } | null>(null);
  const grip = useRef<{ key: string; x: number; y: number; from: Pt; part: Pt; to?: Pt } | null>(null);
  const dropped = useRef(false);
  // A box drawn on empty paper with the mouse, to select what is in it.
  const lasso = useRef<{ x: number; y: number; from: Pt; add: boolean; moved: boolean } | null>(null);
  const [boxed, setBoxed] = useState<{ from: Pt; to: Pt }>();
  // Space held down: the mouse moves the view, as the middle button does, and the pointer is a hand.
  const space = useRef(false);
  const [spaced, setSpaced] = useState(false);
  useEffect(() => {
    if (!paper) return;
    const typing = (e: KeyboardEvent) => e.target instanceof Element && !!e.target.closest('input, textarea, select, button, [contenteditable]');
    const down = (e: KeyboardEvent) => e.key === ' ' && !typing(e) && setSpaced((space.current = true));
    const up = (e: KeyboardEvent) => e.key === ' ' && setSpaced((space.current = false));
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, [paper]);
  // How far the view is moved up, so that what is being changed is above a panel over the paper.
  const [lift, setLift] = useState(0);
  // How big the drawing's place is on the screen. Closer than all of it, the view fills that place,
  // not only the drawing's own shape: a long drawing shows what is above and below the part too.
  const [place, setPlace] = useState<{ w: number; h: number }>();
  useEffect(() => {
    const el = svgRef.current;
    if (!el || paper) return;
    const measure = () => setPlace((was) => (was && was.w === el.clientWidth && was.h === el.clientHeight ? was : { w: el.clientWidth, h: el.clientHeight }));
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, [paper]);
  const scaled = !paper && zoom > 1 && place && place.w > 0 && place.h > 0 ? zoom * Math.min(place.w / (base.maxX - base.minX), place.h / (base.maxY - base.minY)) : 0;
  const w = held?.w ?? (scaled ? place!.w / scaled : (base.maxX - base.minX) / zoom);
  const h = held?.h ?? (scaled ? place!.h / scaled : (base.maxY - base.minY) / zoom);
  // Fully zoomed out, the view always follows the drawing (so a newly added part shows).
  // Closer than all of it, the view keeps to the drawing: a part near its edge, asked about, is not
  // shown with empty paper beside it. On paper the view goes anywhere on the sheet.
  const within = (v: number, lo: number, hi: number, half: number) => (hi - lo <= 2 * half ? (lo + hi) / 2 : Math.min(hi - half, Math.max(lo + half, v)));
  const sight = zoom === 1 ? { x: (base.minX + base.maxX) / 2, y: (base.minY + base.maxY) / 2 } : paper ? centre : { x: within(centre.x, base.minX, base.maxX, w / 2), y: within(centre.y, base.minY, base.maxY, h / 2) };
  const view = held ?? { x: sight.x, y: sight.y + lift };
  useEffect(() => onZoomed?.(zoom > 1), [zoom > 1]);

  // Once the student has zoomed, the zoom is theirs.
  const zoomed = useRef(false);
  const fit = () => {
    zoomed.current = true;
    setZoom(1);
    setCentre({ x: (base.minX + base.maxX) / 2, y: (base.minY + base.maxY) / 2 });
  };
  const zoomBy = (f: number) => {
    zoomed.current = true;
    setZoom((z) => {
      if (z === 1) setCentre(ask ? { x: ask.x, y: ask.y } : { x: (base.minX + base.maxX) / 2, y: (base.minY + base.maxY) / 2 });
      return z * f < 1.01 ? 1 : Math.min(Math.max(5, z), z * f);
    });
  };

  // Zooms in or out around a place on the screen.
  const zoomAt = (x: number, y: number, next: number, from = { x, y }) => {
    zoomed.current = true;
    const box = svgRef.current!.getBoundingClientRect();
    const [sx, sy] = [box.left + box.width / 2, box.top + box.height / 2];
    const fitted = Math.min(box.width / (base.maxX - base.minX), box.height / (base.maxY - base.minY));
    const to = next < 1.01 ? 1 : Math.min(Math.max(5, zoom), next);
    const on = { x: view.x + (from.x - sx) / (fitted * zoom), y: view.y + (from.y - sy) / (fitted * zoom) };
    setZoom(to);
    setCentre(onSheet({ x: on.x - (x - sx) / (fitted * to), y: on.y - (y - sy) / (fitted * to) - lift }));
  };
  // The drawing can't be pushed out of sight.
  const onSheet = (p: Pt): Pt => (paper ? { x: Math.min(base.maxX, Math.max(base.minX, p.x)), y: Math.min(base.maxY, Math.max(base.minY, p.y)) } : p);

  // Zoomed in, the view goes along with the questions.
  const chosen = selection?.kind === 'part' ? (selection.key ?? selection.ref) : undefined;
  // So does it with the part being changed, on a phone, or where the names are too small to read.
  const small = !!place && place.w > 0 && place.h > 0 && NAME_SIZE * Math.min(place.w / (base.maxX - base.minX), place.h / (base.maxY - base.minY)) < SMALL_NAME;
  const ask = drawing.parts.find((g) => g.key === asked) ?? (!paper && (isPhone() || (small && !beside)) ? drawing.parts.find((g) => g.key === chosen) : undefined);
  const [askX, askY] = [ask?.x, ask?.y];
  useEffect(() => {
    if (askX !== undefined && askY !== undefined) setCentre({ x: askX, y: askY });
  }, [ask?.key, askX, askY]);
  const brought = drawing.parts.find((g) => g.key === bring?.key);
  useEffect(() => {
    if (brought) setCentre({ x: brought.x, y: brought.y });
  }, [bring?.n]);

  // A big drawing is too small to read on a phone, and a long one even on a bigger screen: the part
  // asked about or being changed is shown close up there, with what is around it, and the view goes
  // along with the questions. The whole drawing comes back when all are done, or with Fit; once the
  // student has zoomed, the zoom is theirs.
  const span = { w: base.maxX - base.minX, h: base.maxY - base.minY };
  const part = ask && { w: ask.box.maxX - ask.box.minX, h: ask.box.maxY - ask.box.minY };
  useEffect(() => {
    const el = svgRef.current;
    if (!el || paper || zoomed.current) return;
    if (!part) return setZoom(1);
    const phone = isPhone();
    const closer = () => {
      if (zoomed.current || !el.clientHeight) return;
      const fitted = Math.min(el.clientWidth / span.w, el.clientHeight / span.h);
      const whole = Math.min(el.clientWidth / (part.w + 90), el.clientHeight / (part.h + 50));
      if (!phone && (beside || fitted * NAME_SIZE >= SMALL_NAME)) return setZoom(1);
      const to = Math.min(phone ? READABLE : READABLE_NAME / NAME_SIZE, whole) / fitted;
      // All of it, when it is only a little smaller than that.
      setZoom(to < (phone ? 1.45 : 1.15) ? 1 : Math.min(CLOSEST, to));
    };
    closer();
    const watch = new ResizeObserver(closer);
    watch.observe(el);
    return () => watch.disconnect();
  }, [ask?.key, part?.w, part?.h, span.w, span.h, paper, beside]);

  // On a phone the panel for what is being changed rises over the paper: the view moves up so that
  // the part, or the leg a wire starts from, stays in sight above it, and comes back down after.
  const kept = drawing.parts.find((g) => g.key === chosen);
  const keptPin = !kept && connectFrom ? drawing.pins.find((p) => p.id === connectFrom)?.at : undefined;
  const room = kept && around(kept, 6);
  const keep: Box | undefined = room ? { minX: room.x, maxX: room.x + room.width, minY: room.y, maxY: room.y + room.height } : keptPin && { minX: keptPin.x - 12, maxX: keptPin.x + 12, minY: keptPin.y - 12, maxY: keptPin.y + 12 };
  const liftNow = useRef(lift);
  liftNow.current = lift;
  useEffect(() => {
    const svg = svgRef.current;
    const panel = cover?.current;
    if (!paper || !svg || !panel || held) return;
    const place = () => {
      const [s, c, m] = [svg.getBoundingClientRect(), panel.getBoundingClientRect(), svg.getScreenCTM()];
      const over = c.left < s.right && c.right > s.left && c.top > s.top + UNDER_BUTTONS;
      const next = keep && over && m ? liftOver({ lift: liftNow.current, top: m.f + m.d * keep.minY, bottom: m.f + m.d * keep.maxY, low: Math.min(c.top, s.bottom) - ABOVE_PANEL, high: s.top + UNDER_BUTTONS, scale: m.d }) : 0;
      if (Math.abs(next - liftNow.current) * (m?.d ?? 1) >= 1) setLift(next);
    };
    place();
    const watch = new ResizeObserver(place);
    watch.observe(panel);
    return () => watch.disconnect();
  }, [paper, cover, held, keep?.minX, keep?.minY, keep?.maxX, keep?.maxY, base.minX, base.minY, base.maxX, base.maxY, zoom]);

  // Wheel zoom on desktop (not passive, so the page doesn't scroll instead).
  const wheel = useRef<(e: WheelEvent) => void>(undefined);
  wheel.current = (e) => {
    const f = e.deltaY < 0 ? 1.15 : 1 / 1.15;
    if (paper) zoomAt(e.clientX, e.clientY, zoom * f);
    else zoomBy(f);
  };
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      wheel.current?.(e);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const onPaper = (e: { clientX: number; clientY: number }): Pt => {
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svgRef.current!.getScreenCTM()!.inverse());
    return { x: p.x, y: p.y };
  };

  // The leg at a place on the screen: the nearest one, unless it is the part that is meant.
  const legAt = (e: { clientX: number; clientY: number }, reach: number, not?: string): PinGeo | undefined => {
    const p = onPaper(e);
    const scale = svgRef.current!.getScreenCTM()!.a;
    const far = (pin: PinGeo) => Math.hypot(pin.at.x - p.x, pin.at.y - p.y);
    const pin = drawing.pins.filter((x) => x.id !== not).reduce<PinGeo | undefined>((best, x) => (best && far(best) <= far(x) ? best : x), undefined);
    if (!pin || far(pin) * scale > reach) return undefined;
    return connecting || not || drawing.parts.every((g) => far(pin) <= distanceTo(g.box, p)) ? pin : undefined;
  };
  const reachOf = (e: React.PointerEvent) => (e.pointerType === 'mouse' ? 12 : connecting || wiring.current ? 30 : 22);
  // A wire that is being pulled; with a finger, the legs it may have started from.
  const wiring = useRef<{ from: string; x: number; y: number; moved: boolean; over?: string; finger: boolean; legs?: string[] } | null>(null);
  // The legs a finger may have meant, while the student is asked which one, and what is done then.
  const [which, setWhich] = useState<{ legs: string[]; x: number; y: number; right: boolean; then: (pin: string) => void }>();
  const netOf = useMemo(() => new Map(drawing.wires.flatMap((x) => x.pins.map((p) => [p, x.net] as const))), [drawing.wires]);
  // Where the legs of the part asked about go.
  const along = useMemo(() => askedInk(drawing, asked, askReach), [drawing, asked, askReach?.x, askReach?.y]);
  const legsAt = (e: { clientX: number; clientY: number }, reach: number, not?: string) =>
    legsNear(
      drawing.pins.filter((x) => x.id !== not),
      onPaper(e),
      svgRef.current!.getScreenCTM()!.a,
      reach,
      (id) => netOf.get(id),
    );
  const askWhich = (e: { clientX: number; clientY: number }, legs: string[], then: (pin: string) => void) => {
    const box = svgRef.current!.parentElement!.getBoundingClientRect();
    const x = e.clientX - box.left;
    setWhich({ legs: inPlace(drawing.pins, legs), x, y: e.clientY - box.top, right: x < box.width / 2, then });
  };
  useEffect(() => setWhich(undefined), [drawing]);
  // Beside the finger, as high as the legs, and above a panel over the paper.
  const card = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = card.current;
    if (!el || !which) return;
    const wrap = el.parentElement!.getBoundingClientRect();
    const low = Math.min(wrap.bottom, cover?.current?.getBoundingClientRect().top ?? Infinity) - wrap.top - 8;
    el.style.top = `${Math.max(8, Math.min(which.y - el.offsetHeight / 2, low - el.offsetHeight))}px`;
    const left = Math.max(8, Math.min(el.getBoundingClientRect().left - wrap.left, wrap.width - el.offsetWidth - 8));
    el.style.left = `${left}px`;
    el.style.right = 'auto';
  }, [which]);
  useEffect(() => {
    if (!which) return;
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setWhich(undefined);
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [which]);
  const [pulled, setPulled] = useState<{ from: Pt; to: Pt; over?: string }>();
  const [hover, setHover] = useState<string>();
  // What a wire can be joined to besides a leg: another wire, or a supply.
  const wireAt = (e: { clientX: number; clientY: number }) => document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-pin]')?.getAttribute('data-pin') ?? undefined;
  // The last tap on empty paper, for two in a row.
  const tapped = useRef<{ at: number; x: number; y: number }>(undefined);
  // Two fingers zoom.
  const fingers = useRef(new Map<number, Pt>());
  const pinch = useRef<{ apart: number; zoom: number; at: Pt } | null>(null);
  const between = () => {
    const [a, b] = [...fingers.current.values()];
    return { at: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, apart: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) };
  };

  useImperativeHandle(
    paper,
    (): Paper => ({
      at: (x, y) => {
        const box = svgRef.current!.getBoundingClientRect();
        return x >= box.left && x <= box.right && y >= box.top && y <= box.bottom ? onPaper({ clientX: x, clientY: y }) : undefined;
      },
      legAt: (x, y) => legAt({ clientX: x, clientY: y }, 40)?.id ?? wireAt({ clientX: x, clientY: y }),
      shown: (): Box => {
        const svg = svgRef.current!;
        const px = 1 / svg.getScreenCTM()!.a;
        const [x, y] = [(svg.clientWidth / 2) * px, (svg.clientHeight / 2) * px];
        return { minX: view.x - x, maxX: view.x + x, minY: view.y - y + UNDER_BUTTONS * px, maxY: view.y + y - OVER_LINE * px };
      },
    }),
  );

  // Drag a part to move it. Drag on empty paper to move around once zoomed in; with a mouse on the
  // paper that is the middle button, or Space, and the left button draws a box to select with.
  const onPointerDown = (e: React.PointerEvent) => {
    dropped.current = false;
    setWhich(undefined);
    const panning = !!paper && e.pointerType === 'mouse' && (e.button === 1 || (e.button === 0 && space.current));
    if (e.button !== 0 && !panning) return;
    if (panning) {
      e.preventDefault();
      if (zoom === 1) return;
      drag.current = { x: e.clientX, y: e.clientY, cx: sight.x, cy: sight.y, moved: false };
      svgRef.current!.setPointerCapture(e.pointerId);
      return;
    }
    if (paper && e.pointerType === 'touch') {
      fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (fingers.current.size === 2) {
        letGo(false);
        stopWire();
        drag.current = null;
        pinch.current = { ...between(), zoom };
        for (const id of fingers.current.keys()) svgRef.current!.setPointerCapture(id);
      }
      if (fingers.current.size > 1) return;
    }
    const leg = paper && legAt(e, reachOf(e));
    if (leg) {
      const finger = e.pointerType !== 'mouse';
      const legs = finger ? legsAt(e, reachOf(e)) : [];
      wiring.current = { from: leg.id, x: e.clientX, y: e.clientY, moved: false, finger, legs: legs.length > 1 ? legs : undefined };
      svgRef.current!.setPointerCapture(e.pointerId);
      return;
    }
    const key = connecting && !paper ? undefined : (e.target as Element).closest('[data-key]')?.getAttribute('data-key');
    const part = drawing.parts.find((g) => g.key === key);
    if (part) {
      grip.current = { key: part.key, x: e.clientX, y: e.clientY, from: onPaper(e), part: { x: part.x, y: part.y } };
      return;
    }
    if ((e.target as Element).closest('.sch-hitable')) return;
    if (paper && onBox && e.pointerType === 'mouse' && !connecting) {
      lasso.current = { x: e.clientX, y: e.clientY, from: onPaper(e), add: e.shiftKey, moved: false };
      svgRef.current!.setPointerCapture(e.pointerId);
      return;
    }
    // Two quick taps on empty paper zoom in there, or back out to all of it.
    if (paper && e.pointerType === 'touch') {
      const [last, now] = [tapped.current, performance.now()];
      tapped.current = { at: now, x: e.clientX, y: e.clientY };
      if (last && now - last.at < DOUBLE_TAP_MS && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 30) {
        tapped.current = undefined;
        // The click that comes next is the end of the taps.
        dropped.current = true;
        return zoom > 1 ? fit() : zoomAt(e.clientX, e.clientY, 2.5);
      }
    }
    if (zoom === 1) return;
    drag.current = { x: e.clientX, y: e.clientY, cx: sight.x, cy: sight.y, moved: false };
    (e.target as Element).setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const svg = svgRef.current;
    if (!svg) return;
    if (fingers.current.has(e.pointerId)) fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch.current) {
      if (fingers.current.size < 2) return;
      const { at, apart } = between();
      zoomAt(at.x, at.y, pinch.current.zoom * (apart / pinch.current.apart), pinch.current.at);
      pinch.current = { at, apart, zoom: Math.max(1, pinch.current.zoom * (apart / pinch.current.apart)) };
      return;
    }
    const pulling = wiring.current;
    if (pulling) {
      if (!pulling.moved && Math.hypot(e.clientX - pulling.x, e.clientY - pulling.y) < 7) return;
      pulling.moved = true;
      const over = legAt(e, reachOf(e), pulling.from);
      pulling.over = over?.id ?? wireAt(e);
      setPulled({ from: drawing.pins.find((p) => p.id === pulling.from)!.at, to: over?.at ?? onPaper(e), over: over?.id });
      return;
    }
    if (paper && e.pointerType === 'mouse' && e.buttons === 0) setHover(legAt(e, reachOf(e))?.id);
    const box = lasso.current;
    if (box) {
      if (!box.moved && Math.hypot(e.clientX - box.x, e.clientY - box.y) < 5) return;
      box.moved = true;
      setBoxed({ from: box.from, to: onPaper(e) });
      return;
    }
    const g = grip.current;
    if (g) {
      if (!g.to) {
        // A finger that taps moves a little too.
        if (Math.hypot(e.clientX - g.x, e.clientY - g.y) < 7) return;
        svg.setPointerCapture(e.pointerId);
        setHeld({ ...view, w, h });
      }
      const p = onPaper(e);
      const to = { x: snap(g.part.x + p.x - g.from.x), y: snap(g.part.y + p.y - g.from.y) };
      if (to.x === g.to?.x && to.y === g.to?.y) return;
      g.to = to;
      onMove(g.key, to, false);
      return;
    }
    const d = drag.current;
    if (!d) return;
    const scale = 1 / (svg.getScreenCTM()?.a || 1);
    d.moved = true;
    setCentre(onSheet({ x: d.cx - (e.clientX - d.x) * scale, y: d.cy - (e.clientY - d.y) * scale }));
  };
  const stopWire = () => {
    wiring.current = null;
    setPulled(undefined);
  };
  const letGo = (keep: boolean) => {
    const g = grip.current;
    grip.current = null;
    if (!g?.to) return;
    setHeld(undefined);
    // The click that comes next is the end of the move.
    dropped.current = true;
    onMove(g.key, keep ? g.to : undefined, true);
  };
  const onPointerUp = (e: React.PointerEvent) => {
    fingers.current.delete(e.pointerId);
    if (pinch.current) {
      if (fingers.current.size === 0) pinch.current = null;
      dropped.current = true;
      return;
    }
    const pulling = wiring.current;
    if (pulling) {
      // A finger between legs: which one it meant is asked.
      const legs = pulling.moved ? (pulling.finger && drawing.pins.some((p) => p.id === pulling.over) ? legsAt(e, reachOf(e), pulling.from) : []) : (pulling.legs ?? []);
      stopWire();
      dropped.current = true;
      if (legs.length > 1) askWhich(e, legs, pulling.moved ? (pin) => onWire?.(pulling.from, pin) : onPickPin);
      else if (pulling.moved) onWire?.(pulling.from, pulling.over);
      else onPickPin(pulling.from);
      return;
    }
    const box = lasso.current;
    lasso.current = null;
    if (box) {
      setBoxed(undefined);
      if (!box.moved) return !box.add && onSelect(undefined);
      // The click that comes next is the end of the box.
      dropped.current = true;
      const to = onPaper(e);
      return onBox?.(partsIn(drawing, { minX: Math.min(box.from.x, to.x), maxX: Math.max(box.from.x, to.x), minY: Math.min(box.from.y, to.y), maxY: Math.max(box.from.y, to.y) }), box.add);
    }
    letGo(true);
    const d = drag.current;
    drag.current = null;
    if (d && !d.moved) onSelect(undefined);
  };

  const selPart = selection?.kind === 'part' ? selection.ref : undefined;
  const selKeys = selection?.kind === 'parts' ? selection.keys : [];
  const selWire = selection?.kind === 'wire' ? drawing.wires[selection.index] : undefined;
  const wired = new Set([...drawing.wires.flatMap((x) => x.pins), ...drawing.supplies.map((s) => s.pin), ...drawing.terminals.map((t) => t.pin)]);
  return (
    <div className="sch-wrap">
      <svg
        ref={svgRef}
        className={`sch${connecting ? ' sch-connecting' : ''}${held ? ' sch-moving' : ''}${hover || pulled ? ' sch-on-leg' : ''}${spaced && paper && zoom > 1 ? ' sch-pan' : ''}`}
        data-zoomed={zoom > 1 ? '' : undefined}
        data-paper={paper ? '' : undefined}
        viewBox={`${view.x - w / 2} ${view.y - h / 2} ${w} ${h}`}
        role="img"
        aria-label={paper ? 'Your drawing' : 'Schematic as read from your image'}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={(e) => {
          fingers.current.delete(e.pointerId);
          if (fingers.current.size === 0) pinch.current = null;
          letGo(false);
          stopWire();
          drag.current = null;
          lasso.current = null;
          setBoxed(undefined);
        }}
        onPointerLeave={() => setHover(undefined)}
        // The middle button moves the view, and does not scroll the page.
        onMouseDown={(e) => paper && e.button === 1 && e.preventDefault()}
        onClickCapture={(e) => {
          if (dropped.current) e.stopPropagation();
          dropped.current = false;
        }}
        onClick={(e) => {
          if (zoom === 1 && e.target === svgRef.current && !e.shiftKey) onSelect(undefined);
        }}
      >
        {paper && (
          <>
            <pattern id="sch-dots" width={20} height={20} x={-10} y={-10} patternUnits="userSpaceOnUse">
              <circle cx={10} cy={10} r={1} />
            </pattern>
            <rect className="sch-dots" x={-4000} y={-4000} width={8000} height={8000} />
          </>
        )}
        {drawing.parts
          .filter((g) => g.key === asked)
          .map((g) => (
            <rect key="asked" className="sch-ask" rx={14} {...around(g, 10)} />
          ))}
        {drawing.wires.map((wire, i) => {
          const sel = selection?.kind === 'wire' && selection.index === i;
          // The rest of what it joins shows too.
          const joined = !sel && wire.net === selWire?.net;
          const pts = wire.points.map((p) => `${p.x},${p.y}`).join(' ');
          return (
            <g key={i} className="sch-hitable" data-ink="" data-pin={wire.pins[0]} onClick={() => (connecting ? onPickPin(wire.pins[0]) : onSelect({ kind: 'wire', index: i }))}>
              <polyline points={pts} className={wire.doubt !== undefined ? 'sch-doubt' : sel ? 'sch-wire-sel' : joined ? 'sch-wire-net' : undefined} />
              <polyline points={pts} className="sch-wire-hit" />
            </g>
          );
        })}
        {/* Where the legs of the part asked about go, over their wires, as far as its ring reaches. */}
        {along.stretches.map((s, i) => {
          // A doubted or selected wire, or one joined to the selected one, keeps its own look.
          const wire = drawing.wires[s.wire];
          if (wire.doubt !== undefined || wire.net === selWire?.net) return null;
          return <polyline key={`ask${i}`} points={s.points.map((p) => `${p.x},${p.y}`).join(' ')} className="sch-wire-ask" />;
        })}
        {drawing.dots.map((d, i) => (
          <circle key={i} cx={d.x} cy={d.y} r={3} className="sch-dot" data-ink="" />
        ))}
        {drawing.terminals.map((t) => (
          <g key={t.pin} className={`sch-hitable${selection?.kind === 'name' && selection.pin === t.pin ? ' sch-selected' : along.terminals.has(t.pin) ? ' sch-mark-ask' : ''}`} data-ink="" data-pin={t.pin} onClick={() => (connecting ? onPickPin(t.pin) : onSelect({ kind: 'name', pin: t.pin }))}>
            <Terminal t={t} />
            <path className="sch-wire-hit" d={`M${t.points[0].x} ${t.points[0].y}L${t.points[1].x} ${t.points[1].y}`} />
          </g>
        ))}
        {drawing.supplies.map((s, i) => {
          const sel = selection?.kind === 'supply' && selection.pin === s.pin;
          return (
            <g key={i} className={`sch-hitable${sel ? ' sch-selected' : along.supplies.has(i) ? ' sch-mark-ask' : ''}`} data-ink="" data-pin={s.pin} onClick={() => (connecting ? onPickPin(s.pin) : onSelect({ kind: 'supply', pin: s.pin }))}>
              <Supply s={s} />
              {s.side ? (
                <rect className="sch-hit" x={s.at.x + (s.side < 0 ? -40 : 2)} y={s.at.y - 10} width={38} height={20} />
              ) : (
                <rect className="sch-hit" x={s.at.x - 12} y={s.at.y + (s.dir < 0 ? -26 : -2)} width={24} height={28} />
              )}
            </g>
          );
        })}
        {drawing.parts.map((g) => {
          const isSel = selPart === g.part.ref || selKeys.includes(g.key);
          return (
            <g
              key={g.key}
              data-key={g.key}
              data-ink=""
              className={`sch-part sch-hitable${isSel ? ' sch-selected' : ''}${g.key === asked ? ' sch-asked' : ''}`}
              onClick={(e) => {
                if (paper && onToggle && e.shiftKey && !connecting) return onToggle(g.key);
                if (!connecting || paper) onSelect({ kind: 'part', ref: g.part.ref, key: g.key });
              }}
            >
              <PartSymbol g={g} drawing={drawing} />
              {paper && lettered(g).map((p) => <LegLetter key={p.id} p={p} />)}
              {/* A generous invisible target, so a finger can hit small symbols. */}
              <rect className="sch-hit" x={g.box.minX - 8} y={g.box.minY - 8} width={g.box.maxX - g.box.minX + 16} height={g.box.maxY - g.box.minY + 16} />
            </g>
          );
        })}
        <OpenEnds at={drawing.open} />
        {/* A dot at the top right of each part with a finding: calm, beside the part, so that the
            part asked about and the one selected keep their own look. */}
        {flagged &&
          drawing.parts
            .filter((g) => flagged[g.part.ref] && !g.key.endsWith('/power'))
            .map((g) => <circle key={`flag ${g.key}`} className="sch-flag" data-group={flagged[g.part.ref]} cx={g.box.maxX + 4} cy={g.box.minY - 4} r={3.5} />)}
        {boxed && (
          <rect
            className="sch-lasso"
            x={Math.min(boxed.from.x, boxed.to.x)}
            y={Math.min(boxed.from.y, boxed.to.y)}
            width={Math.abs(boxed.to.x - boxed.from.x)}
            height={Math.abs(boxed.to.y - boxed.from.y)}
          />
        )}
        {badges &&
          drawing.pins
            .filter((p) => badges.includes(p.id))
            .map((p) => (
              <g key={p.id} className="sch-badge">
                <circle cx={p.at.x} cy={p.at.y} r={8} />
                <text x={p.at.x} y={p.at.y + 3.6} textAnchor="middle">
                  {p.name}
                </text>
              </g>
            ))}
        {/* Legs without a wire show that there is something to do. */}
        {paper &&
          drawing.pins.map((p) => {
            const [from, over] = [connectFrom === p.id || (pulled && wiring.current?.from === p.id), pulled?.over === p.id || hover === p.id];
            if (!from && !over && (badges?.includes(p.id) || (!connecting && wired.has(p.id)))) return null;
            return <circle key={p.id} cx={p.at.x} cy={p.at.y} r={over ? 6.5 : connecting || from ? 5 : 3.6} className={`sch-leg${from || over ? ' sch-pin-from' : ''}`} />;
          })}
        {/* The leg a wire starts from, so that it can be told from the others. */}
        {paper &&
          drawing.pins
            .filter((p) => p.id === connectFrom)
            .map((p) => <circle key={p.id} cx={p.at.x} cy={p.at.y} r={11} className="sch-from-ring" />)}
        {which &&
          drawing.pins
            .filter((p) => which.legs.includes(p.id))
            .map((p) => <circle key={p.id} cx={p.at.x} cy={p.at.y} r={7} className="sch-which" />)}
        {pulled && <path className="sch-pulled" d={`M${pulled.from.x} ${pulled.from.y}L${pulled.to.x} ${pulled.to.y}`} />}
        {connecting &&
          !paper &&
          drawing.pins.map((p) => (
            <g key={p.id} className="sch-hitable" onClick={() => onPickPin(p.id)}>
              <circle cx={p.at.x} cy={p.at.y} r={5} className={`sch-pin-target${connectFrom === p.id ? ' sch-pin-from' : ''}`} />
              <circle cx={p.at.x} cy={p.at.y} r={11} className="sch-hit" />
            </g>
          ))}
      </svg>
      {which && (
        <div ref={card} className="which-leg" role="group" aria-label="Which leg?" style={which.right ? { left: which.x + 30 } : { right: `calc(100% - ${which.x - 30}px)` }}>
          <div className="which-head">
            <strong>Which leg?</strong>
            <button className="which-close" aria-label="None of them" onClick={() => setWhich(undefined)}>
              <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                <path d="M3 3l8 8M11 3l-8 8" />
              </svg>
            </button>
          </div>
          {which.legs.map((id) => {
            const number = drawing.pins.find((p) => p.id === id)?.number;
            return (
              <button
                key={id}
                onClick={() => {
                  setWhich(undefined);
                  which.then(id);
                }}
              >
                {number !== undefined && <b>{number}</b>}
                {legName?.(id) ?? id}
              </button>
            );
          })}
        </div>
      )}
      <div className="sch-zoom" role="group" aria-label="Zoom">
        <button onClick={() => zoomBy(1.4)} aria-label="Zoom in">+</button>
        <button onClick={() => zoomBy(1 / 1.4)} disabled={zoom === 1} aria-label="Zoom out">−</button>
        <button onClick={fit} disabled={zoom === 1}>Fit</button>
      </div>
    </div>
  );
}
