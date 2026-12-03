import { useMemo, useState } from 'react';
import type { Circuit } from '../../../core/src/circuit.ts';
import type { PartKind } from '../../../core/src/circuit.ts';
import { checkedBy } from '../../../core/src/catalog.ts';
import { electricalChecks, wouldShortSupplies } from '../../../core/src/checks.ts';
import { addPart, connectPins, disconnectPin, removePart, splitNet } from '../../../core/src/edit.ts';
import { listed } from '../../../core/src/naming.ts';
import { circuitsIn, only } from '../../../core/src/split.ts';
import { describeChoice, missingChips, needsAdapter, standIn, swapChip } from '../../../core/src/stand-in.ts';
import { validateCircuit } from '../../../core/src/validate.ts';
import { parseValue } from '../../../core/src/values.ts';
import { catalog } from '../data.ts';
import { drawSchematic } from './schematic.ts';
import type { Wire } from './schematic.ts';
import { Schematic } from './Schematic.tsx';
import type { Selection } from './Schematic.tsx';

interface Props {
  circuit: Circuit;
  onChange: (c: Circuit) => void;
  onBuild: () => void;
  // The photo the circuit was read from, to compare against the redrawn schematic.
  photo?: string;
  // What the reading step changed or couldn't use, and whether it was the demo reader.
  notes?: string[];
  demo?: boolean;
  // It came from someone else's link.
  shared?: boolean;
}

const KIND_NAME: Record<string, string> = {
  resistor: 'Resistor',
  capacitor: 'Ceramic capacitor',
  'capacitor-polarized': 'Electrolytic capacitor',
  led: 'LED',
  diode: 'Diode',
  ic: 'Chip',
  zener: 'Zener diode',
  transistor: 'Transistor',
  potentiometer: 'Potentiometer',
  button: 'Push button',
  display: '7-segment display',
  buzzer: 'Buzzer',
};

// "U1.TRIG" reads as "U1 TRIG", "R2.1" as "R2 leg 1".
const pinLabel = (pin: string) => {
  const [ref, name] = pin.split('.');
  return /^[0-9+-]$|^[AK]$/.test(name) ? `${ref} ${name === 'A' ? 'anode' : name === 'K' ? 'cathode' : `leg ${name}`}` : `${ref} ${name}`;
};

const NUMBER: Record<number, string> = { 2: 'Two', 3: 'Three', 4: 'Four' };

// A circuit is known by its chips, or by its first parts if it has none.
function named(refs: string[]): string {
  const chips = refs.filter((r) => /^(U|IC)\d/.test(r));
  return listed((chips.length ? chips : refs).slice(0, 3));
}

// Pins on the far side of a wire: removing it leaves the net in two pieces.
function farSide(wires: Wire[], cut: Wire): string[] {
  const edges = wires.filter((w) => w.net === cut.net && w !== cut);
  const seen = new Set([cut.pins[1]]);
  const queue = [cut.pins[1]];
  while (queue.length) {
    const p = queue.pop()!;
    for (const e of edges) {
      const other = e.pins[0] === p ? e.pins[1] : e.pins[1] === p ? e.pins[0] : undefined;
      if (other && !seen.has(other)) {
        seen.add(other);
        queue.push(other);
      }
    }
  }
  return [...seen];
}

