import { useEffect, useMemo, useRef, useState } from 'react';
import type { Circuit } from '../../../core/src/circuit.ts';
import { electricalChecks, wouldShortSupplies } from '../../../core/src/checks.ts';
import { pinInFull, pinsInWords } from '../../../core/src/describe.ts';
import { addPart, connectPins, connectSupply, disconnectPin, movePart, removePart, setSupplyVolts, splitNet, turnPart, voltsName } from '../../../core/src/edit.ts';
import { listed } from '../../../core/src/naming.ts';
import { circuitsIn, only } from '../../../core/src/split.ts';
import { describeChoice, missingChips, needsAdapter, standIn, swapChip } from '../../../core/src/stand-in.ts';
import { validateCircuit } from '../../../core/src/validate.ts';
import { catalog } from '../data.ts';
import { FinishTick } from '../FinishTick.tsx';
import { AddPart, parseVolts, valueProblem } from './AddPart.tsx';
import type { NewPart } from './AddPart.tsx';
import { AskCard, BackButton } from './AskCard.tsx';
import { KIND_NAME, PartEditor } from './PartEditor.tsx';
import { PhotoSheet } from './PhotoSheet.tsx';
import type { Photo } from './PhotoSheet.tsx';
import { drawSchematic } from './schematic.ts';
import type { PartGeo, Pt, Wire } from './schematic.ts';
import { Schematic } from './Schematic.tsx';
import type { Selection } from './Schematic.tsx';

interface Props {
  circuit: Circuit;
  onChange: (c: Circuit) => void;
  onBuild: () => void;
  // The photo the circuit was read from, to compare against the redrawn schematic.
  photo?: Photo;
  // The parts found the same as on the schematic, each with what it was joined to then.
  same: Record<string, string>;
  onSame: (same: Record<string, string>) => void;
  // One of our own circuits: there is no schematic to compare it with.
  example?: boolean;
  // What the reading step changed or couldn't use, and whether it was the demo reader.
  notes?: string[];
  demo?: boolean;
  // It came from someone else's link.
  shared?: boolean;
}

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

// The order a schematic is read in: left to right, and down where parts are above each other.
const inOrder = (a: PartGeo, b: PartGeo) => Math.round(a.x / 120) - Math.round(b.x / 120) || a.y - b.y;

type Views = 'both' | 'drawing' | 'photo';
const VIEWS: { id: Views; label: string }[] = [
  { id: 'both', label: 'Both' },
  { id: 'drawing', label: 'Drawing' },
  { id: 'photo', label: 'Photo' },
];

