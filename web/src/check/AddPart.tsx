import { useEffect, useRef, useState } from 'react';
import { drawnAs } from '../../../core/src/catalog.ts';
import type { CatalogEntry } from '../../../core/src/catalog.ts';
import type { PartKind } from '../../../core/src/circuit.ts';
import { legsDiffer, symbolOf } from '../../../core/src/devices.ts';
import { voltsName } from '../../../core/src/edit.ts';
import { catalog } from '../data.ts';
import { basicFindable, closest, find, libraryFindable, meansWire, supplyFindable } from '../parts/find.ts';
import type { Findable } from '../parts/find.ts';
import { ALL, KindIcon } from '../parts/KindIcon.tsx';
import { groups } from '../parts/list.ts';
import { isPhone } from '../phone.ts';
import { mostUsed } from './mostUsed.ts';
import { PartIcon as SmallPicture } from '../build/PartIcon.tsx';
import { PartIcon } from './PartIcon.tsx';
import type { IconName } from './PartIcon.tsx';
import { parseVolts } from './value.ts';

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
  // How it is searched for.
  find?: Findable;
  part?: NewPart;
  // A supply.
  volts?: number;
  // What a power button does, said in full.
  title?: string;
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
).map(([kind, label]) => ({ id: kind, label, icon: kind, find: basicFindable(kind, label), part: kind === 'led' ? { kind, value: 'red' } : { kind } }));

// A battery is power, so it sits with the supplies; it is found by searching too.
const BATTERY: Item = {
  id: 'battery',
  label: 'Battery',
  icon: 'battery',
  title: 'A battery: a part with a plus and a minus leg',
  find: { id: 'battery', name: 'Battery', words: 'cell cells power supply AA 4xAA 9V holder box pack robot car', common: true },
  part: { kind: 'battery' },
};

const iconOf = (e: CatalogEntry): IconName => symbolOf(e) ?? (e.family && e.family !== 'dipswitch' && e.family !== 'module' ? 'three' : e.gate ? drawnAs(e.gate) : 'chip');

// Everything in the catalog that may be built, in the groups of the parts page.
const GROUPS: { name: string; items: Item[] }[] = groups
  .map((g) => ({
    name: g.name,
    items: [
      ...(g.name === 'Basics' ? BASIC : []),
      ...g.items.flatMap((i): Item[] => {
        const entry = i.chip && catalog.entry(i.chip.id);
        return entry ? [{ id: entry.id, label: i.name, about: g.name === 'Basics' ? undefined : i.short, icon: iconOf(entry), find: libraryFindable(i), part: { kind: 'ic', entry } }] : [];
      }),
    ],
  }))
  .filter((g) => g.items.length > 0);
const EVERY = [...GROUPS.flatMap((g) => g.items), BATTERY];
// Brings a kind's button to the middle of its strip, which scrolls down a wide screen and
// sideways on a phone, so that the one picked is never left at the strip's edge.
function intoMiddle(button: HTMLElement, glide = true): void {
  const strip = button.parentElement;
  if (!strip) return;
  const smooth = glide && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const [b, s] = [button.getBoundingClientRect(), strip.getBoundingClientRect()];
  strip.scrollTo({
    top: strip.scrollTop + b.top - s.top - (strip.clientHeight - b.height) / 2,
    left: strip.scrollLeft + b.left - s.left - (strip.clientWidth - b.width) / 2,
    behavior: smooth ? 'smooth' : 'auto',
  });
}

