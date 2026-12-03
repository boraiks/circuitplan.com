import { GATES } from '../../../core/src/catalog.ts';
import type { Gate } from '../../../core/src/catalog.ts';
import type { PartKind } from '../../../core/src/circuit.ts';
import { DEVICE_SYMBOLS } from '../../../core/src/devices.ts';
import type { DeviceSymbol } from '../../../core/src/devices.ts';
import { DeviceDrawing, GateShape, Supply, Symbol } from './Schematic.tsx';
import type { PartGeo, SupplyMark } from './schematic.ts';

export type IconName = Exclude<PartKind, 'ic'> | DeviceSymbol | Gate | 'chip' | 'three' | 'ground' | 'plus' | 'minus';

const isDevice = (name: IconName) => (DEVICE_SYMBOLS as readonly string[]).includes(name);
const mark = (kind: SupplyMark['kind']): SupplyMark => ({ pin: '', at: { x: 0, y: kind === 'pos' ? 14 : -12 }, kind, label: '', dir: kind === 'pos' ? -1 : 1 });

function Drawn({ name }: { name: IconName }) {
  if (name === 'ground') return <Supply s={mark('gnd')} />;
  if (name === 'plus') return <Supply s={mark('pos')} />;
  if (name === 'minus') return <Supply s={mark('neg')} />;
  if (name === 'chip') return <path d="M-16 -22H16V22H-16ZM-16 -12H-28M-16 0H-28M-16 12H-28M16 -12H28M16 0H28M16 12H28" />;
  // A regulator or a sensor: a box with three legs.
  if (name === 'three') return <path d="M-18 -16H18V14H-18ZM-18 -2H-30M18 -2H30M0 14V28" />;
  if (name === 'display') return <path d="M-16 -24H16V24H-16ZM-7 -15H7V15H-7ZM-7 0H7" />;
  if (name === 'opamp') return <path d="M-22 -24L22 0L-22 24ZM-22 -12H-32M-22 12H-32M22 0H32M-17 -10h7M-17 10h7M-13.5 6.5v7" />;
  if (GATES.includes(name as Gate)) return <GateShape gate={name as Gate} />;
  // The symbols only look at what kind of part it is.
  const g = { part: { ref: '', kind: name }, pins: [], symbol: isDevice(name) ? name : undefined } as unknown as PartGeo;
  return g.symbol ? <DeviceDrawing g={g} /> : <Symbol g={g} />;
}

// How a part is drawn on a schematic, small.
export const WireIcon = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d="M3 11.2V4H13V8.8" />
    <circle cx="3" cy="12.8" r="1.6" />
    <circle cx="13" cy="10.4" r="1.6" />
  </svg>
);

export function PartIcon({ name }: { name: IconName }) {
  return (
    <svg className="sch part-icon" viewBox="-34 -32 68 64" aria-hidden="true">
      <Drawn name={name} />
    </svg>
  );
}
