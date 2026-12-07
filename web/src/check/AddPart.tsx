import { useState } from 'react';
import { drawnAs } from '../../../core/src/catalog.ts';
import type { CatalogEntry } from '../../../core/src/catalog.ts';
import type { PartKind } from '../../../core/src/circuit.ts';
import { symbolOf } from '../../../core/src/devices.ts';
import { voltsName } from '../../../core/src/edit.ts';
import { parseValue } from '../../../core/src/values.ts';
import { catalog } from '../data.ts';
import { find } from '../parts/find.ts';
import { ALL, KindIcon } from '../parts/KindIcon.tsx';
import { BASIC_ALSO } from '../parts/library.ts';
import { groups } from '../parts/list.ts';
import { isPhone } from '../phone.ts';
import { PartIcon } from './PartIcon.tsx';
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

const BASIC: Item[] = (
  [
    ['resistor', 'Resistor'],
    ['capacitor', 'Ceramic capacitor'],
    ['capacitor-polarized', 'Electrolytic capacitor'],
    ['inductor', 'Inductor'],
    ['led', 'LED'],
    ['diode', 'Diode'],
    ['zener', 'Zener diode'],
    ['photoresistor', 'Photoresistor (LDR)'],
    ['thermistor', 'Thermistor'],
    ['diac', 'Diac'],
    ['photodiode', 'Photodiode'],
    ['phototransistor', 'Phototransistor'],
    ['microphone', 'Electret microphone'],
    ['lamp', 'Lamp'],
  ] as const
).map(([kind, label]) => ({ id: kind, label, icon: kind, also: BASIC_ALSO[kind], part: kind === 'led' ? { kind, value: 'red' } : { kind } }));

// A battery is power, so it sits with the supplies; it is found by searching too.
const BATTERY: Item = { id: 'battery', label: 'Battery', icon: 'battery', also: 'cell power supply AA 9V', part: { kind: 'battery' } };

const iconOf = (e: CatalogEntry): IconName => symbolOf(e) ?? (e.family && e.family !== 'dipswitch' ? 'three' : e.gate ? drawnAs(e.gate) : 'chip');

// Everything in the catalog that may be built, in the groups of the parts page.
const GROUPS: { name: string; items: Item[] }[] = groups
  .map((g) => ({
    name: g.name,
    items: [
      ...(g.name === 'Basics' ? BASIC : []),
      ...g.items.flatMap((i): Item[] => {
        const entry = i.chip && catalog.entry(i.chip.id);
        return entry ? [{ id: entry.id, label: i.name, about: g.name === 'Basics' ? undefined : i.short, icon: iconOf(entry), also: i.also, part: { kind: 'ic', entry } }] : [];
      }),
    ],
  }))
  .filter((g) => g.items.length > 0);

// Where a long word may break in a narrow tile, with a hyphen: browsers on Windows do not
// hyphenate by themselves.
const BREAKS: Record<string, string> = {
  Phototransistor: 'Photo\u00adtransistor',
  Photoresistor: 'Photo\u00adresistor',
  Photodiode: 'Photo\u00addiode',
  Potentiometer: 'Potentio\u00admeter',
  Electrolytic: 'Electro\u00adlytic',
  microphone: 'micro\u00adphone',
  Thermistor: 'Ther\u00admistor',
};
const breakable = (label: string): string => label.replace(/[A-Za-z]{10,}/g, (word) => BREAKS[word] ?? word);

// A group with more than this starts with its first few, those used most.
const LONG = 8;
const FIRST = 6;
// Those that were opened stay open, and the kind that was picked stays picked: the list
// comes and goes with every part.
let wasOpened: string[] = [];
let wasKind = ALL;

// "5", "+5 V", "-12v", "3,3" to volts.
export function parseVolts(text: string): number | undefined {
  const m = /^([+-]?\d+(?:[.,]\d+)?)\s*v?$/i.exec(text.trim().replace('\u2212', '-'));
  const volts = m ? Number(m[1].replace(',', '.')) : NaN;
  return Number.isFinite(volts) && Math.abs(volts) <= 60 ? volts : undefined;
}

