// Changing a circuit on its drawing: what is selected, a wire on its way, what is being typed,
// and undo. The Check screen and the one to draw on both work like this.

import { useEffect, useMemo, useRef, useState } from 'react';
import type { Circuit } from '../../../core/src/circuit.ts';
import { NEEDS_VALUE } from '../../../core/src/validate.ts';
import { namesOf } from '../../../core/src/called.ts';
import { wouldShortSupplies } from '../../../core/src/checks.ts';
import { pinInFull, pinsInWords } from '../../../core/src/describe.ts';
import { connectSupply, setSupplyVolts, voltsName } from '../../../core/src/edit.ts';
import { joinPins } from '../../../core/src/join.ts';
import { text } from '../../../core/src/naming.ts';
import { catalog } from '../data.ts';
import { joinTouching, keepSwaps, moveParts, swapsIn } from './arrange.ts';
import { parseVolts, valueProblem } from './value.ts';
import { drawSchematic } from './schematic.ts';
import type { Pt } from './schematic.ts';
import type { Selection } from './Schematic.tsx';

interface Options {
  circuit: Circuit;
  onChange: (c: Circuit) => void;
  // The student draws it, so the parts stay as they are placed.
  drawn?: boolean;
  // Every change goes through this first.
  tidy?: (c: Circuit) => Circuit;
  // Another circuit is on screen now.
  onShown?: () => void;
  // A wire is about to be drawn.
  onWiring?: () => void;
  // What a move did besides moving, or why it was not made, for the line under the drawing.
  onSaid?: (text: string) => void;
}

export type Editor = ReturnType<typeof useEditor>;

