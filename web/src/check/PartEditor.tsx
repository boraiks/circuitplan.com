import { Fragment, useState } from 'react';
import { pinsAre } from '../parts/library.ts';
import { giveJumper } from '../../../core/src/ask-jumpers.ts';
import { CANT_WIRE, CANT_WIRE_PART, giveLabels, setsOf } from '../../../core/src/ask-labels.ts';
import { checkedBy, OTHER_LABELS } from '../../../core/src/catalog.ts';
import type { CatalogEntry, Family } from '../../../core/src/catalog.ts';
import { mayStayOpen } from '../../../core/src/circuit.ts';
import type { Circuit, Part, PartKind } from '../../../core/src/circuit.ts';
import { netInWords, pinInFull } from '../../../core/src/describe.ts';
import type { PinWords } from '../../../core/src/describe.ts';
import { legsDiffer } from '../../../core/src/devices.ts';
import { changeKind, changePart, leaveOpen, moveLeg, swapLegs, voltsName } from '../../../core/src/edit.ts';
import { listed } from '../../../core/src/naming.ts';
import { catalog } from '../data.ts';
import { isPhone } from '../phone.ts';
import { LED_COLORS } from './AddPart.tsx';
import { OpenPill } from './AskCard.tsx';
import { meantValue, parseVolts } from './value.ts';

const KIND_NAME: Record<string, string> = {
  resistor: 'Resistor',
  capacitor: 'Ceramic capacitor',
  'capacitor-polarized': 'Electrolytic capacitor',
  inductor: 'Inductor',
  photoresistor: 'Photoresistor',
  thermistor: 'Thermistor',
  diac: 'Diac',
  photodiode: 'Photodiode',
  phototransistor: 'Phototransistor',
  microphone: 'Microphone',
  battery: 'Battery',
  lamp: 'Lamp',
  led: 'LED',
  diode: 'Diode',
  ic: 'Chip',
  zener: 'Zener diode',
  transistor: 'Transistor',
  mosfet: 'MOSFET',
  jfet: 'JFET',
  scr: 'SCR',
  triac: 'Triac',
  put: 'PUT',
  ujt: 'UJT',
  regulator: 'Regulator',
  sensor: 'Sensor',
  switch: 'Slide switch',
  dipswitch: 'DIP switch',
  potentiometer: 'Potentiometer',
  button: 'Push button',
  display: '7-segment display',
  buzzer: 'Buzzer',
  relay: 'Relay',
  speaker: 'Speaker',
  controller: 'Controller board',
  module: 'Module',
};
export const kindInWords = (kind: string): string => (KIND_NAME[kind] ?? '').replace(/^(?!LED|MOSFET|JFET|SCR|PUT|UJT)./, (a) => a.toLowerCase());
export const EXAMPLE: Partial<Record<PartKind, string>> = { battery: '9V', lamp: '6V', capacitor: '100n', 'capacitor-polarized': '10u', inductor: '10m', diode: '1N4148', zener: '5V1', diac: 'DB3' };
// Values that are in most kits, to pick instead of typing.
export const USUAL: Partial<Record<PartKind, string[]>> = {
  resistor: ['220', '330', '1k', '4k7', '10k', '100k'],
  capacitor: ['10n', '100n', '1u'],
  'capacitor-polarized': ['1u', '10u', '100u', '470u'],
  inductor: ['100u', '1m', '10m'],
  thermistor: ['10k'],
  diode: ['1N4148', '1N4007'],
  zener: ['3V3', '5V1'],
  battery: ['1.5V', '3V', '4.5V', '9V'],
  ic: ['1k', '10k', '100k'],
};
const TWO_LEGS: PartKind[] = ['resistor', 'capacitor', 'capacitor-polarized', 'inductor', 'led', 'diode', 'zener', 'photoresistor', 'thermistor', 'diac', 'photodiode', 'phototransistor', 'microphone', 'lamp', 'battery'];
// Their part number says what they are. Of the others there is one kind each.
export const byNumber = (family: Family | undefined): boolean => legsDiffer(family) || family === 'regulator' || family === 'sensor' || family === 'controller' || family === 'module';

