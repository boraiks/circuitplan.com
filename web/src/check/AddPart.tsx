import { useState } from 'react';
import type { CatalogEntry } from '../../../core/src/catalog.ts';
import type { PartKind } from '../../../core/src/circuit.ts';
import { voltsName } from '../../../core/src/edit.ts';
import { parseValue } from '../../../core/src/values.ts';
import { catalog } from '../data.ts';
import { groups } from '../parts/library.ts';
import { isPhone } from '../phone.ts';
import { PartIcon, WireIcon } from './PartIcon.tsx';
import type { IconName } from './PartIcon.tsx';

export interface NewPart {
  kind: PartKind;
  value?: string;
  entry?: CatalogEntry;
}

export const LED_COLORS = ['red', 'green', 'yellow', 'blue', 'white'];

interface Item {
  id: string;
  label: string;
  // A few words under the name.
  about?: string;
  icon: IconName;
  // Other words people look for it with.
  also?: string;
  part?: NewPart;
  // A supply.
  volts?: number;
}

const BASIC: Item[] = [
  { id: 'resistor', label: 'Resistor', icon: 'resistor', also: 'ohm', part: { kind: 'resistor' } },
  { id: 'capacitor', label: 'Ceramic capacitor', icon: 'capacitor', also: 'cap condenser', part: { kind: 'capacitor' } },
  { id: 'capacitor-polarized', label: 'Electrolytic capacitor', icon: 'capacitor-polarized', also: 'cap condenser polarized', part: { kind: 'capacitor-polarized' } },
  { id: 'led', label: 'LED', icon: 'led', also: 'light lamp diode', part: { kind: 'led', value: 'red' } },
  { id: 'diode', label: 'Diode', icon: 'diode', also: 'rectifier 1N4148 1N4007', part: { kind: 'diode' } },
  { id: 'zener', label: 'Zener diode', icon: 'zener', also: 'regulator', part: { kind: 'zener' } },
];

const ALSO: Record<string, string> = {
  potentiometer: 'pot trimmer trimpot variable resistor knob',
  button: 'switch pushbutton',
  buzzer: 'beeper speaker sounder',
  transistor: 'bjt',
  display: 'seven segment digit led',
  opamp: 'operational amplifier',
  not: 'not gate',
};
// "SN74LS00N" is also the 7400.
const alsoOf = (e: CatalogEntry): string => `${e.manufacturer} ${ALSO[e.family ?? ''] ?? ''} ${ALSO[e.gate ?? ''] ?? ''} ${e.partNumber.replace(/^SN74LS(\d+).*$/, '74$1 74LS$1')}`;

const iconOf = (e: CatalogEntry): IconName => {
  if (e.family === 'transistor') return /pnp/i.test(e.description) ? 'pnp' : 'npn';
  return e.family ?? e.gate ?? 'chip';
};

// Everything in the catalog that may be built, in the groups of the parts page.
const GROUPS: { name: string; items: Item[] }[] = groups
  .map((g) => ({
    name: g.name,
    items: [
      ...(g.name === 'Basics' ? BASIC : []),
      ...g.items.flatMap((i): Item[] => {
        const entry = i.chip && catalog.entry(i.chip.id);
        return entry ? [{ id: entry.id, label: i.name, about: g.name === 'Basics' ? undefined : i.short, icon: iconOf(entry), also: alsoOf(entry), part: { kind: 'ic', entry } }] : [];
      }),
    ],
  }))
  .filter((g) => g.items.length > 0);

// "5", "+5 V", "-12v", "3,3" to volts.
export function parseVolts(text: string): number | undefined {
  const m = /^([+-]?\d+(?:[.,]\d+)?)\s*v?$/i.exec(text.trim().replace('\u2212', '-'));
  const volts = m ? Number(m[1].replace(',', '.')) : NaN;
  return Number.isFinite(volts) && Math.abs(volts) <= 60 ? volts : undefined;
}

// What is wrong with a value, if anything.
export function valueProblem(kind: PartKind, value: string, entry?: CatalogEntry): string | undefined {
  if (!value.trim()) return 'Enter a value first.';
  if (kind === 'led' || kind === 'zener' || (kind === 'ic' && entry?.family !== 'potentiometer')) return undefined;
  if (parseValue(value) !== undefined) return undefined;
  return kind === 'resistor' || kind === 'ic' ? 'Try a value like 470, 4k7 or 1M.' : 'Try a value like 100n, 10u or 22p.';
}

const bare = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

