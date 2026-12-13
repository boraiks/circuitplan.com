import { useEffect, useMemo, useRef, useState } from 'react';
import { electricalChecks } from '../../../core/src/checks.ts';
import type { Circuit } from '../../../core/src/circuit.ts';
import { emptyCircuit, stillToDo, withoutIdleSupplies } from '../../../core/src/draw.ts';
import { addPart, connectSupply, movePart, removePart, splitNet, turnPart } from '../../../core/src/edit.ts';
import { NEEDS_VALUE } from '../../../core/src/validate.ts';
import { catalog } from '../data.ts';
import { isPhone, useUpright } from '../phone.ts';
import { AddPart } from './AddPart.tsx';
import type { Grabbed, NewPart } from './AddPart.tsx';
import { EditorPanel, farSide } from './EditorPanel.tsx';
import { freePlace } from './paper.ts';
import type { Paper } from './paper.ts';
import { PartIcon, WireIcon } from './PartIcon.tsx';
import { drawSchematic } from './schematic.ts';
import type { Pt } from './schematic.ts';
import { Schematic } from './Schematic.tsx';
import { UndoRedo } from './UndoRedo.tsx';
import { useEditor } from './useEditor.ts';

interface Props {
  circuit: Circuit;
  onChange: (c: Circuit) => void;
  onBuild: () => void;
}

// The usual voltages, until there is one in the drawing.
const USUAL_VOLTS = [9, 5];
// So many are listed, unless they are in one row to swipe.
const MOST_TODO = 5;

