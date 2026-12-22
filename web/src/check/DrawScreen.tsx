import { useEffect, useMemo, useRef, useState } from 'react';
import { electricalChecks } from '../../../core/src/checks.ts';
import { findingsOf } from '../../../core/src/findings.ts';
import type { Circuit } from '../../../core/src/circuit.ts';
import { emptyCircuit, stillToDo, withoutIdleSupplies } from '../../../core/src/draw.ts';
import type { ToDo } from '../../../core/src/draw.ts';
import { addPart, disconnectPin, movePart, nameWire, removePart, splitNet, turnPart } from '../../../core/src/edit.ts';
import { listed } from '../../../core/src/naming.ts';
import { NEEDS_VALUE, supplyIssues, validateCircuit } from '../../../core/src/validate.ts';
import { catalog } from '../data.ts';
import { isPhone, useUpright } from '../phone.ts';
import type { Goal } from '../work.ts';
import { AddPart } from './AddPart.tsx';
import type { Grabbed, NewPart } from './AddPart.tsx';
import { duplicateParts, placeNext, roomAround } from './arrange.ts';
import { EditorPanel, farSide } from './EditorPanel.tsx';
import { CheckFoot, FindingList, flaggedOf, Verdict } from './Findings.tsx';
import { byNumber, kindInWords } from './PartEditor.tsx';
import type { Paper } from './paper.ts';
import { PartIcon, WireIcon } from './PartIcon.tsx';
import { cardSays } from './says.ts';
import { drawSchematic } from './schematic.ts';
import type { Pt } from './schematic.ts';
import { Schematic } from './Schematic.tsx';
import { UndoRedo } from './UndoRedo.tsx';
import { useEditor } from './useEditor.ts';

interface Props {
  circuit: Circuit;
  onChange: (c: Circuit) => void;
  onBuild: () => void;
  // To build it, or only to have it checked; and the goal changed from here.
  goal?: Goal;
  onGoal?: (goal: Goal) => void;
}

// The usual voltages, until there is one in the drawing.
const USUAL_VOLTS = [9, 5];
// So many are listed, unless they are in one row to swipe.
const MOST_TODO = 5;

const TOOL = { width: 16, height: 16, viewBox: '0 0 16 16', 'aria-hidden': true, fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

const wantsValue =({ kind, entry }: NewPart) => NEEDS_VALUE.has(kind) || kind === 'battery' || kind === 'zener' || kind === 'thermistor' || entry?.family === 'potentiometer';
const onGrid = (p: Pt): Pt => ({ x: Math.round(p.x / 10) * 10, y: Math.round(p.y / 10) * 10 });
// Which way each arrow key moves what is selected.
const ARROWS: Record<string, Pt> = { ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 }, ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 } };
// "R1", "R1 and R2", "R1, R2 and 3 more".
const listedRefs = (refs: string[]) => listed(refs.length > 4 ? [...refs.slice(0, 3), `${refs.length - 3} more`] : refs);
// A new part with what it is: "The LED D1", "Q1, the 2N3904,".
const named = ({ kind, entry }: NewPart, ref: string): string => {
  if (!entry) return `The ${kindInWords(kind)} ${ref}`;
  return entry.family && !byNumber(entry.family) ? `The ${kindInWords(entry.family)} ${ref}` : `${ref}, the ${entry.partNumber},`;
};

