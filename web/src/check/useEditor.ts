// Changing a circuit on its drawing: what is selected, a wire on its way, what is being typed,
// and undo. The Check screen and the one to draw on both work like this.

import { useEffect, useMemo, useState } from 'react';
import type { Circuit } from '../../../core/src/circuit.ts';
import { NEEDS_VALUE } from '../../../core/src/validate.ts';
import { wouldShortSupplies } from '../../../core/src/checks.ts';
import { pinInFull, pinsInWords } from '../../../core/src/describe.ts';
import { connectPins, connectSupply, movePart, setSupplyVolts, voltsName } from '../../../core/src/edit.ts';
import { catalog } from '../data.ts';
import { parseVolts, valueProblem } from './AddPart.tsx';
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
}

export type Editor = ReturnType<typeof useEditor>;

export function useEditor({ circuit, onChange, drawn = false, tidy, onShown, onWiring }: Options) {
  // A part on its way to a new place.
  const [moving, setMoving] = useState<{ key: string; to: Pt }>();
  const drawing = useMemo(() => drawSchematic(moving ? movePart(circuit, moving.key, moving.to) : circuit, catalog, drawn), [circuit, moving, drawn]);
  const [adding, setAdding] = useState(false);
  const [connectError, setConnectError] = useState('');
  const [selection, setSelection] = useState<Selection>();
  const [history, setHistory] = useState<Circuit[]>([]);
  const [undone, setUndone] = useState<Circuit[]>([]);
  // A wire on its way: from a pin, or a supply looking for one.
  const [joining, setJoining] = useState<{ from?: string; volts?: number }>();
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

  const move = (key: string, to: Pt | undefined, dropped: boolean) => {
    if (selection?.kind === 'wire') setSelection(undefined);
    if (!dropped) return setMoving(to && { key, to });
    setMoving(undefined);
    if (to) edit(movePart(circuit, key, to), selection?.kind === 'part' ? selection : undefined);
  };

  const supplyAt = (pin: string) => {
    const net = circuit.nets.find((n) => n.pins.includes(pin))?.name;
    return circuit.supplies.find((s) => s.net === net);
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

  const part = selection?.kind === 'part' ? circuit.parts.find((p) => p.ref === selection.ref) : undefined;
  const wire = selection?.kind === 'wire' ? drawing.wires[selection.index] : undefined;
  const supplyPin = selection?.kind === 'supply' ? selection.pin : undefined;
  const supply = supplyPin ? supplyAt(supplyPin) : undefined;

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
    const value = draft.trim();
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

  const supplyName = (pin: string) => {
    const s = supplyAt(pin);
    return s ? voltsName(s.volts) : '';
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
    const problem = wouldShortSupplies(circuit, from, pin) ? `That would join ${supplyName(from)} straight to ${supplyName(pin)}: a short circuit.` : connectPins(circuit, from, pin) === circuit ? 'Those two are joined already.' : undefined;
    if (problem) {
      setConnectError(problem);
      return false;
    }
    edit(connectPins(circuit, from, pin));
    return true;
  };
  const pickPin = (pin: string) => {
    if (!joining) return;
    setConnectError('');
    const { from, volts } = joining;
    if (volts !== undefined) return edit(connectSupply(circuit, pin, volts));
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
    selection,
    setSelection,
    select,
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
    keepValue,
    savePart,
    keepVolts,
    saveSupply,
    pinLabel: (pin: string) => pinInFull(circuit, catalog, pin),
    // Every supply there is, and ground, which every circuit needs.
    volts: [...new Set([...circuit.supplies.map((s) => s.volts), 0])].sort((a, b) => b - a),
    // What can be done in the drawing while a wire is on its way.
    wiringHint: !joining ? '' : joining.volts !== undefined ? `Tap the leg that goes to ${voltsName(joining.volts)}.` : joining.from ? 'Now tap the leg it goes to.' : 'Tap the leg where the wire starts.',
  };
}