export function CheckScreen({ circuit, onChange, onBuild, photo, same, onSame, example, notes, demo, shared }: Props) {
  const [views, setViews] = useState<Views>('both');
  // A part on its way to a new place.
  const [moving, setMoving] = useState<{ key: string; to: Pt }>();
  const drawing = useMemo(() => drawSchematic(moving ? movePart(circuit, moving.key, moving.to) : circuit, catalog), [circuit, moving]);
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
  const [adding, setAdding] = useState(false);
  const [connectError, setConnectError] = useState('');
  const [dangerOk, setDangerOk] = useState(false);
  const [selection, setSelection] = useState<Selection>();
  const [history, setHistory] = useState<Circuit[]>([]);
  const [undone, setUndone] = useState<Circuit[]>([]);
  // A wire on its way: from a pin, or a supply looking for one.
  const [joining, setJoining] = useState<{ from?: string; volts?: number }>();
  // The part that turned out different, while it is put right.
  const [fixing, setFixing] = useState<string>();
  const [askKey, setAskKey] = useState<string>();
  // A part that is looked at again.
  const [againKey, setAgainKey] = useState<string>();
  // The part that was just added.
  const [added, setAdded] = useState<string>();
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const [blocked, setBlocked] = useState('');
  const doubts = circuit.doubts ?? [];
  const pinLabel = (pin: string) => pinInFull(circuit, catalog, pin);

  // Every edit goes through here, so it can be undone.
  const edit = (next: Circuit, after: Selection = undefined) => {
    if (next === circuit) return;
    setHistory((h) => [...h.slice(-49), circuit]);
    setUndone([]);
    show(next, after);
  };
  const show = (next: Circuit, after: Selection = undefined) => {
    onChange(next);
    setSelection(after);
    if (!after) setFixing(undefined);
    setJoining(undefined);
    setBlocked('');
    setDangerOk(false);
  };
  // What was open stays open, if it is still there.
  const goTo = (c: Circuit) => {
    const still = selection?.kind === 'part' ? c.parts.find((p) => p.ref === selection.ref) : undefined;
    setDraft(still?.value ?? '');
    setError('');
    show(c, still ? selection : undefined);
  };
  const undo = () => {
    const prev = history.at(-1);
    if (!prev) return;
    setHistory(history.slice(0, -1));
    setUndone([...undone, circuit]);
    goTo(prev);
  };
  const redo = () => {
    const next = undone.at(-1);
    if (!next) return;
    setUndone(undone.slice(0, -1));
    setHistory([...history, circuit]);
    goTo(next);
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setJoining(undefined);
        select(undefined);
      }
      if (!(e.ctrlKey || e.metaKey) || e.altKey || (e.target instanceof Element && e.target.closest('input, textarea'))) return;
      const key = e.key.toLowerCase();
      if (key !== 'z' && key !== 'y') return;
      e.preventDefault();
      if (key === 'y' || e.shiftKey) redo();
      else undo();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const move = (key: string, to: Pt | undefined, dropped: boolean) => {
    if (selection?.kind === 'wire') setSelection(undefined);
    if (!dropped) return setMoving(to && { key, to });
    setMoving(undefined);
    if (to) edit(movePart(circuit, key, to), selection?.kind === 'part' ? selection : undefined);
  };

  const select = (s: Selection) => {
    setSelection(s);
    setFixing(undefined);
    setAdding(false);
    setAdded(undefined);
    setError('');
    if (s?.kind === 'part') setDraft(circuit.parts.find((p) => p.ref === s.ref)?.value ?? '');
    if (s?.kind === 'supply') setDraft(String(supplyAt(s.pin)?.volts ?? ''));
  };

  // --- one part at a time ---

  const textOf = (g: PartGeo, c = circuit) => pinsInWords(c, catalog, g.pins.map((p) => p.id));
  // Changes as soon as anything about the part does, so that it is asked about again.
  const stateOf = (g: PartGeo, c = circuit) => {
    const p = c.parts.find((x) => x.ref === g.part.ref);
    return JSON.stringify([p?.value, p?.part, textOf(g, c).map((x) => [x.name, x.to])]);
  };
  // The box with a chip's spare pins isn't on the student's schematic.
  const pieces = drawing.parts.filter((g) => !g.key.endsWith('/power')).sort(inOrder);
  const open = pieces.filter((g) => same[g.key] !== stateOf(g));
  // A question about what is being built at all comes first.
  const waiting = doubts.length > 0 || (separate.length > 1 && !both) || missing.length > 0 || adapters.length > 0;
  const asked = waiting || selection || joining || adding ? undefined : (pieces.find((g) => g.key === againKey) ?? open.find((g) => g.key === askKey) ?? open[0]);
  // The one before it, or the last one when all are done.
  const before = pieces[(asked ? pieces.indexOf(asked) : pieces.length) - 1];
  const goBack = before && (() => setAgainKey(before.key));
  const markSame = (g: PartGeo, c = circuit) => {
    onSame({ ...same, [g.key]: stateOf(g, c) });
    const at = open.indexOf(g);
    setAskKey((open[at + 1] ?? open[0])?.key);
    setAgainKey(undefined);
    setBlocked('');
  };
  const fix = (g: PartGeo) => {
    setAskKey(g.key);
    select({ kind: 'part', ref: g.part.ref, key: g.key });
    setFixing(g.key);
  };
  const allSame = !waiting && open.length === 0 && pieces.length > 0;
  // The tick is drawn once, when the last part is done: not for a circuit that was done already.
  const celebrated = useRef(allSame);
  useEffect(() => {
    if (!allSame) celebrated.current = false;
    if (!allSame || celebrated.current) return;
    const timer = setTimeout(() => {
      celebrated.current = true;
      navigator.vibrate?.(20);
    }, 740);
    return () => clearTimeout(timer);
  }, [allSame]);
  const nameOf = (g: PartGeo) => {
    const family = g.part.part ? catalog.entry(g.part.part)?.family : undefined;
    const kind = (KIND_NAME[family ?? g.part.kind] ?? '').toLowerCase().replace('led', 'LED');
    const what = g.part.kind === 'led' ? `${g.part.value ?? ''} LED`.trim() : family && family !== 'transistor' ? `${g.part.value ?? ''} ${kind}`.trim() : (g.part.value ?? g.part.part ?? kind);
    return `${g.name}, ${what}`;
  };
  // Where in the photo to look: at the part asked about, the one that was tapped or the one
  // being wired.
  const lookAt =
    asked ??
    drawing.parts.find((g) => (selection?.kind === 'part' ? g.part.ref === selection.ref && (!selection.key || g.key === selection.key) : g.pins.some((p) => p.id === joining?.from)));
  const spots = lookAt && circuit.layout?.seen?.[lookAt.part.ref];
  const piece = lookAt ? (circuit.layout?.units?.[lookAt.part.ref]?.findIndex((u) => lookAt.key === `${lookAt.part.ref}/${u.unit}`) ?? -1) : -1;
  const spot = spots && (spots[piece] ?? (spots.length === 1 ? spots[0] : undefined));
  // Wide, but not so wide that the part next to it is inside as well.
  const next = spot ? Math.min(...Object.values(circuit.layout?.seen ?? {}).flat().filter((s) => s !== spot).map((s) => Math.hypot(s.x - spot.x, s.y - spot.y))) : Infinity;
  const [least, most] = lookAt?.chip ? [0.1, 0.17] : lookAt?.gate ? [0.08, 0.13] : [0.05, 0.1];
  const look = spot && { ...spot, wide: Math.min(most, Math.max(least, (next / 1000) * 0.7)) };

  // On a phone the sheet at the bottom must not cover the part it is about.
  useEffect(() => {
    if (selection?.kind !== 'part' || !window.matchMedia('(max-width: 820px)').matches) return;
    const part = document.querySelector('.main.check .sch-selected')?.getBoundingClientRect();
    const sheet = document.querySelector('.main.check .editor')?.getBoundingClientRect();
    if (part && sheet && part.bottom + 24 > sheet.top) window.scrollBy({ top: part.bottom + 24 - sheet.top, behavior: 'smooth' });
  }, [selection]);

  const part = selection?.kind === 'part' ? circuit.parts.find((p) => p.ref === selection.ref) : undefined;
  const wire = selection?.kind === 'wire' ? drawing.wires[selection.index] : undefined;
  const supplyPin = selection?.kind === 'supply' ? selection.pin : undefined;
  const supplyAt = (pin: string) => {
    const net = circuit.nets.find((n) => n.pins.includes(pin))?.name;
    return circuit.supplies.find((s) => s.net === net);
  };
  const supply = supplyPin ? supplyAt(supplyPin) : undefined;

  const entryOf = part?.part ? catalog.entry(part.part) : undefined;
  const family = entryOf?.family;
  const geos = part ? drawing.parts.filter((g) => g.part.ref === part.ref) : [];
  // Every leg of a display, not only those that are drawn because they have wires.
  const partPins = pinsInWords(circuit, catalog, part && family === 'display' ? entryOf!.pins.map((p) => `${part.ref}.${p.name}`) : geos.flatMap((g) => g.pins.map((p) => p.id))).sort((a, b) => (a.number ?? 0) - (b.number ?? 0));
  // A part drawn as a box stays as it is, and one with a symbol of its own turns by itself.
  const turnable = geos.find((g) => !g.chip && !g.symbol && (selection?.kind !== 'part' || !selection.key || g.key === selection.key));
  const hasValue = part && part.kind !== 'led' && (part.kind !== 'ic' || family === 'potentiometer');
  // The circuit with the value that was typed, or nothing if it can't be used.
  const withValue = (): Circuit | undefined => {
    const value = draft.trim();
    if (!part || !hasValue || value === (part.value ?? '')) return circuit;
    const problem = valueProblem(part.kind, value, entryOf);
    if (problem) return void setError(problem);
    return { ...circuit, parts: circuit.parts.map((p) => (p.ref === part.ref ? { ...p, value } : p)) };
  };
  // Leaving the field keeps what was typed.
  const keepValue = () => {
    const next = withValue();
    if (next) edit(next, selection);
  };
  const savePart = () => {
    const next = withValue();
    if (!next) return;
    // One that just became a resistor, for example. It can't be built without a value.
    if (part && !draft.trim() && ['resistor', 'capacitor', 'capacitor-polarized'].includes(part.kind)) return setError('Enter a value first.');
    edit(next);
    const fixed = fixing ? drawing.parts.find((g) => g.key === fixing) : undefined;
    if (fixed) markSame(fixed, next);
    select(undefined);
  };

  const withVolts = (): Circuit | undefined => {
    if (!supply || supply.volts === 0) return circuit;
    const volts = parseVolts(draft);
    if (!volts) return void setError('Enter a voltage like 5, 9 or -12.');
    return setSupplyVolts(circuit, supply.net, volts);
  };
  const keepVolts = () => {
    const next = withVolts();
    if (next) edit(next, selection);
  };
  const saveSupply = () => {
    const next = withVolts();
    if (!next) return;
    edit(next);
    select(undefined);
  };

  const supplyName = (pin: string) => {
    const s = supplyAt(pin);
    return s ? voltsName(s.volts) : '';
  };

  // The drawing has to be there to change it.
  const toDrawing = () => {
    if (views === 'photo') setViews('both');
  };
  const join = (from?: string, volts?: number) => {
    select(undefined);
    toDrawing();
    setConnectError('');
    setJoining({ from, volts });
    // On a phone the drawing may be further up.
    if (window.matchMedia('(max-width: 820px)').matches) document.querySelector('.main.check .sch')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  };
  const pickPin = (pin: string) => {
    if (!joining) return;
    setConnectError('');
    const { from, volts } = joining;
    if (volts !== undefined) return edit(connectSupply(circuit, pin, volts));
    if (!from || pin === from) return setJoining({ from: from ? undefined : pin });
    // A wire between two supplies is a short circuit: refuse it and say why.
    if (wouldShortSupplies(circuit, from, pin)) {
      return setConnectError(`That would join ${supplyName(from)} straight to ${supplyName(pin)}: a short circuit.`);
    }
    const joined = connectPins(circuit, from, pin);
    if (joined === circuit) return setConnectError('Those two are joined already.');
    edit(joined);
  };
  // Every supply there is, and ground, which every circuit needs.
  const volts = [...new Set([...circuit.supplies.map((s) => s.volts), 0])].sort((a, b) => b - a);
  const joinedTo = joining?.from ? pinsInWords(circuit, catalog, [joining.from])[0].to : [];
  const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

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

  const addNew = ({ kind, value, entry }: NewPart) => {
    const { circuit: next, ref } = addPart(circuit, kind, value, entry?.id, entry?.family);
    setAdding(false);
    setFixing(undefined);
    setAdded(ref);
    setError('');
    setDraft(value ?? '');
    edit(next, { kind: 'part', ref, key: ref });
  };

  const editing = !!(selection || joining || adding);
  const buildButton = (
    <div style={{ flex: 1 }}>
      {blocked && <div className="field-error">{blocked}</div>}
      <button className={allSame && !asked ? 'btn next' : 'btn skip'} style={{ width: '100%' }} onClick={build}>
        {allSame ? 'Build it' : 'Skip and build'}
      </button>
    </div>
  );
  // What can be done in the drawing right now.
  const hint = !joining
    ? 'Tap anything to change it. Drag a part to move it.'
    : joining.volts !== undefined
      ? `Tap the leg that goes to ${voltsName(joining.volts)}.`
      : joining.from
        ? 'Now tap the leg it goes to.'
        : 'Tap the leg where the wire starts.';

  const shownViews = photo ? views : 'drawing';
  return (
    <main className="main check">
      <section className="panel sch-panel" aria-label="Schematic">
        <div className="sch-bar">
          {photo && (
            <div className="views sch-views" role="group" aria-label="Show">
              {VIEWS.map((v) => (
                <button key={v.id} aria-pressed={views === v.id} onClick={() => setViews(v.id)}>
                  {v.label}
                </button>
              ))}
            </div>
          )}
          <div className="sch-tools" role="group" aria-label="Change the drawing">
            <button
              className="tool"
              aria-pressed={adding}
              onClick={() => {
                const on = !adding;
                setJoining(undefined);
                select(undefined);
                setAdding(on);
                if (on) toDrawing();
              }}
            >
              <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                <path d="M8 3V13M3 8H13" />
              </svg>
              Add a part
            </button>
            <button className="tool" aria-pressed={!!joining} onClick={() => (joining ? setJoining(undefined) : join())}>
              <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M3 11.2V4H13V8.8" />
                <circle cx="3" cy="12.8" r="1.6" />
                <circle cx="13" cy="10.4" r="1.6" />
              </svg>
              Add a wire
            </button>
            <div className="undo">
              <button onClick={undo} disabled={history.length === 0} aria-label="Undo" title="Undo">
                <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M6.5 4L3 7.5 6.5 11M3.4 7.5H10a4 4 0 0 1 0 8H7.5" />
                </svg>
              </button>
              <button onClick={redo} disabled={undone.length === 0} aria-label="Redo" title="Redo">
                <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M11.5 4L15 7.5 11.5 11M14.6 7.5H8a4 4 0 0 0 0 8h2.5" />
                </svg>
              </button>
            </div>
          </div>
        </div>
        {/* Wide pictures are bigger one above the other. */}
        <div className="sheets" data-views={shownViews} data-stacked={photo && photo.width > photo.height * 1.45 ? '' : undefined}>
          {photo && shownViews !== 'drawing' && <PhotoSheet photo={photo} look={look} />}
          {shownViews !== 'photo' && (
            <Schematic
              drawing={drawing}
              selection={selection}
              connecting={!!joining}
              connectFrom={joining?.from}
              asked={asked?.key}
              badges={partPins.length === 2 && partPins.every((p) => !p.name) ? partPins.map((p) => p.pin) : undefined}
              onSelect={select}
              onPickPin={pickPin}
              onMove={move}
            />
          )}
        </div>
        {shownViews !== 'photo' && (
          <div className="sch-hint" data-now={joining ? '' : undefined}>
            {hint}
          </div>
        )}
      </section>
      <section className="panel step-panel">
        <div className="check-head">
          <h1 className="title">{example ? 'Check the circuit' : shared ? 'Check what you were sent' : 'Check what we read'}</h1>
          <div className="detail">
            {circuit.parts.length} parts, {circuit.nets.length} connections
          </div>
        </div>

        {demo && (
          <div className="demo-note">
            <strong>Demo reading</strong>
            <span>This is the example circuit, not your photo: no reading model is connected yet.</span>
          </div>
        )}

        {/* One thing at a time: these come back when what is open is done. */}
        {!editing && separate.length > 1 && !both && (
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

        {!editing && missing.map((m) => (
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

        {!editing && adapters.map((a) => (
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

        {asked ? (
          <AskCard name={nameOf(asked)} pins={textOf(asked)} at={pieces.indexOf(asked)} done={pieces.length - open.length} total={pieces.length} compare={!example} onSame={() => markSame(asked)} onFix={() => fix(asked)} onBack={goBack} />
        ) : (
          allSame &&
          !editing && (
            <div className="ask-done" role="status">
              <div className="ask-done-head">
                <FinishTick still={celebrated.current} />
                <div>
                  <strong>{pieces.length === 1 ? 'Checked' : `All ${pieces.length} parts checked`}</strong>
                  <span>{issues.length ? 'Fix the problems below, then build it.' : checks.some((x) => x.severity === 'danger') ? 'Look at the warning below before you build it.' : 'Ready to build.'}</span>
                </div>
                {goBack && <BackButton onBack={goBack} />}
              </div>
              <div className="ask-done-build">{buildButton}</div>
            </div>
          )
        )}

        {!editing && doubts.map((d, i) => (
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

        {joining ? (
          <div className="editor">
            <div className="editor-head">
              <strong>{joining.volts !== undefined ? capital(voltsName(joining.volts)) : joining.from ? pinLabel(joining.from) : 'Add a wire'}</strong>
              <button className="btn small" onClick={() => setJoining(undefined)}>
                Cancel
              </button>
            </div>
            {joining.volts !== undefined ? (
              <div className="detail">{hint}</div>
            ) : !joining.from ? (
              <div className="detail">{hint}</div>
            ) : (
              <>
                <div className="detail">
                  {joinedTo.length > 0 && `Now joined to ${listed(joinedTo)}. `}
                  Now tap the leg it goes to, or pick a supply.
                </div>
                <div className="kinds" role="group" aria-label="Supplies">
                  {volts.map((v) => (
                    <button key={v} onClick={() => edit(connectSupply(circuit, joining.from!, v))}>
                      {capital(voltsName(v))}
                    </button>
                  ))}
                </div>
              </>
            )}
            {connectError && <div className="field-error">{connectError}</div>}
            {joining.from && joinedTo.length > 0 && (
              <button className="btn danger" onClick={() => edit(disconnectPin(circuit, joining.from!))}>
                Take {pinLabel(joining.from)} off its wire
              </button>
            )}
          </div>
        ) : part ? (
          <PartEditor
            key={part.ref}
            circuit={circuit}
            part={part}
            pins={partPins}
            drawn={drawing.pins.map((p) => p.id)}
            draft={draft}
            error={error}
            onDraft={(value) => {
              setDraft(value);
              setError('');
            }}
            onEdit={(next) => {
              edit(next, selection);
              // What is being typed stays, unless the value itself was changed.
              const value = next.parts.find((p) => p.ref === part.ref)?.value;
              if (value !== part.value) setDraft(value ?? '');
              setError('');
            }}
            onKeep={keepValue}
            onSave={savePart}
            fixing={!!fixing}
            added={added === part.ref}
            onTurn={turnable && (() => edit(turnPart(circuit, turnable.key, { x: turnable.x, y: turnable.y }), selection))}
            onRemove={() => edit(removePart(circuit, part.ref))}
          />
        ) : wire ? (
          <div className="editor">
            <div className="editor-title">
              <strong>Wire</strong>
              <span>
                {pinLabel(wire.pins[0])} to {pinLabel(wire.pins[1])}
              </span>
            </div>
            <button className="btn danger" onClick={() => edit(splitNet(circuit, wire.net, farSide(drawing.wires, wire)))}>
              Remove this wire
            </button>
            <button className="btn" onClick={() => select(undefined)}>
              Keep it
            </button>
          </div>
        ) : supplyPin && supply ? (
          <div className="editor">
            <div className="editor-title">
              <strong>{supply.volts === 0 ? 'Ground' : `${voltsName(supply.volts)} supply`}</strong>
              <span>{pinLabel(supplyPin)} is connected here.</span>
            </div>
            {supply.volts !== 0 && (
              <>
                <div className="editor-row">
                  <input
                    className="mono"
                    value={draft}
                    aria-label="Voltage of this supply"
                    onChange={(e) => {
                      setDraft(e.target.value);
                      setError('');
                    }}
                    onBlur={keepVolts}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') saveSupply();
                      if (e.key === 'Escape') setDraft(String(supply.volts));
                    }}
                  />
                </div>
                {error && <div className="field-error">{error}</div>}
              </>
            )}
            <button className="btn danger" onClick={() => edit(disconnectPin(circuit, supplyPin))}>
              Disconnect {pinLabel(supplyPin)}
            </button>
            <button className="btn next" onClick={saveSupply}>
              Save
            </button>
          </div>
        ) : adding ? (
          <AddPart volts={volts} onAdd={addNew} onSupply={(v) => join(undefined, v)} onCancel={() => setAdding(false)} />
        ) : null}

        {!editing && shownNotes.length > 0 && (
          <details className="read-notes" open>
            <summary>From the reading ({shownNotes.length})</summary>
            <ul>
              {shownNotes.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          </details>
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

        {!editing && <div className="actions">{buildButton}</div>}
      </section>
    </main>
  );
}