const TOOL = { width: 16, height: 16, viewBox: '0 0 16 16', 'aria-hidden': true, fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

const wantsValue =({ kind, entry }: NewPart) => NEEDS_VALUE.has(kind) || kind === 'battery' || kind === 'zener' || kind === 'thermistor' || entry?.family === 'potentiometer';
const onGrid = (p: Pt): Pt => ({ x: Math.round(p.x / 10) * 10, y: Math.round(p.y / 10) * 10 });

// A circuit drawn from nothing: parts from the list, wires from leg to leg. What is drawn is
// built the same way as a circuit from a photo, with the same checks.
export function DrawScreen({ circuit, onChange, onBuild }: Props) {
  const upright = useUpright();
  const paper = useRef<Paper>(null);
  const [dangerOk, setDangerOk] = useState(false);
  const [blocked, setBlocked] = useState('');
  // What was just done, and the part it was done to.
  const [said, setSaid] = useState('');
  const [ringed, setRinged] = useState<string>();
  const newest = useRef<string>(undefined);
  const ed = useEditor({
    circuit,
    onChange,
    drawn: true,
    tidy: withoutIdleSupplies,
    onShown: () => {
      setBlocked('');
      setDangerOk(false);
      setSaid('');
      setRinged(undefined);
    },
  });
  const { drawing, edit, joining, adding } = ed;
  const todo = useMemo(() => stillToDo(circuit, catalog), [circuit]);
  // Half of a circuit always looks wrong. What could burn a part is said at once.
  const checks = useMemo(() => electricalChecks(circuit, catalog), [circuit]).filter((x) => x.severity === 'danger' || todo.length === 0);
  const empty = circuit.parts.length === 0;
  const plus = circuit.supplies.some((s) => s.volts > 0);
  const volts = plus ? ed.volts : [...new Set([...USUAL_VOLTS, ...ed.volts])].sort((a, b) => b - a);

  const select: typeof ed.select = (s) => {
    ed.setJoining(undefined);
    setBlocked('');
    setRinged(undefined);
    ed.select(s);
  };
  const add = (p: NewPart, at?: Pt) => {
    const { circuit: there, ref } = addPart(circuit, p.kind, p.value, p.entry?.id, p.entry?.family, { x: 0, y: 0 });
    const alone = drawSchematic({ ...there, parts: there.parts.slice(-1), nets: [], supplies: [], terminals: [] }, catalog, true).parts[0];
    const before = drawing.parts.find((g) => g.part.ref === newest.current);
    const spot = at ? onGrid(at) : freePlace(drawing, alone, paper.current!.shown(), before && { x: before.x, y: before.y });
    newest.current = ref;
    const value = wantsValue(p);
    ed.setAdding(false);
    ed.setFixing(undefined);
    ed.setAdded(value ? ref : undefined);
    ed.setError('');
    ed.setDraft(p.value ?? '');
    edit(movePart(there, ref, spot), value ? { kind: 'part', ref, key: ref } : undefined);
    if (value) return;
    setSaid(`${ref} is in the drawing. Drag it where you want it.`);
    setRinged(ref);
  };

  // --- wires ---

  const wire = (from: string, to: string | undefined) => {
    if (!to) return ed.join(from);
    if (ed.wireTo(from, to)) setSaid(`${ed.pinLabel(from)} is joined to ${ed.pinLabel(to)}.`);
    // Why not is said where the wire is.
    else {
      ed.select(undefined);
      ed.setJoining({ from });
    }
  };
  const pickPin = (pin: string) => {
    if (joining?.from && joining.from !== pin) return wire(joining.from, pin);
    if (joining) return ed.pickPin(pin);
    ed.join(pin);
  };

  // --- dragging a part out of the list ---

  const [ghost, setGhost] = useState<{ icon: Grabbed['icon']; x: number; y: number }>();
  const grab = (what: Grabbed, e: React.PointerEvent) => {
    const start = { x: e.clientX, y: e.clientY };
    let out = false;
    const move = (m: PointerEvent) => {
      if (!out && Math.hypot(m.clientX - start.x, m.clientY - start.y) < 8) return;
      out = true;
      setGhost({ icon: what.icon, x: m.clientX, y: m.clientY });
    };
    const end = (u: PointerEvent) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      setGhost(undefined);
      const at = out && u.type === 'pointerup' ? paper.current?.at(u.clientX, u.clientY) : undefined;
      if (!at) return;
      if (what.part) return add(what.part, at);
      const leg = paper.current!.legAt(u.clientX, u.clientY);
      if (leg) edit(connectSupply(circuit, leg, what.volts!));
      else ed.join(undefined, what.volts);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  };

  // --- the tools: a wire, and turning or taking away what is selected ---

  const wiring = !!joining && joining.volts === undefined;
  const canRemove = !!(ed.part || ed.wire);
  const remove = () => canRemove && edit(ed.part ? removePart(circuit, ed.part.ref) : splitNet(circuit, ed.wire!.net, farSide(drawing.wires, ed.wire!)));
  const turn = () => ed.turnable && edit(turnPart(circuit, ed.turnable.key, ed.turnable), ed.selection);

  // Delete takes away what is selected, R turns it, Escape stops a wire.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || (e.target instanceof Element && e.target.closest('input, textarea, select'))) return;
      if ((e.key === 'Delete' || e.key === 'Backspace') && canRemove) {
        e.preventDefault();
        remove();
      }
      if (e.key.toLowerCase() === 'r') turn();
      if (e.key === 'Escape' && joining) ed.setJoining(undefined);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const build = () => {
    if (todo.length) {
      setRinged(todo[0].ref);
      return setBlocked(todo[0].text);
    }
    if (checks.some((x) => x.severity === 'danger') && !dangerOk) {
      setDangerOk(true);
      return setBlocked('This could damage a part when the power goes on.');
    }
    onBuild();
  };

  const editing = !!(ed.selection || joining || adding);
  const ready = !empty && todo.length === 0;
  const listed = isPhone() ? todo : todo.slice(0, MOST_TODO);
  const hint = joining ? ed.wiringHint : said || (drawing.wires.length + drawing.supplies.length > 0 ? 'Drag a part to move it. Tap anything to change it.' : 'Drag from one leg to another to join them. Tap a leg for power.');
  const list = <AddPart volts={volts} onAdd={add} onSupply={(v) => ed.join(undefined, v)} onCancel={upright ? () => ed.setAdding(false) : undefined} onGrab={upright ? undefined : grab} />;

  return (
    <main className="main check drawing">
      <section className="panel sch-panel" aria-label="Your drawing">
        <div className="sch-bar">
          <div className="edit-tools" role="toolbar" aria-label="Drawing tools">
            <button aria-pressed={wiring} disabled={empty} title="A wire from one leg to another" onClick={() => (wiring ? ed.setJoining(undefined) : ed.join())}>
              <WireIcon />
              <span>Wire</span>
            </button>
            <button disabled={!ed.turnable} title="Turn what is selected (R)" onClick={turn}>
              <svg {...TOOL}>
                <path d="M12.6 8.4A4.8 4.8 0 1 1 11.2 4.6M12.4 2.2v2.9H9.5" />
              </svg>
              <span>Turn</span>
            </button>
            <button disabled={!canRemove} title="Delete what is selected (Del)" onClick={remove}>
              <svg {...TOOL}>
                <path d="M2.8 4.4h10.4M6.3 4.4V2.8h3.4v1.6M4.4 4.4l.7 8.8h5.8l.7-8.8M6.7 7v3.8M9.3 7v3.8" />
              </svg>
              <span>Delete</span>
            </button>
          </div>
          <UndoRedo ed={ed} />
          <button className="start-over" disabled={empty} onClick={() => edit(emptyCircuit(circuit.title))}>
            Start over
          </button>
        </div>
        <div className="sheets">
          <Schematic
            drawing={drawing}
            selection={ed.selection}
            connecting={!!joining}
            connectFrom={joining?.from}
            asked={ringed && drawing.parts.find((g) => g.part.ref === ringed)?.key}
            badges={ed.partPins.length === 2 && ed.partPins.every((p) => !p.name) ? ed.partPins.map((p) => p.pin) : undefined}
            onSelect={select}
            onPickPin={pickPin}
            onMove={ed.move}
            paper={paper}
            onWire={wire}
          />
          {empty && (
            <div className="sheet-empty">
              <svg className="draw-empty-art" viewBox="0 0 168 52" aria-hidden="true">
                <path d="M6 26H22M56 26H64M132 26H146" className="de-line" />
                <rect x={22} y={19} width={34} height={14} rx={1.5} className="de-part" />
                <path d="M104 15V37L126 26ZM126 15V37" className="de-part" />
                <path d="M118 13l5-5M123 15.5l5-5M121 8h2.5v2.5M126 10.5h2.5V13" className="de-line" />
                <path d="M68 26H92" className="de-wire" />
                <path d="M96 26H104" className="de-line" />
                <circle cx={64} cy={26} r={4} className="de-leg" />
                <circle cx={96} cy={26} r={4} className="de-leg" />
              </svg>
              <strong>Start with a part</strong>
              <ol className="draw-steps">
                <li>
                  <span>1</span>
                  {upright ? 'Add parts with the button below.' : 'Pick parts from the list, or drag them here.'}
                </li>
                <li>
                  <span>2</span>Drag from one leg to another to join them.
                </li>
                <li>
                  <span>3</span>Give it power: plus and ground.
                </li>
              </ol>
            </div>
          )}
        </div>
        <div className="sch-hint" data-now={joining ? '' : undefined} role="status">
          {empty ? '' : hint}
        </div>
      </section>

      <section className="panel step-panel">
        <div className="check-head">
          <h1 className="title">Draw your circuit</h1>
        </div>
        {adding ? list : editing ? <EditorPanel ed={ed} drawn volts={volts} onSave={() => ed.savePart()} /> : upright ? <div className="draw-hint">{empty ? 'Add parts and join their legs. Then build it on a board.' : hint}</div> : list}

        {!editing && checks.length > 0 && (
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
        {!editing && !empty && (
          <div className="todo" data-ready={ready ? '' : undefined} role="group" aria-label="Still to do">
            {ready ? (
              <>
                <span className="todo-tick" aria-hidden="true">
                  <svg viewBox="0 0 16 16">
                    <path d="M3.5 8.4l3 3 6-6.2" />
                  </svg>
                </span>
                <span className="todo-text">
                  <strong>Ready to build</strong>
                  Every leg is joined and it has power.
                </span>
              </>
            ) : (
              <>
                <span className="todo-head">
                  Still to do <b className="todo-n">{todo.length}</b>
                </span>
                {listed.map((t) =>
                  t.ref ? (
                    <button key={t.text} data-wrong={t.wrong ? '' : undefined} title={t.text} onClick={() => select({ kind: 'part', ref: t.ref! })}>
                      {t.words}
                    </button>
                  ) : (
                    <b key={t.text} data-wrong={t.wrong ? '' : undefined} title={t.text}>
                      {t.words}
                    </b>
                  ),
                )}
                {todo.length > listed.length && <span>and {todo.length - listed.length} more</span>}
              </>
            )}
          </div>
        )}
        {!editing && (
          <div className="actions">
            {blocked && <div className="field-error">{blocked}</div>}
            {upright && (
              <button className={ready ? 'btn' : 'btn next'} onClick={() => ed.setAdding(true)}>
                Add a part
              </button>
            )}
            {!(upright && empty) && (
              <button className={dangerOk && checks.some((x) => x.severity === 'danger') ? 'btn sure' : ready ? 'btn next' : 'btn skip'} disabled={empty} onClick={build}>
                {dangerOk && checks.some((x) => x.severity === 'danger') ? 'Yes, build it anyway' : 'Build it'}
              </button>
            )}
          </div>
        )}
      </section>
      {ghost && (
        <div className="ghost" style={{ left: ghost.x, top: ghost.y }}>
          <PartIcon name={ghost.icon} />
        </div>
      )}
    </main>
  );
}