// Those used most, first of all, in tiles of their own. A chip or a transistor has its part number
// under it, to say which one it is.
const MOST: Item[] = mostUsed(EVERY).map((i) => {
  const entry = i.part?.entry;
  return { ...i, about: entry && (!entry.family || legsDiffer(entry.family)) ? entry.partNumber : undefined };
});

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
// A list that has just come back, where a button was pressed, takes no click or tap for so long:
// a second click meant for that button would add a part.
const SETTLE_MS = 450;
// Those that were opened stay open, and the kind that was picked stays picked: the list
// comes and goes with every part.
let wasOpened: string[] = [];
let wasKind = ALL;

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
  // The kind that was picked last time is in sight when the list opens.
  const kinds = useRef<HTMLElement>(null);
  useEffect(() => {
    const picked = kinds.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (picked) intoMiddle(picked, false);
  }, []);
  const pickKind = (k: string) => {
    setText('');
    setKind((wasKind = k));
  };

  // Every circuit needs power, so it is always at hand, above the parts.
  const power: Item[] = [
    ...volts.map(
      (v): Item => ({
        id: `v${v}`,
        label: v === 0 ? 'Ground' : voltsName(v),
        icon: v === 0 ? 'ground' : v < 0 ? 'minus' : 'plus',
        volts: v,
        title: v === 0 ? 'Join a leg to ground' : `Join a leg to ${voltsName(v)}`,
        find: supplyFindable(v, v === 0 ? 'Ground' : voltsName(v)),
      }),
    ),
    BATTERY,
    { id: 'supply', label: 'Other', icon: 'plus', title: 'A supply of another voltage', find: supplyFindable(undefined, 'Other voltage') },
  ];
  // Supplies are found too: someone looking for ground finds it.
  const searchable = [...power.filter((i) => i !== BATTERY), ...EVERY];
  const findable = (i: Item) => i.find ?? { id: i.id, name: i.label, words: '' };
  const results = find(searchable, text, findable);
  const searching = text.trim() !== '';
  const wire = searching && meansWire(text);
  const near = searching && !results.length && !wire ? closest(searchable, text, findable) : [];
  const shown = kind === ALL ? GROUPS : GROUPS.filter((g) => g.name === kind);

  const shownAt = useRef(performance.now());
  const pick = (i: Item) => {
    if (i.part) onAdd(i.part);
    else if (i.volts !== undefined) onSupply(i.volts);
    else setTyped('');
  };
  // A click from a key is always meant.
  const tap = (i: Item) => (e: React.MouseEvent) => (e.detail === 0 || performance.now() - shownAt.current > SETTLE_MS) && pick(i);
  const addSupply = () => {
    const v = parseVolts(typed ?? '');
    if (v === undefined) return setWrong(true);
    onSupply(v);
  };
  const grab = (i: Item) => (e: React.PointerEvent) => onGrab && e.pointerType === 'mouse' && e.button === 0 && (i.part || i.volts !== undefined) && onGrab(i, e);
  // Found by a search, each says what it is: no one has to know part numbers.
  const tiles = (items: Item[], said = false, className = 'tiles') => (
    <div className={className}>
      {items.map((i) => (
        <button
          key={i.id}
          className="tile"
          aria-label={said && (i.about ?? i.title) ? `${i.label}: ${i.about ?? i.title}` : i.label}
          title={said ? undefined : (i.about ?? i.title)}
          onClick={tap(i)}
          onPointerDown={grab(i)}
        >
          {i.part?.entry?.package.board ? (
            <span className="tile-pic">
              <SmallPicture item={{ kind: 'module', board: { ...i.part.entry.package.board, pins: i.part.entry.package.pins } }} size={44} />
            </span>
          ) : (
            <PartIcon name={i.icon} />
          )}
          <span>
            {breakable(i.label)}
            {said && (i.about ?? i.title) && <small>{i.about ?? i.title}</small>}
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
          placeholder="Search, like LED, button or 555"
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
          <button key={i.id} title={i.title} aria-label={i.id === 'supply' ? 'Other voltage' : i.volts ? `${i.label} supply` : i.label} onClick={tap(i)} onPointerDown={grab(i)}>
            <PartIcon name={i.icon} />
            {i.label}
          </button>
        ))}
      </div>
      <div className="add-body">
        <nav className="add-kinds" role="group" aria-label="Kind of part" ref={kinds}>
          {[ALL, ...GROUPS.map((g) => g.name)].map((k) => (
            <button
              key={k}
              aria-pressed={!searching && k === kind}
              onClick={(e) => {
                pickKind(k);
                intoMiddle(e.currentTarget);
              }}
            >
              <span className="add-kind-icon">
                <KindIcon kind={k} />
              </span>
              {k}
            </button>
          ))}
        </nav>
        <div className="add-list">
          {searching ? (
            <>
              {wire && <div className="detail add-told">A wire is not in this list. Tap a leg in the drawing, then the leg it goes to: the wire is drawn for you.</div>}
              {results.length > 0
                ? tiles(results, true)
                : !wire && (
                    <>
                      <div className="detail add-told">
                        Nothing found for "{text.trim()}". {near.length ? 'Is it one of these?' : 'Try another word, like resistor, LED or button, or pick a kind of part.'}
                        {!near.length && ' A chip that is not in our list cannot be built yet.'}
                      </div>
                      {near.length > 0 && tiles(near, true)}
                    </>
                  )}
            </>
          ) : (
            <>
              {kind === ALL && (
                <div className="kind-group" role="group" aria-label="Used most">
                  <div className="kind-name">Used most</div>
                  {tiles(MOST, true, 'tiles most-used')}
                </div>
              )}
              {shown.map((g) => {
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
              })}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