interface Props {
  circuit: Circuit;
  part: Part;
  // Its ref, or its name in a circuit from Connect.
  called: string;
  pins: PinWords[];
  // Pins of other parts that are drawn, for a wire to one that has none yet.
  drawn: string[];
  draft: string;
  error: string;
  onDraft: (value: string) => void;
  onEdit: (next: Circuit) => void;
  // Leaves the value field, or is done with the part.
  onKeep: () => void;
  onSave: () => void;
  // The student draws it. A usual value was picked.
  onValue?: (value: string) => void;
  // It turned out different from the schematic, so this puts it right.
  fixing: boolean;
  // It is new in the drawing.
  added: boolean;
  onTurn?: () => void;
  onRemove: () => void;
  // One more like it, beside it.
  onMore?: () => void;
  // Its keys, said where there is a keyboard.
  keys?: string;
}

// Chips and other catalog parts with the same pins, which can be meant instead.
function alike(entry: CatalogEntry): CatalogEntry[] {
  if (entry.gate) return [entry];
  const same = (e: CatalogEntry) => e.pins.length === entry.pins.length && e.pins.every((p) => entry.pins.some((q) => q.name === p.name && (entry.family || q.number === p.number)));
  return catalog.entries().filter((e) => e.family === entry.family && !e.gate && same(e));
}