export function useEditor({ circuit, onChange, drawn = false, tidy, onShown, onWiring, onSaid }: Options) {
  // Parts on their way to a new place: where each was, and how far they are now.
  const [moving, setMoving] = useState<{ from: [string, Pt][]; by: Pt }>();
  // A wire on its way: from a pin, or a supply looking for one. Until it is there, the part it starts
  // from stays the way round it is drawn (`held`), so that leg stays where it was tapped.
  const [joining, setJoiningNow] = useState<{ from?: string; volts?: number; held?: Record<string, boolean> }>();
  // Which parts that work either way round were drawn the other way round a moment ago.
  const swaps = useRef<Record<string, boolean>>({});
  // While they move, the drawing is the one they would have if dropped there; a part that works
  // either way round turns over only when that is clearly tidier than the way it was just drawn.
  const drawing = useMemo(() => drawSchematic(moving ? moveParts(circuit, moving.from, moving.by) : circuit, catalog, drawn, { held: joining?.held, was: moving ? swaps.current : undefined }), [circuit, moving, drawn, joining?.held]);
  swaps.current = swapsIn(drawing);
  const setJoining = (j: { from?: string; volts?: number } | undefined) => {
    const g = j?.from ? drawing.parts.find((x) => x.pins.some((p) => p.id === j.from)) : undefined;
    setJoiningNow(j && { ...j, held: g?.swapped !== undefined ? { [g.part.ref]: g.swapped } : undefined });
  };
  const [adding, setAdding] = useState(false);
  const [connectError, setConnectError] = useState('');
  const [selection, setSelection] = useState<Selection>();
  const [history, setHistory] = useState<Circuit[]>([]);
  const [undone, setUndone] = useState<Circuit[]>([]);
  // The part that turned out different, while it is put right.
  const [fixing, setFixing] = useState<string>();
  // The part that was just added.
  const [added, setAdded] = useState<string>();
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');

  // Every edit goes through here, so it can be undone.
  const edit = (changed: Circuit, after: Selection = undefined) => {
    if (changed === circuit) return;
    setHistory((h) => [...h.slice(-49), circuit]);
    setUndone([]);
    show(tidy ? tidy(changed) : changed, after);
  };
  const show = (next: Circuit, after: Selection = undefined) => {
    onChange(next);
    setSelection(after);
    if (!after) setFixing(undefined);
    setJoining(undefined);
    onShown?.();
  };
  // What was open stays open, if it is still there.
  const goTo = (c: Circuit) => {
    const still = selection?.kind === 'part' ? c.parts.find((p) => p.ref === selection.ref) : undefined;
    const all = selection?.kind === 'parts' && selection.keys.every((k) => c.parts.some((p) => p.ref === k.split('/')[0]));
    setDraft(still?.value ?? '');
    setError('');
    show(c, still || all ? selection : undefined);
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
      // In a field the keys undo the typing, if there is any.
      const field = e.target instanceof Element && e.target.closest<HTMLInputElement>('input, textarea');
      if (!(e.ctrlKey || e.metaKey) || e.altKey || (field && field.value !== '')) return;
      const key = e.key.toLowerCase();
      if (key !== 'z' && key !== 'y') return;
      e.preventDefault();
      if (key === 'y' || e.shiftKey) redo();
      else undo();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const supplyAt = (pin: string) => {
    const net = circuit.nets.find((n) => n.pins.includes(pin))?.name;
    return circuit.supplies.find((s) => s.net === net);
  };
  const supplyName = (pin: string) => {
    const s = supplyAt(pin);
    return s ? voltsName(s.volts) : '';
  };
  // What the parts are called: their refs, or their names in a circuit from Connect.
  const names = useMemo(() => namesOf(circuit, catalog), [circuit]);
  const pinLabel = (pin: string) => pinInFull(circuit, catalog, pin);

  // The parts, or pieces of them, that are selected.
  const keysOf = (s: Selection): string[] =>
    s?.kind === 'parts' ? s.keys : s?.kind === 'part' ? drawing.parts.filter((g) => g.part.ref === s.ref && (!s.key || g.key === s.key)).map((g) => g.key) : [];
  const keys = keysOf(selection);

  // Parts that were put somewhere. In a drawing of one's own a leg put down on the end of another
  // leg is joined to it, as it looks; one that would join two supplies is not put there. Says
  // whether there was anything to say.
  const settle = (next: Circuit, moved: string[], after: Selection): boolean => {
    if (!drawn || !moved.length) {
      edit(next, after);
      return false;
    }
    const { circuit: joined, joined: pairs, short } = joinTouching(next, moved, catalog);
    if (short) {
      const there = moved.every((k) => circuit.parts.some((p) => p.ref === k.split('/')[0]));
      onSaid?.(`That would join ${supplyName(short[0])} straight to ${supplyName(short[1])}: a short circuit. ${!there ? 'Put it somewhere else.' : moved.length > 1 ? 'They stay where they were.' : `${names.of(moved[0].split('/')[0])} stays where it was.`}`);
      return true;
    }
    edit(joined, after);
    if (pairs.length) onSaid?.(`${pinLabel(pairs[0][0])} is joined to ${pinLabel(pairs[0][1])}${pairs.length > 1 ? `, and ${pairs.length - 1} more` : ''}.`);
    return pairs.length > 0;
  };

  // A part dragged to a new place. Selected with others, they all go.
  const move = (key: string, to: Pt | undefined, dropped: boolean) => {
    if (selection?.kind === 'wire') setSelection(undefined);
    const group = selection?.kind === 'parts' && selection.keys.includes(key) ? selection.keys : [key];
    const from = moving?.from ?? group.flatMap((k): [string, Pt][] => drawing.parts.filter((g) => g.key === k).map((g) => [k, { x: g.x, y: g.y }]));
    const start = from.find(([k]) => k === key)?.[1];
    const by = to && start && { x: to.x - start.x, y: to.y - start.y };
    if (!dropped) return setMoving(by && { from, by });
    setMoving(undefined);
    // Put down the way they are drawn now, so that nothing turns over when they are dropped.
    if (by) settle(keepSwaps(moveParts(circuit, from, by), drawing), from.map(([k]) => k), selection?.kind === 'part' || selection?.kind === 'parts' ? selection : undefined);
  };
  // What is selected, one grid step or more along.
  const nudge = (by: Pt): boolean => {
    if (!keys.length) return false;
    const next = moveParts(circuit, keys.flatMap((k): [string, Pt][] => drawing.parts.filter((g) => g.key === k).map((g) => [k, { x: g.x, y: g.y }])), by);
    settle(keepSwaps(next, drawSchematic(next, catalog, drawn, { was: swapsIn(drawing) })), keys, selection);
    return true;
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

  // These parts selected: one is opened, several are a group, none is nothing.
  const pickParts = (picked: string[]) => {
    const one = picked.length === 1 ? drawing.parts.find((g) => g.key === picked[0]) : undefined;
    select(one ? { kind: 'part', ref: one.part.ref, key: one.key } : picked.length ? { kind: 'parts', keys: picked } : undefined);
  };
  // A part added to what is selected, or taken out of it.
  const toggle = (key: string) => pickParts(keys.includes(key) ? keys.filter((k) => k !== key) : [...keys, key]);

  const part = selection?.kind === 'part' ? circuit.parts.find((p) => p.ref === selection.ref) : undefined;
  const wire = selection?.kind === 'wire' ? drawing.wires[selection.index] : undefined;
  const supplyPin = selection?.kind === 'supply' ? selection.pin : undefined;
  const supply = supplyPin ? supplyAt(supplyPin) : undefined;
  const namePin = selection?.kind === 'name' ? selection.pin : undefined;

  const entry = part?.part ? catalog.entry(part.part) : undefined;
  const family = entry?.family;
  const geos = part ? drawing.parts.filter((g) => g.part.ref === part.ref) : [];
  // Every leg of a display, not only those that are drawn because they have wires.
  const partPins = pinsInWords(circuit, catalog, part && family === 'display' ? entry!.pins.map((p) => `${part.ref}.${p.name}`) : geos.flatMap((g) => g.pins.map((p) => p.id))).sort((a, b) => (a.number ?? 0) - (b.number ?? 0));
  // A part drawn as a box stays as it is. One with a symbol of its own turns by itself, unless
  // the student placed it.
  const turnable = geos.find((g) => !g.chip && (drawn || !g.symbol) && (selection?.kind !== 'part' || !selection.key || g.key === selection.key));
  const hasValue = part && part.kind !== 'led' && (part.kind !== 'ic' || family === 'potentiometer');
  // The circuit with the value that was typed, or nothing if it can't be used.
  const withValue = (): Circuit | undefined => {
    const value = text(draft);
    if (!part || !hasValue || value === (part.value ?? '')) return circuit;
    const problem = valueProblem(part.kind, value, entry);
    if (problem) return void setError(problem);
    return { ...circuit, parts: circuit.parts.map((p) => (p.ref === part.ref ? { ...p, value } : p)) };
  };
  // Leaving the field keeps what was typed.
  const keepValue = () => {
    const next = withValue();
    if (next) edit(next, selection);
  };
  // Done with the part. `saved` gets the circuit with it.
  const savePart = (saved?: (next: Circuit) => void) => {
    const next = withValue();
    if (!next) return;
    // One that just became a resistor, for example. It can't be built without a value.
    if (part && !draft.trim() && NEEDS_VALUE.has(part.kind)) return setError('Enter a value first.');
    edit(next);
    saved?.(next);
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

  const join = (from?: string, volts?: number) => {
    select(undefined);
    onWiring?.();
    setConnectError('');
    setJoining({ from, volts });
  };
  // A wire from one leg to another, if there can be one. Says whether there is now.
  const wireTo = (from: string, pin: string): boolean => {
    setConnectError('');
    // A wire between two supplies is a short circuit: refuse it and say why.
    const problem = wouldShortSupplies(circuit, from, pin) ? `That would join ${supplyName(from)} straight to ${supplyName(pin)}: a short circuit.` : joinPins(circuit, catalog, from, pin) === circuit ? 'Those two are joined already.' : undefined;
    if (problem) {
      setConnectError(problem);
      return false;
    }
    edit(joinPins(circuit, catalog, from, pin));
    return true;
  };
  // A leg to a supply, said under the drawing.
  const supplyTo = (pin: string, volts: number) => {
    const next = connectSupply(circuit, pin, volts);
    edit(next);
    if (next !== circuit) onSaid?.(`${pinLabel(pin)} is joined to ${voltsName(volts)}.`);
  };
  const pickPin = (pin: string) => {
    if (!joining) return;
    setConnectError('');
    const { from, volts } = joining;
    if (volts !== undefined) return supplyTo(pin, volts);
    if (!from || pin === from) return setJoining({ from: from ? undefined : pin });
    wireTo(from, pin);
  };

  return {
    circuit,
    drawing,
    edit,
    undo,
    redo,
    canUndo: history.length > 0,
    canRedo: undone.length > 0,
    move,
    nudge,
    settle,
    selection,
    setSelection,
    select,
    keys,
    pickParts,
    toggle,
    adding,
    setAdding,
    added,
    setAdded,
    fixing,
    setFixing,
    joining,
    setJoining,
    join,
    wireTo,
    supplyTo,
    pickPin,
    connectError,
    setConnectError,
    draft,
    setDraft,
    error,
    setError,
    part,
    partPins,
    turnable,
    wire,
    supplyPin,
    supply,
    namePin,
    keepValue,
    savePart,
    keepVolts,
    saveSupply,
    pinLabel,
    names,
    // Every supply there is, and ground, which every circuit needs.
    volts: [...new Set([...circuit.supplies.map((s) => s.volts), 0])].sort((a, b) => b - a),
    // What can be done in the drawing while a wire is on its way.
    wiringHint: !joining ? '' : joining.volts !== undefined ? `Tap the leg that goes to ${voltsName(joining.volts)}.` : joining.from ? 'Now tap the leg it goes to.' : 'Tap the leg where the wire starts.',
  };
}
