import { useState } from 'react';
import type { CatalogEntry } from '../../../core/src/catalog.ts';
import type { PartKind } from '../../../core/src/circuit.ts';
import { parseValue } from '../../../core/src/values.ts';
import { catalog } from '../data.ts';
import { groups } from '../parts/library.ts';

export interface NewPart {
  kind: PartKind;
  value?: string;
  entry?: CatalogEntry;
}

export const LED_COLORS = ['red', 'green', 'yellow', 'blue', 'white'];

interface Item {
  id: string;
  label: string;
  // The value it is asked for, if it has one.
  example?: string;
  // Or the ones to choose from.
  values?: string[];
  part?: { kind: PartKind; entry?: CatalogEntry };
}

const BASIC: Item[] = [
  { id: 'resistor', label: 'Resistor', example: '10k', part: { kind: 'resistor' } },
  { id: 'capacitor', label: 'Ceramic capacitor', example: '100n', part: { kind: 'capacitor' } },
  { id: 'capacitor-polarized', label: 'Electrolytic capacitor', example: '10u', part: { kind: 'capacitor-polarized' } },
  { id: 'led', label: 'LED', values: LED_COLORS, part: { kind: 'led' } },
  { id: 'diode', label: 'Diode', part: { kind: 'diode' } },
  { id: 'zener', label: 'Zener diode', example: '5V1', part: { kind: 'zener' } },
];

// Everything in the catalog that may be built, in the groups of the parts page.
const GROUPS: { name: string; items: Item[] }[] = [
  ...groups.map((g) => ({
    name: g.name,
    items: [
      ...(g.name === 'Basics' ? BASIC : []),
      ...g.items.flatMap((i): Item[] => {
        const entry = i.chip && catalog.entry(i.chip.id);
        return entry ? [{ id: entry.id, label: i.name, ...(entry.family === 'potentiometer' ? { example: '10k' } : {}), part: { kind: 'ic', entry } }] : [];
      }),
    ],
  })),
  {
    name: 'Power',
    items: [
      { id: 'ground', label: 'Ground' },
      { id: 'supply', label: 'Supply', example: '5' },
    ],
  },
].filter((g) => g.items.length > 0);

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

export function AddPart({ onAdd, onSupply, onCancel }: { onAdd: (p: NewPart) => void; onSupply: (volts: number) => void; onCancel: () => void }) {
  const [item, setItem] = useState<Item>();
  const [value, setValue] = useState('');
  const [error, setError] = useState('');

  const pick = (i: Item) => {
    setError('');
    setValue('');
    if (i.example || i.values) return setItem(item === i ? undefined : i);
    if (i.part) onAdd(i.part);
    else onSupply(0);
  };
  const add = () => {
    if (!item) return;
    if (!item.part) {
      const volts = parseVolts(value);
      return volts ? onSupply(volts) : setError('Enter a voltage like 5, 9 or -12.');
    }
    const problem = valueProblem(item.part.kind, value, item.part.entry);
    if (problem) return setError(problem);
    onAdd({ ...item.part, value: value.trim() || undefined });
  };

  return (
    <div className="editor">
      <div className="editor-head">
        <div className="count">Add a part</div>
        <button className="btn small" onClick={onCancel}>
          Cancel
        </button>
      </div>
      {GROUPS.map((g) => (
        <div key={g.name} className="kind-group">
          <div className="kind-name">{g.name}</div>
          <div className="kinds" role="group" aria-label={g.name}>
            {g.items.map((i) => (
              <button key={i.id} title={i.part?.entry?.description} aria-pressed={i.example || i.values ? item === i : undefined} onClick={() => pick(i)}>
                {i.label}
              </button>
            ))}
          </div>
          {item?.values && g.items.includes(item) && (
            <div className="kinds" role="group" aria-label="Colour">
              {item.values.map((v) => (
                <button key={v} onClick={() => onAdd({ ...item.part!, value: v })}>
                  {v}
                </button>
              ))}
            </div>
          )}
          {item?.example && g.items.includes(item) && (
            <>
              <div className="editor-row">
                <input
                  className="mono"
                  value={value}
                  placeholder={item.example}
                  aria-label={item.part ? `Value of the ${item.label.toLowerCase()}` : 'Voltage'}
                  autoFocus
                  onChange={(e) => {
                    setValue(e.target.value);
                    setError('');
                  }}
                  onKeyDown={(e) => e.key === 'Enter' && add()}
                />
                <button className="btn" onClick={add}>
                  {item.part ? 'Add' : 'Next'}
                </button>
              </div>
              {error && <div className="field-error">{error}</div>}
            </>
          )}
        </div>
      ))}
    </div>
  );
}