export function CheckScreen({ circuit, onChange, onBuild, photo, notes, demo, shared }: Props) {
  const [showPhoto, setShowPhoto] = useState(false);
  const drawing = useMemo(() => drawSchematic(circuit, catalog), [circuit]);
  const separate = useMemo(() => circuitsIn(circuit), [circuit]);
  const [both, setBoth] = useState(false);
  const [onAdapter, setOnAdapter] = useState<string[]>([]);
  // A note about a part that is gone says nothing any more.
  const shownNotes = (notes ?? []).filter((n) => {
    const ref = /^([A-Z]+\d+)(?=[ ,])/.exec(n)?.[1];
    return !ref || circuit.parts.some((p) => p.ref === ref);
  });
  const missing = useMemo(() => missingChips(circuit, catalog), [circuit]);
  const adapters = useMemo(() => needsAdapter(circuit, catalog), [circuit]).filter((a) => !onAdapter.includes(a.chip.id));
  const issues = useMemo(() => validateCircuit(circuit, catalog), [circuit]);
  const checks = useMemo(() => electricalChecks(circuit, catalog), [circuit]);
  const [adding, setAdding] = useState<PartKind>();
  const [connectError, setConnectError] = useState('');
  const [dangerOk, setDangerOk] = useState(false);
  const [selection, setSelection] = useState<Selection>();
  const [history, setHistory] = useState<Circuit[]>([]);
  const [connecting, setConnecting] = useState(false);
  const [connectFrom, setConnectFrom] = useState<string>();
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const [blocked, setBlocked] = useState('');
  const doubts = circuit.doubts ?? [];

  // Every edit goes through here, so it can be undone.
  const edit = (next: Circuit, after: Selection = undefined) => {
    if (next === circuit) return;
    setHistory((h) => [...h.slice(-49), circuit]);
    onChange(next);
    setSelection(after);
    setBlocked('');
    setDangerOk(false);
  };
  const undo = () => {
    const prev = history[history.length - 1];
    if (!prev) return;
    setHistory((h) => h.slice(0, -1));
    onChange(prev);
    setSelection(undefined);
  };

  const select = (s: Selection) => {
    setSelection(s);
    setError('');
    if (s?.kind === 'part') setDraft(circuit.parts.find((p) => p.ref === s.ref)?.value ?? '');
  };

  const part = selection?.kind === 'part' ? circuit.parts.find((p) => p.ref === selection.ref) : undefined;
  const wire = selection?.kind === 'wire' ? drawing.wires[selection.index] : undefined;
  const supplyPin = selection?.kind === 'supply' ? selection.pin : undefined;
  const supplyNet = supplyPin ? circuit.nets.find((n) => n.pins.includes(supplyPin))?.name : undefined;
  const supply = circuit.supplies.find((s) => s.net === supplyNet);

  const entryOf = part?.part ? catalog.entry(part.part) : undefined;
  const family = entryOf?.family;
  const saveValue = () => {
    if (!part) return;
    const value = draft.trim();
    if (!value) return setError('Enter a value first.');
    if (part.kind !== 'led' && part.kind !== 'zener' && (part.kind !== 'ic' || family === 'potentiometer') && parseValue(value) === undefined) {
      return setError(part.kind === 'resistor' || family === 'potentiometer' ? 'Try a value like 470, 4k7 or 1M.' : 'Try a value like 100n, 10u or 22p.');
    }
    edit({ ...circuit, parts: circuit.parts.map((p) => (p.ref === part.ref ? { ...p, value } : p)) }, selection);
  };

  const supplyName = (pin: string) => {
    const net = circuit.nets.find((n) => n.pins.includes(pin))?.name;
    const s = circuit.supplies.find((x) => x.net === net);
    return s ? (s.volts === 0 ? 'ground' : `${s.volts > 0 ? '+' : ''}${s.volts} V`) : '';
  };

  const pickPin = (pin: string) => {
    setConnectError('');
    if (!connectFrom) return setConnectFrom(pin);
    if (pin === connectFrom) return setConnectFrom(undefined);
    // A wire between two supplies is a short circuit: refuse it and say why.
    if (wouldShortSupplies(circuit, connectFrom, pin)) {
      return setConnectError(`That would join ${supplyName(connectFrom)} straight to ${supplyName(pin)}: a short circuit.`);
    }
    edit(connectPins(circuit, connectFrom, pin));
    setConnecting(false);
    setConnectFrom(undefined);
  };

  // Keeping a doubted wire just clears the doubt; removing it takes away the pins the doubt
  // names (or, if it names none, the far side of the drawn wire).
  const resolve = (index: number, keep: boolean) => {
    const doubt = doubts[index];
    const rest = doubts.filter((_, i) => i !== index);
    const settled = { ...circuit, doubts: rest.length ? rest : undefined };
    if (keep) return edit(settled);
    const drawn = drawing.wires.find((w) => w.doubt === index);
    const net = circuit.nets.find((n) => n.pins.includes(doubt.pins[0]));
    const away = doubt.away ?? (drawn ? farSide(drawing.wires, drawn) : undefined);
    edit(away && net ? splitNet(settled, net.name, away) : settled);
  };

  const build = () => {
    if (doubts.length) return setBlocked('Decide on the highlighted wire first.');
    if (issues.length) return setBlocked('Fix the problems listed above first.');
    // Danger means a part could be damaged at power on: ask once more before building.
    if (checks.some((x) => x.severity === 'danger') && !dangerOk) {
      setDangerOk(true);
      return setBlocked('This could damage a part when the power goes on. Tap again to build anyway.');
    }
    onBuild();
  };

  const addNew = (value: string) => {
    if (!adding) return;
    const v = value.trim();
    if (adding !== 'led' && parseValue(v) === undefined) {
      return setError(adding === 'resistor' ? 'Try a value like 470, 4k7 or 1M.' : 'Try a value like 100n, 10u or 22p.');
    }
    const { circuit: next, ref } = addPart(circuit, adding, v || undefined);
    setAdding(undefined);
    setError('');
    setDraft(v);
    edit(next, { kind: 'part', ref });
  };

  return (
    <main className="main check">
      <section className="panel sch-panel" aria-label="Schematic">
        {photo && showPhoto ? (
          <img src={photo} alt="Your photo of the schematic" className="photo" />
        ) : (
          <Schematic drawing={drawing} selection={selection} connecting={connecting} connectFrom={connectFrom} onSelect={select} onPickPin={pickPin} />
        )}
        {photo && (
          <div className="views sch-views" role="group" aria-label="Show">
            <button aria-pressed={!showPhoto} onClick={() => setShowPhoto(false)}>
              Redrawn
            </button>
            <button aria-pressed={showPhoto} onClick={() => setShowPhoto(true)}>
              Your photo
            </button>
          </div>
        )}
      </section>
      <section className="panel step-panel">
        <div className="check-head">
          <div>
            <h1 className="title">{shared ? 'Check what you were sent' : 'Check what we read'}</h1>
            <div className="detail">Compare it with your {shared ? 'own ' : ''}schematic. Tap a part, a wire or a supply mark to change it.</div>
          </div>
          <button className="btn small" onClick={undo} disabled={history.length === 0} aria-label="Undo the last change">
            Undo
          </button>
        </div>

        {demo && (
          <div className="demo-note">
            <strong>Demo reading</strong>
            <span>This is the example circuit, not your photo: no reading model is connected yet.</span>
          </div>
        )}

        {separate.length > 1 && !both && (
          <div className="choice" role="group" aria-label="Separate circuits">
            <div>
              <strong>{NUMBER[separate.length] ?? separate.length} separate circuits</strong>
              <div>Nothing but the supply joins them. Which one are you building?</div>
            </div>
            {separate.map((refs, i) => (
              <button key={refs.join()} className="btn" onClick={() => edit(only(circuit, refs))}>
                Circuit {i + 1} <span>with {named(refs)}</span>
              </button>
            ))}
            <button className="btn" onClick={() => setBoth(true)}>
              All of them, on one board
            </button>
          </div>
        )}

        {missing.map((m) => (
          <div key={m.refs.join()} className="choice" role="group" aria-label={`Instead of ${m.part}`}>
            <div>
              <strong>{m.part} isn't in our parts list</strong>
              <div>You can build it with a chip that does the same job. It is a different chip, so it may behave differently.</div>
            </div>
            {m.choices.map((e) => (
              <button key={e.id} className="btn" onClick={() => edit(standIn(circuit, catalog, m.refs, e.id).circuit)}>
                {e.id} <span>{describeChoice(e)}</span>
              </button>
            ))}
          </div>
        ))}

        {adapters.map((a) => (
          <div key={a.chip.id} className="choice" role="group" aria-label={`${a.chip.partNumber} on a breadboard`}>
            <div>
              <strong>{a.chip.partNumber} needs an adapter board</strong>
              <div>
                It is made for soldering, so it doesn't fit a breadboard by itself.
                {a.choices.length > 0 && ` ${a.choices.map((e) => e.id).join(' or ')} has the same pins and fits, but it is a different chip and may behave differently.`}
              </div>
            </div>
            <button className="btn" onClick={() => setOnAdapter([...onAdapter, a.chip.id])}>
              My {a.chip.partNumber} is on one
            </button>
            {a.choices.map((e) => (
              <button key={e.id} className="btn" onClick={() => edit(swapChip(circuit, a.refs, e.id))}>
                Use {e.id} instead <span>{describeChoice(e)}</span>
              </button>
            ))}
          </div>
        ))}

        {shownNotes.length > 0 && (
          <details className="read-notes" open>
            <summary>From the reading ({shownNotes.length})</summary>
            <ul>
              {shownNotes.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          </details>
        )}

        {doubts.map((d, i) => (
          <div key={d.pins.join()} className="doubt" role="alert">
            <div>
              <strong>Not sure about this wire</strong>
              <div>
                {pinLabel(d.pins[0])} to {pinLabel(d.pins[1])}. {d.note}
              </div>
            </div>
            <div className="doubt-actions">
              <button className="btn" onClick={() => resolve(i, true)}>
                Keep it
              </button>
              <button className="btn" onClick={() => resolve(i, false)}>
                Remove
              </button>
            </div>
          </div>
        ))}

        {connecting ? (
          <div className="editor">
            <div className="count">Add a wire</div>
            <div className="detail">{connectFrom ? `From ${pinLabel(connectFrom)}. Now tap the pin to join it to.` : 'Tap the first pin.'}</div>
            {connectError && <div className="field-error">{connectError}</div>}
            <button
              className="btn"
              onClick={() => {
                setConnecting(false);
                setConnectFrom(undefined);
                setConnectError('');
              }}
            >
              Cancel
            </button>
          </div>
        ) : part ? (
          <div className="editor">
            <div className="count">
              {part.ref} · {KIND_NAME[family ?? part.kind] ?? part.kind}
            </div>
            {part.kind === 'ic' && family !== 'potentiometer' ? (
              <div className="detail">
                <span className="mono">{part.part}</span>, {entryOf && checkedBy(entryOf) === 'ai' ? 'compared with its datasheet by AI only so far.' : 'compared with its datasheet by a person and by AI.'}
              </div>
            ) : (
              <>
                <div className="editor-row">
                  <input
                    className="mono"
                    value={draft}
                    aria-label={`${part.ref} value`}
                    onChange={(e) => {
                      setDraft(e.target.value);
                      setError('');
                    }}
                    onKeyDown={(e) => e.key === 'Enter' && saveValue()}
                  />
                  <button className="btn" onClick={saveValue}>
                    Save
                  </button>
                </div>
                {error && <div className="field-error">{error}</div>}
              </>
            )}
            <button className="btn danger" onClick={() => edit(removePart(circuit, part.ref))}>
              Remove {part.ref}
            </button>
          </div>
        ) : wire ? (
          <div className="editor">
            <div className="count">Wire</div>
            <div className="detail">
              {pinLabel(wire.pins[0])} to {pinLabel(wire.pins[1])}
            </div>
            <button className="btn danger" onClick={() => edit(splitNet(circuit, wire.net, farSide(drawing.wires, wire)))}>
              Remove this wire
            </button>
          </div>
        ) : supplyPin && supply ? (
          <div className="editor">
            <div className="count">{supply.volts === 0 ? 'Ground' : `${supply.volts > 0 ? '+' : ''}${supply.volts} V supply`}</div>
            <div className="detail">{pinLabel(supplyPin)} is connected here.</div>
            <button className="btn danger" onClick={() => edit(disconnectPin(circuit, supplyPin))}>
              Disconnect {pinLabel(supplyPin)}
            </button>
          </div>
        ) : adding ? (
          <AddPartPanel kind={adding} onKind={setAdding} onAdd={addNew} onCancel={() => setAdding(undefined)} error={error} clearError={() => setError('')} />
        ) : (
          <div className="add-row">
            <button className="btn" onClick={() => setConnecting(true)}>
              Add a wire
            </button>
            <button className="btn" onClick={() => setAdding('resistor')}>
              Add a part
            </button>
          </div>
        )}

        {checks.length > 0 && (
          <ul className="checks">
            {checks.map((x) => (
              <li key={x.message} className={x.severity}>
                <button onClick={() => select({ kind: 'part', ref: x.refs[0] })}>
                  <strong>{x.severity === 'danger' ? 'Danger' : 'Check'}</strong> {x.message}
                </button>
              </li>
            ))}
          </ul>
        )}

        {issues.length > 0 && (
          <ul className="issues">
            {issues.map((i) => (
              <li key={i.message}>{i.message}</li>
            ))}
          </ul>
        )}

        <div className="count">
          {circuit.parts.length} parts · {circuit.nets.length} connections
        </div>

        <div className="actions">
          <div style={{ flex: 1 }}>
            {blocked && <div className="field-error">{blocked}</div>}
            <button className="btn next" style={{ width: '100%' }} onClick={build}>
              Looks right, build it
            </button>
          </div>
        </div>
      </section>
    </main>
  );
}

const ADDABLE: { kind: PartKind; label: string; example: string }[] = [
  { kind: 'resistor', label: 'Resistor', example: '10k' },
  { kind: 'capacitor', label: 'Ceramic', example: '100n' },
  { kind: 'capacitor-polarized', label: 'Electrolytic', example: '10u' },
  { kind: 'led', label: 'LED', example: 'red' },
  { kind: 'diode', label: 'Diode', example: '1N4148' },
  { kind: 'zener', label: 'Zener', example: '5V1' },
];

function AddPartPanel(props: {
  kind: PartKind;
  onKind: (k: PartKind) => void;
  onAdd: (value: string) => void;
  onCancel: () => void;
  error: string;
  clearError: () => void;
}) {
  const [value, setValue] = useState('');
  const current = ADDABLE.find((a) => a.kind === props.kind)!;
  return (
    <div className="editor">
      <div className="count">Add a part</div>
      <div className="kinds" role="radiogroup" aria-label="Kind of part">
        {ADDABLE.map((a) => (
          <button
            key={a.kind}
            role="radio"
            aria-checked={a.kind === props.kind}
            onClick={() => {
              props.onKind(a.kind);
              props.clearError();
            }}
          >
            {a.label}
          </button>
        ))}
      </div>
      {props.kind !== 'diode' && (
        <div className="editor-row">
          <input
            className="mono"
            value={value}
            placeholder={current.example}
            aria-label="Value"
            onChange={(e) => {
              setValue(e.target.value);
              props.clearError();
            }}
            onKeyDown={(e) => e.key === 'Enter' && props.onAdd(value)}
          />
        </div>
      )}
      {props.error && <div className="field-error">{props.error}</div>}
      <div className="add-row">
        <button className="btn" onClick={props.onCancel}>
          Cancel
        </button>
        <button className="btn" onClick={() => props.onAdd(props.kind === 'diode' ? '' : value)}>
          Add
        </button>
      </div>
      <div className="detail">It appears beside the others. Then use Add a wire to connect it.</div>
    </div>
  );
}