// A part as a form: what it is, its value, and where each of its legs goes. Every choice is
// made in the drawing at once.
export function PartEditor({ circuit, part, called, pins, drawn, draft, error, onDraft, onEdit, onKeep, onSave, onValue, fixing, added, onTurn, onRemove, onMore, keys }: Props) {
  const entry = part.part ? catalog.entry(part.part) : undefined;
  const choices = entry ? alike(entry) : [];
  const sets = setsOf(entry);
  const unnamed = pins.length === 2 && pins.every((p) => !p.name);
  // Two legs that are not the same: the usual mistake is that they are the wrong way round.
  const swaps = pins.length === 2 && !unnamed;
  // The leg that goes to a voltage not in the list, while it is being typed.
  const [typing, setTyping] = useState<{ pin: string; text: string; wrong?: boolean }>();
  const addVolts = () => {
    if (!typing) return;
    const v = parseVolts(typing.text);
    if (!v) return setTyping({ ...typing, wrong: true });
    setTyping(undefined);
    onEdit(moveLeg(circuit, typing.pin, { volts: v }));
  };

  // In a drawing of one's own a leg with no wire is one still to do.
  const mayOpen = onValue ? [] : mayStayOpen(circuit, part);

  const legs = pins.map((p) => (
    <Fragment key={p.pin}>
      <Leg
        circuit={circuit}
        leg={p}
        drawn={drawn}
        typing={typing?.pin === p.pin}
        onType={() => setTyping({ pin: p.pin, text: '' })}
        onEdit={(next) => {
          if (typing?.pin === p.pin) setTyping(undefined);
          onEdit(next);
        }}
      />
      {mayOpen.includes(p.pin) && typing?.pin !== p.pin && (
        <div className="field field-more">
          <span />
          <OpenPill on={!!p.open} onOpen={() => onEdit(leaveOpen(circuit, p.pin, !p.open))} />
        </div>
      )}
      {typing?.pin === p.pin && (
        <div className="field field-more">
          <span />
          <input
            className="mono"
            value={typing.text}
            placeholder="5 V"
            aria-label="Voltage"
            autoFocus
            onChange={(e) => setTyping({ pin: p.pin, text: e.target.value })}
            onBlur={() => typing.text.trim() && addVolts()}
            onKeyDown={(e) => {
              if (e.key === 'Enter') addVolts();
              if (e.key === 'Escape') setTyping(undefined);
            }}
          />
          {typing.wrong && <div className="field-error">Enter a voltage like 5, 9 or -12.</div>}
        </div>
      )}
    </Fragment>
  ));
  const usual = onValue && (part.kind !== 'ic' || entry?.family === 'potentiometer') ? USUAL[part.kind] : undefined;
  // A value that can't be right, and the one most likely meant.
  const meant = error ? meantValue(part.kind, draft, entry) : undefined;

  return (
    <div className="editor">
      <div className="editor-title">
        <strong>{onValue && part.kind !== 'ic' ? `${part.ref}, ${kindInWords(part.kind)}` : called}</strong>
        {fixing && <span>Make it the same as on your schematic.</span>}
        {added && !onValue && <span>Choose what its legs go to.</span>}
      </div>

      {(!onValue || part.kind === 'ic') && <label className="field">
        <span>What it is</span>
        {part.kind !== 'ic' ? (
          <select value={part.kind} onChange={(e) => onEdit(changeKind(circuit, part.ref, e.target.value as PartKind))}>
            {TWO_LEGS.map((k) => (
              <option key={k} value={k}>
                {KIND_NAME[k]}
              </option>
            ))}
          </select>
        ) : choices.length > 1 ? (
          <select value={part.part} onChange={(e) => onEdit(changePart(circuit, part.ref, e.target.value))}>
            {choices.map((e) => (
              <option key={e.id} value={e.id}>
                {e.id}, {e.description}
              </option>
            ))}
          </select>
        ) : (
          <b>{entry?.family && entry.family !== 'display' && !byNumber(entry.family) ? KIND_NAME[entry.family] : part.part}</b>
        )}
      </label>}

      {/* Which of them are on the student's board, to change what was picked. */}
      {sets.length > 0 && (
        <div className="field" role="group" aria-label={entry?.module?.wires ? 'The colours of its wires' : 'The labels on your board'}>
          <span>{entry?.module?.wires ? 'Colours' : 'Labels'}</span>
          <div className="kinds">
            {[...sets, { id: OTHER_LABELS, labels: 'Other' }].map((s) => (
              <button key={s.id} aria-pressed={part.labels === s.id} onClick={() => onEdit(giveLabels(circuit, part.ref, s.id))}>
                {s.labels}
              </button>
            ))}
          </div>
        </div>
      )}
      {sets.length > 0 && part.labels === OTHER_LABELS && <div className="field-error">{entry?.module?.wires ? CANT_WIRE_PART : CANT_WIRE}</div>}
      {/* Only a jumper the student was asked about: the wiring settles the others. */}
      {(entry?.module?.jumpers ?? []).filter((j) => part.jumpers?.[j.id]).map((j) => (
        <div key={j.id} className="field" role="group" aria-label={`The ${j.name} jumper`}>
          <span>{j.name}</span>
          <div className="kinds">
            {j.places.map((x) => (
              <button key={x.id} aria-pressed={part.jumpers?.[j.id] === x.id} onClick={() => onEdit(giveJumper(circuit, part.ref, j.id, x.id))}>
                {x.says}
              </button>
            ))}
          </div>
        </div>
      ))}

      {part.kind === 'led' ? (
        <label className="field">
          <span>Colour</span>
          <select value={part.value ?? ''} onChange={(e) => onEdit({ ...circuit, parts: circuit.parts.map((p) => (p.ref === part.ref ? { ...p, value: e.target.value || undefined } : p)) })}>
            {(LED_COLORS.includes(part.value ?? '') ? LED_COLORS : [part.value ?? '', ...LED_COLORS]).map((c) => (
              <option key={c} value={c}>
                {c || 'any'}
              </option>
            ))}
          </select>
        </label>
      ) : (
        (part.kind !== 'ic' || entry?.family === 'potentiometer') && (
          <label className="field">
            <span>{part.kind === 'diode' ? 'Type' : part.kind === 'battery' || part.kind === 'lamp' ? 'Voltage' : 'Value'}</span>
            <input
              className="mono"
              value={draft}
              autoFocus={added && !isPhone()}
              placeholder={EXAMPLE[part.kind] ?? '10k'}
              // Values like 4k7 and 100n: no capital letters or spelling help on a phone.
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="done"
              onChange={(e) => onDraft(e.target.value)}
              onBlur={onKeep}
              onKeyDown={(e) => {
                if (e.key === 'Enter') onSave();
                // Escape puts back what was there; with nothing typed it closes the part.
                if (e.key === 'Escape' && draft !== (part.value ?? '')) {
                  e.stopPropagation();
                  onDraft(part.value ?? '');
                }
              }}
            />
          </label>
        )
      )}
      {usual && (
        <div className="kinds usual" role="group" aria-label="Usual values">
          {usual.map((v) => (
            <button key={v} className="mono" aria-pressed={part.value === v} onClick={() => onValue!(v)}>
              {v}
            </button>
          ))}
        </div>
      )}
      {error && (
        <div className="field-error">
          {error}
          {meant && (
            <button className="field-fix" onClick={() => (onValue ? onValue(meant) : onDraft(meant))}>
              Use {meant}
            </button>
          )}
        </div>
      )}

      {onValue ? (
        // The wires are made in the drawing, so this is only another way to do it.
        <details className="fold legs-fold">
          <summary>Where its legs go</summary>
          <div className="legs" role="group" aria-label={`Where the legs of ${called} go`}>
            {legs}
          </div>
        </details>
      ) : (
        <div className="legs" role="group" aria-label={`Where the legs of ${called} go`}>
          <div className="legs-name">{pins.length === 2 ? 'Its two legs go to' : 'Its legs go to'}</div>
          {legs}
        </div>
      )}

      <button className="btn next" onClick={() => (typing ? addVolts() : onSave())}>
        {fixing ? 'Save and continue' : onValue ? 'Done' : 'Save'}
      </button>
      <div className="editor-more">
        {swaps && (
          <button onClick={() => onEdit(swapLegs(circuit, pins[0].pin, pins[1].pin))} title="Swap its two legs">Swap legs</button>
        )}
        {onMore && (
          <button title="Copy it (Ctrl+D)" onClick={onMore}>
            Copy
          </button>
        )}
        {onTurn && !fixing && (
          <button title={keys ? 'Turn it (R)' : undefined} onClick={onTurn}>
            Turn
          </button>
        )}
        <button className="remove" title={keys ? `Remove ${called} (Del)` : undefined} onClick={onRemove}>
          {fixing ? `My schematic has no ${called}: remove it` : 'Remove'}
        </button>
      </div>
      {entry?.module && <div className="editor-note">{pinsAre(entry)}</div>}
      {part.kind === 'ic' && entry && !entry.module && checkedBy(entry) === 'ai' && <div className="editor-note">Its pins were compared with the datasheet by AI only so far.</div>}
      {keys && <div className="editor-note">{keys}</div>}
    </div>
  );
}