// What is wrong with a value, if anything.
export function valueProblem(kind: PartKind, value: string, entry?: CatalogEntry): string | undefined {
  if (kind === 'battery' || kind === 'lamp') {
    if (!value.trim()) return kind === 'battery' ? 'Enter the voltage written on your battery.' : undefined;
    return (parseVolts(value) ?? 0) > 0 ? undefined : 'Try a voltage like 9V, 4.5V or 1.5V.';
  }
  if (!value.trim()) return 'Enter a value first.';
  if (kind === 'led' || kind === 'zener' || (kind === 'ic' && entry?.family !== 'potentiometer')) return undefined;
  if (parseValue(value) !== undefined) return undefined;
  if (kind === 'inductor') return 'Try a value like 100u, 1m or 10m.';
  return kind === 'capacitor' || kind === 'capacitor-polarized' ? 'Try a value like 100n, 10u or 22p.' : 'Try a value like 470, 4k7 or 1M.';
}

interface Props {
  // The supplies there are already.
  volts: number[];
  onAdd: (p: NewPart) => void;
  onSupply: (volts: number) => void;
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

export function AddPart({ volts, onAdd, onSupply, onCancel, onGrab }: Props) {
  const [text, setText] = useState('');
  // The voltage of a new supply, while it is being typed.
  const [typed, setTyped] = useState<string>();
  const [wrong, setWrong] = useState(false);
  // The long groups that are shown in full.
  const [opened, setOpened] = useState(wasOpened);
  const open = (group: string) => setOpened((wasOpened = [...wasOpened, group]));
  const [kind, setKind] = useState(() => (GROUPS.some((g) => g.name === wasKind) ? wasKind : ALL));
  const pickKind = (k: string) => {
    setText('');
    setKind((wasKind = k));
  };

  // Every circuit needs power, so it is always at hand, above the parts.
  const power: Item[] = [
    ...volts.map((v): Item => ({ id: `v${v}`, label: v === 0 ? 'Ground' : voltsName(v), icon: v === 0 ? 'ground' : v < 0 ? 'minus' : 'plus', volts: v })),
    BATTERY,
    { id: 'supply', label: 'Other', icon: 'plus' },
  ];
  const results = find([...GROUPS.flatMap((g) => g.items), BATTERY], text, (i) => ({ id: i.id, name: i.label, words: `${i.about ?? ''} ${i.also ?? ''}` }));
  const searching = text.trim() !== '';
  const shown = kind === ALL ? GROUPS : GROUPS.filter((g) => g.name === kind);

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
  const grab = (i: Item) => (e: React.PointerEvent) => onGrab && e.pointerType === 'mouse' && e.button === 0 && (i.part || i.volts !== undefined) && onGrab(i, e);
  const tiles = (items: Item[]) => (
    <div className="tiles">
      {items.map((i) => (
        <button key={i.id} className="tile" title={i.about} onClick={() => pick(i)} onPointerDown={grab(i)}>
          <PartIcon name={i.icon} />
          <span>{breakable(i.label)}</span>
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
      <div className="power" role="group" aria-label="Power">
        <span className="power-name">Power</span>
        {power.map((i) => (
          <button key={i.id} title={i.volts === undefined ? 'A supply of another voltage' : undefined} onClick={() => pick(i)} onPointerDown={grab(i)}>
            <PartIcon name={i.icon} />
            {i.label}
          </button>
        ))}
      </div>
      <div className="add-body">
        <nav className="add-kinds" role="group" aria-label="Kind of part">
          {[ALL, ...GROUPS.map((g) => g.name)].map((k) => (
            <button key={k} aria-pressed={!searching && k === kind} onClick={() => pickKind(k)}>
              <span className="add-kind-icon">
                <KindIcon kind={k} />
              </span>
              {k}
            </button>
          ))}
        </nav>
        <div className="add-list">
          {searching ? (
            results.length > 0 ? (
              tiles(results)
            ) : (
              <div className="detail">
                Nothing found for "{text.trim()}". Try a shorter word. A chip that isn't in our list can't be built yet.
              </div>
            )
          ) : (
            shown.map((g) => {
              // All of a kind when it is picked; with all kinds, a long one starts short.
              const short = kind === ALL && g.name !== 'Basics' && g.items.length > LONG && !opened.includes(g.name);
              return (
                <div key={g.name} className="kind-group" role="group" aria-label={g.name}>
                  <div className="kind-name">
                    {g.name} <span>{g.items.length}</span>
                  </div>
                  {tiles(short ? g.items.slice(0, FIRST) : g.items)}
                  {short && (
                    <button className="kind-more" onClick={() => open(g.name)}>
                      {g.items.length - FIRST} more
                    </button>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