// Every word has to be in it somewhere: "op amp", "opamp" and "OP-AMP" find the same parts.
// Names that begin with what was typed come first, then words that do: OR before NOR.
function find(items: Item[], text: string): Item[] {
  const words = text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  if (!words.length) return [];
  const all = bare(text);
  return items
    .flatMap((i) => {
      const name = bare(`${i.label} ${i.id}`);
      const text = `${i.label} ${i.id} ${i.about ?? ''} ${i.part?.entry?.description ?? ''} ${i.also ?? ''}`.toLowerCase();
      const everything = bare(text);
      if (!everything.includes(all) && !words.every((w) => everything.includes(w))) return [];
      return [{ i, rank: bare(i.label).startsWith(all) ? 0 : name.includes(all) ? 1 : words.every((w) => text.split(/[^a-z0-9]+/).some((x) => x.startsWith(w))) ? 2 : 3 }];
    })
    .sort((a, b) => a.rank - b.rank)
    .map((x) => x.i);
}

interface Props {
  // The supplies there are already.
  volts: number[];
  onAdd: (p: NewPart) => void;
  onSupply: (volts: number) => void;
  // A phone has one button for parts and wires.
  onWire?: () => void;
  // Without it, the list is always there.
  onCancel?: () => void;
  // A part or a supply that the mouse takes out of the list.
  onGrab?: (grabbed: Grabbed, e: React.PointerEvent) => void;
}

export interface Grabbed {
  icon: IconName;
  part?: NewPart;
  volts?: number;
}

export function AddPart({ volts, onAdd, onSupply, onWire, onCancel, onGrab }: Props) {
  const [text, setText] = useState('');
  // The voltage of a new supply, while it is being typed.
  const [typed, setTyped] = useState<string>();
  const [wrong, setWrong] = useState(false);

  const power: Item[] = [
    ...volts.map((v): Item => ({ id: `v${v}`, label: v === 0 ? 'Ground' : voltsName(v), icon: v === 0 ? 'ground' : v < 0 ? 'minus' : 'plus', also: v === 0 ? 'gnd earth 0v' : 'supply power vcc battery voltage', volts: v })),
    { id: 'supply', label: 'Another supply', icon: 'plus', also: 'power vcc vdd battery voltage' },
  ];
  const all = [...GROUPS, { name: 'Power', items: power }];
  const results = find(all.flatMap((g) => g.items), text);
  const searching = text.trim() !== '';

  const pick = (i: Item) => {
    if (i.part) onAdd(i.part);
    else if (i.volts !== undefined) onSupply(i.volts);
    else setTyped('');
  };
  const addSupply = () => {
    const v = parseVolts(typed ?? '');
    if (v === undefined) return setWrong(true);
    onSupply(v);
  };
  const tiles = (items: Item[]) => (
    <div className="tiles">
      {items.map((i) => (
        <button key={i.id} className="tile" onClick={() => pick(i)} onPointerDown={(e) => onGrab && e.pointerType === 'mouse' && e.button === 0 && (i.part || i.volts !== undefined) && onGrab(i, e)}>
          <PartIcon name={i.icon} />
          <span>
            {i.label}
            {i.about && <small>{i.about}</small>}
          </span>
        </button>
      ))}
    </div>
  );

  if (typed !== undefined) {
    return (
      <div className="editor">
        <div className="editor-title">
          <strong>Another supply</strong>
          <span>How many volts?</span>
        </div>
        <label className="field">
          <span>Voltage</span>
          <input
            className="mono"
            value={typed}
            placeholder="5 V"
            autoFocus
            onChange={(e) => {
              setTyped(e.target.value);
              setWrong(false);
            }}
            onKeyDown={(e) => e.key === 'Enter' && addSupply()}
          />
        </label>
        {wrong && <div className="field-error">Enter a voltage like 5, 9 or -12.</div>}
        <button className="btn next" onClick={addSupply}>
          Next
        </button>
        <div className="editor-more">
          <button onClick={() => setTyped(undefined)}>Back to all parts</button>
        </div>
      </div>
    );
  }

  return (
    <div className="editor add-part">
      <div className="editor-head">
        <strong>Add a part</strong>
        {onCancel && (
          <button className="btn small" onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
      <div className="search">
        <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
          <circle cx="7.75" cy="7.75" r="4.75" />
          <path d="M11.4 11.4L15.5 15.5" />
        </svg>
        <input
          type="search"
          value={text}
          placeholder="Search, like 555 or op-amp"
          aria-label="Search parts"
          autoComplete="off"
          // On a phone the keyboard would cover the list.
          autoFocus={!isPhone()}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && results[0] && pick(results[0])}
        />
      </div>
      {searching ? (
        results.length > 0 ? (
          tiles(results)
        ) : (
          <div className="detail">
            Nothing found for "{text.trim()}". Try a shorter word. A chip that isn't in our list can't be built yet.
          </div>
        )
      ) : (
        <>
          {onWire && (
            <button className="tile add-wire" onClick={onWire}>
              <WireIcon />
              <span>
                A wire
                <small>From one leg to another</small>
              </span>
            </button>
          )}
          {all.map((g) => (
            <div key={g.name} className="kind-group" role="group" aria-label={g.name}>
              <div className="kind-name">{g.name}</div>
              {tiles(g.items)}
            </div>
          ))}
        </>
      )}
    </div>
  );
}