// "R3, U1 OUT and 2 more": a list has to fit in one line.
const inShort = (names: string[]) => listed(names.length > 4 ? [...names.slice(0, 3), `${names.length - 3} more`] : names);
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function Leg({ circuit, leg, drawn, typing, onType, onEdit }: { circuit: Circuit; leg: PinWords; drawn: string[]; typing: boolean; onType: () => void; onEdit: (next: Circuit) => void }) {
  const { pin } = leg;
  const ref = pin.slice(0, pin.indexOf('.'));
  const net = circuit.nets.find((n) => n.pins.includes(pin));
  const supply = circuit.supplies.find((s) => s.net === net?.name);
  const volts = [...new Set([...circuit.supplies.map((s) => s.volts), 0])].sort((a, b) => b - a);
  const isSupply = (name: string) => circuit.supplies.some((s) => s.net === name);
  const wires = circuit.nets.filter((n) => !isSupply(n.name)).map((n) => ({ name: n.name, words: inShort(netInWords(circuit, catalog, n.name, pin)) })).filter((w) => w.words);
  const wired = new Set(circuit.nets.flatMap((n) => n.pins));
  const free = drawn.filter((p) => !wired.has(p) && !p.startsWith(`${ref}.`));
  const named = (p: string) => circuit.terminals?.find((t) => t.pin === p)?.name;

  const choose = (value: string) => {
    if (value === 'other') return onType();
    const rest = value.slice(2);
    onEdit(moveLeg(circuit, pin, value === '' ? undefined : value.startsWith('v:') ? { volts: Number(rest) } : value.startsWith('n:') ? { net: rest } : { pin: rest }));
  };

  return (
    <label className="field">
      <span className="leg-name">
        {leg.name ? (
          <>
            {leg.number !== undefined && <i>{leg.number}</i>}
            {leg.name}
          </>
        ) : (
          <i className="leg-badge">{pin.slice(pin.indexOf('.') + 1)}</i>
        )}
      </span>
      <select value={typing ? 'other' : supply ? `v:${supply.volts}` : wires.some((w) => w.name === net?.name) ? `n:${net?.name}` : ''} onChange={(e) => choose(e.target.value)}>
        <optgroup label="Power">
          {volts.map((v) => (
            <option key={v} value={`v:${v}`}>
              {capital(voltsName(v))}
            </option>
          ))}
          <option value="other">Another voltage...</option>
        </optgroup>
        <optgroup label="Wires">
          {wires.map((w) => (
            <option key={w.name} value={`n:${w.name}`}>
              {w.words}
            </option>
          ))}
        </optgroup>
        {free.length > 0 && (
          <optgroup label="Legs without a wire">
            {free.map((p) => (
              <option key={p} value={`p:${p}`}>
                {named(p) ?? pinInFull(circuit, catalog, p)}
              </option>
            ))}
          </optgroup>
        )}
        <option value="">Nothing</option>
      </select>
    </label>
  );
}