// A circuit drawn from nothing: parts from the list, wires from leg to leg. What is drawn is
// built the same way as a circuit from a photo, with the same checks.
export function DrawScreen({ circuit, onChange, onBuild, goal = 'build', onGoal }: Props) {
  const check = goal === 'check';
  const upright = useUpright();
  const paper = useRef<Paper>(null);
  const [dangerOk, setDangerOk] = useState(false);
  const [blocked, setBlocked] = useState('');
  // What was just done, and the part it was done to.
  const [said, setSaid] = useState('');
  const [ringed, setRinged] = useState<string>();
  // A thing still to do that was tapped, said in full.
  const [told, setTold] = useState<string>();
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
      setTold(undefined);
      setClearing(false);
    },
    onSaid: setSaid,
  });
  const { drawing, edit, joining, adding } = ed;
  // The panel that rises over the drawing on a phone.
  const panel = useRef<HTMLElement>(null);
  // The view is closer than all of the paper.
  const [zoomed, setZoomed] = useState(false);
  // Start over was pressed, and waits to be sure.
  const [clearing, setClearing] = useState(false);
  const todo = useMemo(() => stillToDo(circuit, catalog), [circuit]);
  // Half of a circuit always looks wrong. What could burn a part is said at once.
  const every = useMemo(() => electricalChecks(circuit, catalog).sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'danger' ? -1 : 1)), [circuit]);
  const checks = every.filter((x) => x.severity === 'danger' || todo.length === 0);
  const empty = circuit.parts.length === 0;
  const plus = circuit.supplies.some((s) => s.volts > 0);
  const volts = plus ? ed.volts : [...new Set([...USUAL_VOLTS, ...ed.volts])].sort((a, b) => b - a);

  const select: typeof ed.select = (s) => {
    ed.setJoining(undefined);
    setBlocked('');
    setRinged(undefined);
    setClearing(false);
    ed.select(s);
  };
  // The part added last, where it is now: the next one goes beside it.
  const last = () => drawing.parts.find((g) => g.part.ref === newest.current);
  const add = (p: NewPart, at?: Pt) => {
    const { circuit: there, ref } = addPart(circuit, p.kind, p.value, p.entry?.id, p.entry?.family, { x: 0, y: 0 });
    const alone = drawSchematic({ ...there, parts: there.parts.slice(-1), nets: [], supplies: [], terminals: [] }, catalog, true).parts[0];
    const spot = at ? onGrid(at) : placeNext(drawing, roomAround(alone), paper.current!.shown(), last());
    newest.current = ref;
    const value = wantsValue(p);
    ed.setAdding(false);
    ed.setFixing(undefined);
    ed.setAdded(value ? ref : undefined);
    ed.setError('');
    ed.setDraft(p.value ?? '');
    // Put down on the paper by hand, its legs may land on others.
    const told = ed.settle(movePart(there, ref, spot), at ? [ref] : [], value ? { kind: 'part', ref, key: ref } : undefined);
    if (value || told) return;
    setSaid(`${named(p, ref)} is in the drawing. Drag it where you want it, or ${isPhone() ? 'tap' : 'drag from'} a leg to join it.`);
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
      if (leg) ed.supplyTo(leg, what.volts!);
      else ed.join(undefined, what.volts);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  };

  // --- the tools: a wire, and turning, copying or taking away what is selected ---

  const wiring = !!joining && joining.volts === undefined;
  const canRemove = !!(ed.keys.length || ed.wire || ed.supplyPin || ed.namePin);
  const remove = () => {
    if (ed.keys.length) return edit([...new Set(ed.keys.map((k) => k.split('/')[0]))].reduce(removePart, circuit));
    if (ed.wire) return edit(splitNet(circuit, ed.wire.net, farSide(drawing.wires, ed.wire)));
    if (ed.supplyPin) return edit(disconnectPin(circuit, ed.supplyPin));
    if (ed.namePin) edit(nameWire(circuit, ed.namePin));
  };
  const turn = () => ed.turnable && edit(turnPart(circuit, ed.turnable.key, ed.turnable), ed.selection);
  // One more of each part that is selected, beside them, selected in their place.
  const duplicate = (keys: string[]) => {
    const { circuit: next, refs } = duplicateParts(circuit, drawing, keys, paper.current!.shown());
    if (!refs.length) return;
    newest.current = refs.at(-1);
    const one = refs.length === 1 ? next.parts.find((p) => p.ref === refs[0]) : undefined;
    edit(next, one ? { kind: 'part', ref: one.ref, key: one.ref } : { kind: 'parts', keys: refs });
    ed.setDraft(one?.value ?? '');
    setSaid(`${listedRefs(refs)} ${refs.length > 1 ? 'are' : 'is'} in the drawing, without wires.`);
  };
  // What Ctrl+C took, for Ctrl+V.
  const copied = useRef<string[]>([]);

  // Delete takes away what is selected, R turns it, the arrows move it, Ctrl+D adds one more like
  // it. Escape stops a wire or closes what is open (useEditor). Not while typing.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || (e.target instanceof Element && e.target.closest('input, textarea, select, [contenteditable]'))) return;
      const key = e.key.toLowerCase();
      if (e.ctrlKey || e.metaKey) {
        if (key === 'd' && ed.keys.length) {
          e.preventDefault();
          duplicate(ed.keys);
        }
        if (key === 'c' && ed.keys.length && !window.getSelection()?.toString()) {
          copied.current = ed.keys;
          setSaid('Copied. Ctrl+V adds one more of each.');
        }
        if (key === 'v' && copied.current.length) {
          e.preventDefault();
          duplicate(copied.current);
        }
        return;
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && canRemove) {
        e.preventDefault();
        remove();
      }
      if (key === 'r' && !e.shiftKey) turn();
      const arrow = ARROWS[e.key];
      if (arrow && ed.nudge({ x: arrow.x * (e.shiftKey ? 50 : 10), y: arrow.y * (e.shiftKey ? 50 : 10) })) e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // A thing still to do that was tapped is said in full, with its part ringed. Tapped again, the
  // part opens.
  const tell = (t: ToDo) => {
    if (t.ref && told === t.text) return select({ kind: 'part', ref: t.ref });
    setTold(told === t.text ? undefined : t.text);
    setRinged(told === t.text ? undefined : t.ref);
  };

  const build = () => {
    if (todo.length) {
      setRinged(todo[0].ref);
      return setBlocked(todo.length > 1 ? `${todo[0].text} And ${todo.length - 1} more under Still to do.` : todo[0].text);
    }
    if (checks.some((x) => x.severity === 'danger') && !dangerOk) {
      setDangerOk(true);
      return setBlocked('');
    }
    onBuild();
  };

  // Everything goes, until undo brings it back.
  const startOver = () => {
    edit(emptyCircuit(circuit.title));
    setSaid('The drawing is empty. Undo brings it back.');
  };

  const editing = !!(ed.selection || joining || adding);
  const ready = !empty && todo.length === 0;
  // After the warning about a danger, the button itself asks for the second press. The dangers are
  // listed right above the card, which goes on saying how many there are.
  const armed = dangerOk && checks.some((x) => x.severity === 'danger');
  const dangers = checks.filter((x) => x.severity === 'danger').map((x) => x.message);
  const says = cardSays({ dangers, warnings: checks.length - dangers.length, issues: 0 });
  const showFound = () => panel.current?.querySelector('.checks li')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  // Checking only, the findings come once the drawing is whole, as the warnings do when building.
  const found = check && ready ? findingsOf(circuit, catalog, every, [...validateCircuit(circuit, catalog), ...supplyIssues(circuit, catalog)]) : undefined;
  const breadboard = () => {
    onGoal?.('build');
    build();
  };
  const listed = isPhone() ? todo : todo.slice(0, MOST_TODO);
  const phone = isPhone();
  const hint =
    joining ? ed.wiringHint
    : said ||
      (drawing.wires.length + drawing.supplies.length === 0 ? (phone ? 'Tap a leg, then the leg it goes to. For power, tap a leg, then plus or ground.' : 'Drag from one leg to another to join them. Tap a leg for power.')
      : phone ? 'Drag a part to move it. Tap anything to change it.'
      : zoomed ? 'Hold Space and drag, or drag with the middle button, to move around. Fit shows all of it.'
      : 'Drag a part to move it, or a box around several. Tap anything to change it.');
  // A thing still to do that was tapped, and how to do it.
  const toldNow = told && todo.find((t) => t.text === told);
  const toldText = toldNow && `${toldNow.text}${toldNow.ref ? ' Tap it again to open it.' : toldNow.words === 'Ground' ? ' Tap a leg, then Ground.' : toldNow.words === 'Plus' ? ' Tap a leg, then a plus voltage, like +9 V.' : ''}`;
  const list = <AddPart volts={volts} onAdd={add} onSupply={(v) => ed.join(undefined, v)} onCancel={upright ? () => ed.setAdding(false) : undefined} onGrab={upright ? undefined : grab} />;

  return (
    <main className="main check drawing">
      <section className="panel sch-panel" aria-label="Your drawing">
        <div className="sch-bar">
          <div className="edit-tools" role="toolbar" aria-label="Drawing tools">
            <button aria-pressed={wiring} disabled={empty} title="A wire from one leg to another (Esc stops it)" onClick={() => (wiring ? ed.setJoining(undefined) : ed.join())}>
              <WireIcon />
              <span>Wire</span>
            </button>
            <button disabled={!ed.turnable} title="Turn what is selected (R)" onClick={turn}>
              <svg {...TOOL}>
                <path d="M12.6 8.4A4.8 4.8 0 1 1 11.2 4.6M12.4 2.2v2.9H9.5" />
              </svg>
              <span>Turn</span>
            </button>
            {/* On a phone, what is selected is removed in its panel, away from the tools tapped often. */}
            {!upright && (
              <button disabled={!canRemove} title="Delete what is selected (Del)" onClick={remove}>
                <svg {...TOOL}>
                  <path d="M2.8 4.4h10.4M6.3 4.4V2.8h3.4v1.6M4.4 4.4l.7 8.8h5.8l.7-8.8M6.7 7v3.8M9.3 7v3.8" />
                </svg>
                <span>Delete</span>
              </button>
            )}
          </div>
          <UndoRedo ed={ed} />
          <button className="start-over" disabled={empty} aria-expanded={clearing} onClick={() => setClearing(!clearing)}>
            Start over
          </button>
        </div>
        {clearing && !empty && (
          <div className="start-over-ask" role="group" aria-label="Start over">
            <span>Take away all {circuit.parts.length === 1 ? 'of it' : `${circuit.parts.length} parts`} and start again? Undo brings it back.</span>
            <div>
              <button className="btn small" autoFocus onClick={() => setClearing(false)}>
                Keep it
              </button>
              <button className="btn small danger" onClick={startOver}>
                Start over
              </button>
            </div>
          </div>
        )}
        <div className="sheets">
          <Schematic
            drawing={drawing}
            selection={ed.selection}
            connecting={!!joining}
            connectFrom={joining?.from}
            asked={ringed && drawing.parts.find((g) => g.part.ref === ringed)?.key}
            flagged={found && flaggedOf(found)}
            badges={ed.partPins.length === 2 && ed.partPins.every((p) => !p.name) ? ed.partPins.map((p) => p.pin) : undefined}
            onSelect={select}
            onPickPin={pickPin}
            onMove={ed.move}
            paper={paper}
            onWire={wire}
            onToggle={ed.toggle}
            onBox={(keys, more) => ed.pickParts(more ? [...new Set([...ed.keys, ...keys])] : keys)}
            legName={ed.pinLabel}
            cover={panel}
            onZoomed={setZoomed}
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
                  <span>2</span>
                  {phone ? 'Tap a leg, then the leg it goes to.' : 'Drag from one leg to another to join them.'}
                </li>
                <li>
                  <span>3</span>Give it power: a leg to plus, one to ground.
                </li>
              </ol>
            </div>
          )}
        </div>
        <div className="sch-hint" data-now={joining ? '' : undefined} role="status">
          {empty ? said : hint}
        </div>
      </section>

      <section ref={panel} className="panel step-panel">
        <div className="check-head">
          <h1 className="title">Draw your circuit</h1>
        </div>
        {found && <Verdict findings={found} />}
        {/* Above the parts list, which takes the room that is left. */}
        {found && !editing && <FindingList findings={found} onPick={(ref) => select({ kind: 'part', ref })} />}
        {adding ? (
          list
        ) : editing ? (
          <EditorPanel ed={ed} drawn volts={volts} onSave={() => ed.savePart()} onMore={duplicate} />
        ) : upright ? (
          // What a thing still to do that was tapped means is said here, where there is room.
          <div className="draw-hint" role="status">
            {empty ? said || 'Add parts and join their legs. Then build it on a board.' : toldText || hint}
          </div>
        ) : (
          list
        )}

        {!found && !editing && checks.length > 0 && (
          <ul className="checks">
            {checks.map((x) => (
              <li key={x.message} className={x.severity}>
                <button onClick={() => x.refs[0] && select({ kind: 'part', ref: x.refs[0] })}>
                  <strong>{x.severity === 'danger' ? 'Danger' : 'Check'}</strong> {x.message}
                </button>
              </li>
            ))}
          </ul>
        )}
        {!editing && !empty && !found && (
          <div className="todo" data-ready={ready ? '' : undefined} data-found={ready && checks.length ? says.tone : undefined} role="group" aria-label="Still to do">
            {ready && checks.length ? (
              <button className="todo-found" onClick={showFound}>
                <strong>{says.line}</strong>
                Every part has its wires, and it has power.
              </button>
            ) : ready ? (
              <>
                <span className="todo-tick" aria-hidden="true">
                  <svg viewBox="0 0 16 16">
                    <path d="M3.5 8.4l3 3 6-6.2" />
                  </svg>
                </span>
                <span className="todo-text">
                  <strong>Ready to build</strong>
                  Every part has its wires, and it has power.
                </span>
              </>
            ) : (
              <>
                {/* On a phone, one row to swipe. */}
                <div className="todo-row">
                  <span className="todo-head">
                    Still to do <b className="todo-n">{todo.length}</b>
                  </span>
                  {listed.map((t) => (
                    <button key={t.text} data-wrong={t.wrong ? '' : undefined} aria-pressed={told === t.text} title={t.text} onClick={() => tell(t)}>
                      {t.words}
                    </button>
                  ))}
                  {todo.length > listed.length && <span>and {todo.length - listed.length} more</span>}
                </div>
                {/* Always there, so that the list does not move when it says something. */}
                <span className="todo-say" role="status" data-told={toldText ? '' : undefined}>
                  {toldText || 'Tap one to see what is missing.'}
                </span>
              </>
            )}
          </div>
        )}
        {!editing && check && !empty && (
          <>
            {upright && (
              <div className="actions">
                <button className="btn" onClick={() => ed.setAdding(true)}>
                  Add a part
                </button>
              </div>
            )}
            <CheckFoot circuit={circuit} onBreadboard={breadboard} blocked={blocked} />
          </>
        )}
        {!editing && !(check && !empty) && (
          <div className="actions">
            {blocked && <div className="field-error">{blocked}</div>}
            {upright && (
              <button className={ready ? 'btn' : 'btn next'} onClick={() => ed.setAdding(true)}>
                Add a part
              </button>
            )}
            {!(upright && empty) && (
              <button className={armed ? 'btn sure' : ready ? 'btn next' : 'btn skip'} disabled={empty} onClick={build}>
                {armed ? 'Yes, build it anyway' : 'Build it'}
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
