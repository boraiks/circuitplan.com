import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Circuit, PartKind } from '../../../core/src/circuit.ts';
import { electricalChecks } from '../../../core/src/checks.ts';
import type { CheckResult } from '../../../core/src/checks.ts';
import { bareSupplies, readKinds, readTwoWays, wireNamed } from '../../../core/src/compare.ts';
import { pinsInWords } from '../../../core/src/describe.ts';
import { isUnnamed } from '../../../core/src/devices.ts';
import { addPart, changeKind, connectSupply, moveLegs, nameWire, setSupplyVolts, splitNet, swapLegs } from '../../../core/src/edit.ts';
import { isMainsNote } from '../../../core/src/files.ts';
import { findingsOf } from '../../../core/src/findings.ts';
import type { FileKind } from '../../../core/src/import.ts';
import { listed, readNear } from '../../../core/src/naming.ts';
import { circuitsIn, only } from '../../../core/src/split.ts';
import { buildWith, describeChoice, missingChips, needsAdapter, swapChip } from '../../../core/src/stand-in.ts';
import { supplyIssues, validateCircuit } from '../../../core/src/validate.ts';
import type { Issue } from '../../../core/src/validate.ts';
import { catalog } from '../data.ts';
import { FinishTick } from '../FinishTick.tsx';
import { isUpright } from '../phone.ts';
import type { Goal } from '../work.ts';
import { AddPart } from './AddPart.tsx';
import type { NewPart } from './AddPart.tsx';
import { AskCard, BackButton } from './AskCard.tsx';
import { AskVolts } from './AskVolts.tsx';
import { EditorPanel, farSide } from './EditorPanel.tsx';
import { holdsFindings } from './goal.ts';
import { CheckFoot, FindingList, flaggedOf, Holding, Verdict } from './Findings.tsx';
import { MissingValues } from './MissingValues.tsx';
import { byNumber, kindInWords } from './PartEditor.tsx';
import { WireIcon } from './PartIcon.tsx';
import { PartSteps, PhotoSheet } from './PhotoSheet.tsx';
import type { Look, Photo } from './PhotoSheet.tsx';
import type { PartGeo } from './schematic.ts';
import { Schematic } from './Schematic.tsx';
import { inPhotoOrder, seenAll, seenAt, seenNear, stackedBetter } from './seen.ts';
import type { Spot } from './seen.ts';
import { UndoRedo } from './UndoRedo.tsx';
import { useEditor } from './useEditor.ts';

// Drawn with no part number: "transistor", or a regulator's box left blank or marked only "5V".
const noNumber = (m: { part: string; regulator?: true }) => isUnnamed(m.part) || (!!m.regulator && !/\d{3}|[A-Z]\d{2}/i.test(m.part));

// Problems the student fixes by typing a value, in the list of missing values.
const VALUE_ISSUES = new Set(['MISSING_VALUE', 'BAD_VALUE']);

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
  // It was read from an LTspice or KiCad file, or a SPICE netlist, rather than a photo.
  file?: FileKind;
  // What the file had that couldn't be brought in, until the student adds it or builds without it.
  left?: string[];
  // A note answered, or a part left out that the student has dealt with.
  onReading?: (change: { notes?: string[]; left?: string[] }) => void;
  // To build it, or only to have the schematic checked; and the goal changed from here.
  goal?: Goal;
  onGoal?: (goal: Goal) => void;
  // It was read by AI, from a photo or a pasted answer: a finding may come from a misreading.
  aiRead?: boolean;
}

const NUMBER: Record<number, string> = { 2: 'Two', 3: 'Three', 4: 'Four' };

// The checks sorted from dangers to warnings, whatever order they come in.
const dangersFirst = (list: CheckResult[]) => [...list].sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'danger' ? -1 : 1));

// A circuit is known by its chips, or by its first parts if it has none.
function named(refs: string[]): string {
  const chips = refs.filter((r) => /^(U|IC)\d/.test(r));
  return listed((chips.length ? chips : refs).slice(0, 3));
}

// The order a schematic is read in: left to right, and down where parts are above each other.
const inOrder = (a: PartGeo, b: PartGeo) => Math.round(a.x / 120) - Math.round(b.x / 120) || a.y - b.y;

// How wide the ring around a part in the photo is, at least and at most, of the photo's size: a chip
// is big, a gate less so.
const ringOf = (g?: PartGeo): [number, number] => (g?.chip ? [0.1, 0.17] : g?.gate ? [0.08, 0.13] : [0.05, 0.1]);
// A fingertip, in pixels on the screen.
const FINGER_PX = 22;

type Views = 'both' | 'drawing' | 'photo';
const VIEWS: { id: Views; label: string }[] = [
  { id: 'both', label: 'Both' },
  { id: 'drawing', label: 'Drawing' },
  { id: 'photo', label: 'Photo' },
];

export function CheckScreen({ circuit, onChange, onBuild, photo, same, onSame, example, notes, demo, shared, file, left, onReading, goal = 'build', onGoal, aiRead = false }: Props) {
  // Only to have the schematic checked: what only matters on a breadboard waits for Build.
  const check = goal === 'check';
  const [views, setViews] = useState<Views>('both');
  const [dangerOk, setDangerOk] = useState(false);
  const [blocked, setBlocked] = useState('');
  const ed = useEditor({
    circuit,
    onChange,
    onShown: () => {
      setBlocked('');
      setDangerOk(false);
    },
    // The drawing has to be there to change it. On a phone it may be further up.
    onWiring: () => {
      toDrawing();
      if (isUpright()) window.scrollTo({ top: 0, behavior: 'smooth' });
    },
  });
  const { drawing, edit, selection, select, joining, adding, setAdding, partPins } = ed;
  const toDrawing = () => {
    if (views === 'photo') setViews('both');
  };
  const separate = useMemo(() => circuitsIn(circuit), [circuit]);
  const [both, setBoth] = useState(false);
  const [onAdapter, setOnAdapter] = useState<string[]>([]);
  // A value or a supply voltage the two reads saw differently, or a value unusual for its part,
  // while it is still one of the two.
  const [answered, setAnswered] = useState<string[]>([]);
  const twoWays = readTwoWays(notes ?? []).filter((d) => {
    if (answered.includes(d.note)) return false;
    const part = circuit.parts.find((p) => p.ref === d.name);
    const supply = circuit.supplies.find((s) => s.net === d.name);
    return part ? !!part.value && d.seen.includes(part.value) : !!supply && d.seen.some((s) => parseFloat(s) === supply.volts);
  });
  // A part the reads took for different kinds, while it is still one of them.
  const kinds = readKinds(notes ?? []).filter((d) => !answered.includes(d.note) && d.kinds.includes(circuit.parts.find((p) => p.ref === d.name)?.kind as PartKind));
  // Parts marked with a number that is no part, while they still are: the part one character off it.
  const nears = readNear(notes ?? [])
    .map((d) => ({ ...d, refs: d.refs.filter((r) => circuit.parts.find((p) => p.ref === r)?.part === d.printed) }))
    .filter((d) => !answered.includes(d.note) && d.refs.length > 0);
  // Supplies the schematic gives no voltage, while their wire is there and has none.
  const bare = bareSupplies(notes ?? []).filter((d) => {
    const net = wireNamed(circuit, d.name);
    return !answered.includes(d.note) && !!net && !circuit.supplies.some((s) => s.net === net.name);
  });
  // Parts of the file that were left out, and the parts there were when the screen opened.
  const [leftDone, setLeftDone] = useState<string[]>([]);
  const leftOut = (left ?? []).filter((t) => !leftDone.includes(t));
  const [atStart] = useState(() => circuit.parts.map((p) => p.ref));
  const added = circuit.parts.some((p) => !atStart.includes(p.ref));
  // A note about a part that is gone says nothing any more.
  const shownNotes = (notes ?? []).filter((n) => !isMainsNote(n) && !twoWays.some((d) => d.note === n) && !kinds.some((d) => d.note === n) && !nears.some((d) => d.note === n) && !bareSupplies([n]).length).filter((n) => {
    const ref = /^([A-Z]+\d+)(?=[ ,])/.exec(n)?.[1];
    return !ref || circuit.parts.some((p) => p.ref === ref);
  });
  const allMissing = useMemo(() => missingChips(circuit, catalog), [circuit]);
  // A part asked about by the number it is one character off is offered others once that is answered.
  const missing = allMissing.filter((m) => !nears.some((d) => d.refs.some((r) => m.refs.includes(r))));
  const adapters = useMemo(() => needsAdapter(circuit, catalog), [circuit]).filter((a) => !onAdapter.includes(a.chip.id));
  const issues = useMemo(() => [...validateCircuit(circuit, catalog), ...supplyIssues(circuit, catalog)], [circuit]);
  // A schematic that runs from mains is a danger whatever its parts are: said first, and the build
  // waits for a second press.
  const mains = (notes ?? []).find(isMainsNote);
  const checks = useMemo((): CheckResult[] => dangersFirst([...(mains ? [{ severity: 'danger' as const, code: 'MAINS' as const, message: mains, refs: [] }] : []), ...electricalChecks(circuit, catalog)]), [circuit, mains]);
  const [askKey, setAskKey] = useState<string>();
  // A part that is looked at again.
  const [againKey, setAgainKey] = useState<string>();
  const doubts = circuit.doubts ?? [];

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
  // Checking only, which chip stands in for one we don't know, which circuit to build and the
  // adapter boards are for the way to Build. Which part one with no number is, is a question about
  // the reading.
  const asking = check ? missing.filter(noNumber) : missing;
  const waiting = doubts.length > 0 || twoWays.length > 0 || kinds.length > 0 || nears.length > 0 || bare.length > 0 || leftOut.length > 0 || asking.length > 0 || (!check && ((separate.length > 1 && !both) || adapters.length > 0));
  // Checking only, the parts are confirmed one by one where they were read by AI: nothing else can
  // be misread.
  const asked = waiting || selection || joining || adding || (check && !aiRead) ? undefined : (pieces.find((g) => g.key === againKey) ?? open.find((g) => g.key === askKey) ?? open[0]);
  // A part asked about which way round it goes, or where its legs go, is shown like one asked about.
  const turning = doubts.find((d) => d.turn || d.legs);
  const turningKey = turning ? pieces.find((g) => g.part.ref === turning.pins[0].slice(0, turning.pins[0].indexOf('.')))?.key : undefined;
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
  // A value typed into the list of missing ones: it was missing, not wrong, so a part already
  // checked stays checked.
  const [typing, setTyping] = useState<string>();
  const setValue = (ref: string, value: string) => {
    const next = { ...circuit, parts: circuit.parts.map((p) => (p.ref === ref ? { ...p, value } : p)) };
    const kept = Object.fromEntries(pieces.filter((g) => g.part.ref === ref && same[g.key] === stateOf(g)).map((g) => [g.key, stateOf(g, next)]));
    const was = blocked;
    edit(next);
    if (Object.keys(kept).length) onSame({ ...same, ...kept });
    // An edit clears what stopped the build; the list stays until nothing in it is left.
    if (was && [...validateCircuit(next, catalog), ...supplyIssues(next, catalog)].length) setBlocked(was);
  };
  const typed = typing ? pieces.find((g) => g.part.ref === typing) : undefined;
  const fix = (g: PartGeo) => {
    setAskKey(g.key);
    select({ kind: 'part', ref: g.part.ref, key: g.key });
    ed.setFixing(g.key);
  };
  const allSame = !waiting && open.length === 0 && pieces.length > 0;
  // Checking a reading by AI, the findings wait until every part is confirmed, or Check now is
  // pressed. Once shown they stay: a part changed afterwards is the student's own.
  const [early, setEarly] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  useEffect(() => {
    if (check && allSame) setConfirmed(true);
  }, [check, allSame]);
  const holding = holdsFindings({ goal, aiRead, early, confirmed, allSame });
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
    const kind = kindInWords(family ?? g.part.kind);
    const what = g.part.kind === 'led' ? `${g.part.value ?? ''} LED`.trim() : family && !byNumber(family) ? `${g.part.value ?? ''} ${kind}`.trim() : (g.part.value ?? g.part.part ?? kind);
    return `${g.name}, ${what}`;
  };
  // Where in the photo to look: at the part whose value is being typed, the one asked about, the one
  // picked (in the drawing, in the photo or one by one), the one being wired, or the one asked which
  // way round it goes. Picking a part puts the question away until the part is closed again, so
  // only one of them is ever ringed.
  const picked = selection?.kind === 'part' ? drawing.parts.find((g) => g.part.ref === selection.ref && (!selection.key || g.key === selection.key)) : undefined;
  const lookAt = typed ?? asked ?? picked ?? drawing.parts.find((g) => g.pins.some((p) => p.id === joining?.from)) ?? pieces.find((g) => g.key === turningKey);
  const spot = lookAt && seenAt(circuit.layout, lookAt.key);
  // A part picked is ringed wherever it was seen: a chip drawn in pieces at each of them, the piece
  // that was picked in full and the others lightly.
  const also = lookAt && lookAt === picked ? seenAll(circuit.layout, lookAt.part.ref) : [];
  const ringed = spot ?? also[0];
  // Wide, but not so wide that the part next to it is inside as well.
  const others = Object.keys(circuit.layout?.seen ?? {}).flatMap((ref) => seenAll(circuit.layout, ref));
  const next = ringed ? Math.min(...others.filter((s) => s !== ringed).map((s) => Math.hypot(s.x - ringed.x, s.y - ringed.y))) : Infinity;
  const [least, most] = ringOf(lookAt);
  const look: Look | undefined = ringed && { x: ringed.x, y: ringed.y, wide: Math.min(most, Math.max(least, (next / 1000) * 0.7)), more: also.filter((s) => s !== ringed) };

  // --- the photo and the drawing, one beside the other ---

  // The parts in the order they are in the photo, to go through one by one: piece by piece, as they
  // are asked about.
  const inPhoto = inPhotoOrder(pieces.map((g) => ({ key: g.key, ref: g.part.ref, at: seenAt(circuit.layout, g.key) })));
  const stepAt = picked ? inPhoto.findIndex((p) => p.key === picked.key) : -1;
  // A part picked in the photo or one by one is picked in the drawing too, and shown there.
  const [bring, setBring] = useState<{ key: string; n: number }>();
  const pick = (ref: string, key: string) => {
    if (joining) return;
    select({ kind: 'part', ref, key });
    toDrawing();
    setBring((b) => ({ key, n: (b?.n ?? 0) + 1 }));
  };
  // A tap on the photo picks the piece seen nearest to it: inside the widest ring it could have, or
  // under the fingertip on a photo shown small.
  const tapPhoto = (tap: Spot, px: number) => {
    if (!photo) return;
    const size = Math.min(photo.width, photo.height * 1.4);
    const near = seenNear(
      pieces.flatMap((g) => {
        const at = seenAt(circuit.layout, g.key);
        return at ? [{ key: g.key, at, reach: Math.max(FINGER_PX * px, size * ringOf(g)[1]) }] : [];
      }),
      tap,
      photo.width,
      photo.height,
    );
    const g = pieces.find((x) => x.key === near);
    if (g) pick(g.part.ref, g.key);
  };

  // On a phone the pictures fill what the question or the editor at the bottom leaves free
  // (styles.css).
  const main = useRef<HTMLElement>(null);
  const below = asked ? 'question' : selection ? selection.kind : joining ? 'wire' : undefined;
  // A part, or a wire's start, picked after another is a new card: the old one, gone, would measure 0.
  const card = below && `${below} ${ed.part?.ref ?? ''} ${joining?.from ?? ''}`;
  useLayoutEffect(() => {
    const el = card && main.current?.querySelector<HTMLElement>('.ask, .editor');
    if (!el) return;
    const measure = () => el.isConnected && main.current?.style.setProperty('--ask', `${el.offsetHeight}px`);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, [card]);

  // They are at the top of the page.
  useEffect(() => {
    if (selection && isUpright()) window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [selection]);

  // The photo and the drawing one above the other, or side by side: whichever shows the smaller of
  // the two bigger, by their shapes and the room there is. The drawing's shape is taken as it was
  // first drawn, so that moving a part doesn't rearrange the screen.
  const sheets = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState<{ w: number; h: number }>();
  useLayoutEffect(() => {
    const el = sheets.current;
    if (!el) return;
    const measure = () => el.clientWidth && el.clientHeight && setRoom((was) => (was?.w === el.clientWidth && was.h === el.clientHeight ? was : { w: el.clientWidth, h: el.clientHeight }));
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  const [drawnShape] = useState(() => (drawing.ink.maxX - drawing.ink.minX + 24) / Math.max(1, drawing.ink.maxY - drawing.ink.minY + 24));
  const stacked = !!photo && (room ? stackedBetter(photo.width / photo.height, drawnShape, room) : photo.width > photo.height * 1.45);

  const savePart = () => {
    // Checking only, a part the student changed is as they want it, whether or not it was asked about.
    const fixed = ed.fixing ? drawing.parts.find((g) => g.key === ed.fixing) : check && aiRead ? picked : undefined;
    ed.savePart((next) => fixed && markSame(fixed, next));
  };

  // Keeping a doubted wire just clears the doubt; removing it takes away the pins the doubt
  // names (or, if it names none, the far side of the drawn wire). A part asked about which way
  // round it goes is turned round instead, and one asked about where its legs go takes the
  // legs picked.
  const resolve = (index: number, keep: boolean, pick = 0) => {
    const doubt = doubts[index];
    const rest = doubts.filter((_, i) => i !== index);
    const settled = { ...circuit, doubts: rest.length ? rest : undefined };
    if (doubt.legs) return edit(moveLegs(settled, doubt.pins[0].slice(0, doubt.pins[0].indexOf('.')), doubt.legs[pick].take));
    if (keep) return edit(settled);
    if (doubt.turn) return edit(swapLegs(settled, doubt.pins[0], doubt.pins[1]));
    const drawn = drawing.wires.find((w) => w.doubt === index);
    const net = circuit.nets.find((n) => n.pins.includes(doubt.pins[0]));
    const away = doubt.away ?? (drawn ? farSide(drawing.wires, drawn) : undefined);
    edit(away && net ? splitNet(settled, net.name, away) : settled);
  };

  const build = () => {
    if (doubts.length) return setBlocked(doubts[0].legs ? 'Pick where the legs of the highlighted part go first.' : doubts[0].turn ? 'Decide which way round the highlighted part goes first.' : 'Decide on the highlighted wire first.');
    if (twoWays.length || kinds.length || nears.length) return setBlocked('Pick what your schematic shows first.');
    if (bare.length) return setBlocked(`Give ${bare[0].name} its voltage first, or pick None.`);
    if (leftOut.length) return setBlocked('Add what was left out first, or choose to build without it.');
    if (issues.length) return setBlocked('Fix the problems listed above first.');
    // Danger means a part could be damaged at power on: ask once more before building.
    if (checks.some((x) => x.severity === 'danger') && !dangerOk) {
      setDangerOk(true);
      return setBlocked(mains && !checks.some((x) => x.severity === 'danger' && x.code !== 'MAINS') ? 'Mains can kill. Build only the low-voltage part.' : 'This could damage a part when the power goes on.');
    }
    onBuild();
  };

  // The value or voltage the student picked from what the two reads saw.
  const pickRead = (d: (typeof twoWays)[number], choice: string) => {
    const part = circuit.parts.find((p) => p.ref === d.name);
    if (part && part.value !== choice) setValue(d.name, choice);
    else if (!part) edit(setSupplyVolts(circuit, d.name, parseFloat(choice)));
    setAnswered([...answered, d.note]);
    onReading?.({ notes: (notes ?? []).filter((n) => n !== d.note) });
  };
  // The kind the student picked from what the reads saw.
  const pickKind = (d: (typeof kinds)[number], kind: PartKind) => {
    if (circuit.parts.find((p) => p.ref === d.name)?.kind !== kind) edit(changeKind(circuit, d.name, kind));
    setAnswered([...answered, d.note]);
    onReading?.({ notes: (notes ?? []).filter((n) => n !== d.note) });
  };
  // The part proposed for a number that is no part, or another one, picked from those listed then.
  const pickNear = (d: (typeof nears)[number], take: boolean) => {
    if (take) {
      const m = allMissing.find((x) => x.refs.some((r) => d.refs.includes(r)));
      edit(m ? buildWith(circuit, catalog, m, d.near) : swapChip(circuit, d.refs, d.near));
    }
    setAnswered([...answered, d.note]);
    onReading?.({ notes: (notes ?? []).filter((n) => n !== d.note) });
  };
  // The voltage the student gives a supply that has none on the schematic. Its name said it was one,
  // so that goes; without a voltage it stays an open wire with its name.
  const giveVolts = (d: (typeof bare)[number], volts?: number) => {
    const pin = wireNamed(circuit, d.name)?.pins[0];
    if (pin && volts !== undefined) edit(connectSupply(nameWire(circuit, pin), pin, volts));
    setAnswered([...answered, d.note]);
    onReading?.({ notes: (notes ?? []).filter((n) => n !== d.note) });
  };
  const leftDealt = (text: string) => {
    setLeftDone([...leftDone, text]);
    onReading?.({ left: (left ?? []).filter((t) => t !== text) });
  };

  const addNew = ({ kind, value, entry }: NewPart) => {
    const { circuit: next, ref } = addPart(circuit, kind, value, entry?.id, entry?.family);
    setAdding(false);
    ed.setFixing(undefined);
    ed.setAdded(ref);
    ed.setError('');
    ed.setDraft(value ?? '');
    edit(next, { kind: 'part', ref, key: ref });
  };

  const editing = !!(selection || joining || adding);
  // After the warning about a danger, the button itself asks for the second press.
  const armed = dangerOk && checks.some((x) => x.severity === 'danger');
  const buildButton = (
    <div style={{ flex: 1 }}>
      {blocked && <div className="field-error">{blocked}</div>}
      <button className={armed ? 'btn sure' : allSame && !asked ? 'btn next' : 'btn skip'} style={{ width: '100%' }} onClick={build}>
        {armed ? 'Yes, build it anyway' : allSame ? 'Build it' : 'Skip and build'}
      </button>
    </div>
  );
  // What can be done in the drawing right now: while a wire is on its way, and until the first
  // part is answered. After that it would only be one more thing to read.
  const hint = joining ? ed.wiringHint : Object.keys(same).length === 0 && !editing ? 'Tap anything to change it. Drag a part to move it.' : '';
  // While parts are being checked, only what could burn a part is said; the rest of the
  // checks, and what stops the build, come when every part is done or Build is pressed.
  // Checking only, everything is said at once, sorted by what it means: what is about the reading
  // is asked as it is when building, and the rest is the findings.
  const found = check ? findingsOf(circuit, catalog, checks, issues, { unknownSupplies: bare.map((d) => d.name) }) : undefined;
  const shownChecks = found ? found.reading.filter((x): x is CheckResult => 'severity' in x) : checks.filter((x) => x.severity === 'danger' || allSame);
  const shownIssues = found ? found.reading.filter((x): x is Issue => !('severity' in x)) : allSame || blocked ? issues : [];
  const flagged = found && !holding ? flaggedOf(found) : undefined;
  const dangers = checks.filter((x) => x.severity === 'danger').length;
  // From checking to building: on through the same steps as Build it, a danger asked about twice.
  const breadboard = () => {
    onGoal?.('build');
    build();
  };
  // From building to checking, on this screen: what was said about the build goes.
  const turnToCheck = () => {
    setBlocked('');
    setDangerOk(false);
    onGoal?.('check');
  };
  const findMistakes = onGoal && (
    <button className="share-button find-mistakes" onClick={turnToCheck}>
      Find mistakes
    </button>
  );
  const connections = circuit.nets.filter((n) => n.pins.length > 0).length;

  const shownViews = photo ? views : 'drawing';
  return (
    <main className="main check" ref={main}>
      <section className="panel sch-panel" aria-label="Schematic">
        <div className="sch-bar">
          <div className="edit-tools" role="toolbar" aria-label="Change the drawing">
            <button
              aria-pressed={adding}
              onClick={() => {
                const on = !adding;
                ed.setJoining(undefined);
                select(undefined);
                setAdding(on);
                if (on) toDrawing();
              }}
            >
              <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                <path d="M8 3V13M3 8H13" />
              </svg>
              <span>
                Add<span className="tool-more"> a part</span>
              </span>
            </button>
            <button aria-pressed={!!joining} onClick={() => (joining ? ed.setJoining(undefined) : ed.join())}>
              <WireIcon />
              <span>Wire</span>
            </button>
          </div>
          <UndoRedo ed={ed} />
          {/* On a phone, while a part is asked about, instead of the tools: what stops the build is
              told further down the page. */}
          {asked && !check && (
            <button
              className="sch-skip"
              onClick={() => {
                build();
                setTimeout(() => document.querySelector('.main.check > .step-panel')?.scrollIntoView({ block: 'end', behavior: 'smooth' }));
              }}
            >
              Skip and build
            </button>
          )}
          {/* Beside it, where the photo's views leave room. */}
          {asked && !check && !photo && onGoal && (
            <button className="share-button find-mistakes sch-find" onClick={turnToCheck}>
              Find mistakes
            </button>
          )}
          {photo && (
            <div className="views sch-views" role="group" aria-label="Show">
              {VIEWS.map((v) => (
                <button key={v.id} aria-pressed={views === v.id} onClick={() => setViews(v.id)}>
                  {v.label}
                </button>
              ))}
            </div>
          )}
        </div>
        <div ref={sheets} className="sheets" data-views={shownViews} data-stacked={stacked ? '' : undefined}>
          {photo && shownViews !== 'drawing' && (
            <PhotoSheet photo={photo} look={look} onTap={joining ? undefined : tapPhoto}>
              {/* Only where something was seen in the photo. */}
              {inPhoto.some((p) => p.at) && <PartSteps at={stepAt < 0 ? undefined : stepAt} total={inPhoto.length} off={!!joining} onStep={(i) => pick(inPhoto[i].ref, inPhoto[i].key)} />}
            </PhotoSheet>
          )}
          {shownViews !== 'photo' && (
            <Schematic
              drawing={drawing}
              selection={selection}
              connecting={!!joining}
              connectFrom={joining?.from}
              asked={typed?.key ?? asked?.key ?? turningKey}
              bring={bring}
              beside={!!photo && shownViews === 'both'}
              flagged={flagged}
              badges={partPins.length === 2 && partPins.every((p) => !p.name) ? partPins.map((p) => p.pin) : undefined}
              onSelect={select}
              onPickPin={ed.pickPin}
              onMove={ed.move}
            />
          )}
        </div>
        {shownViews !== 'photo' && (
          <div className="sch-hint" data-now={joining ? '' : undefined} data-quiet={hint ? undefined : ''}>
            {hint || ' '}
          </div>
        )}
      </section>
      <section className="panel step-panel">
        <div className="check-head">
          <h1 className="title">{check && shared ? 'A schematic, checked' : example ? 'Check the circuit' : shared ? 'Check what you were sent' : file ? `Check what we read from your ${file === 'SPICE' ? 'netlist' : `${file} file`}` : 'Check what we read'}</h1>
          <div className="detail">
            {circuit.parts.length} {circuit.parts.length === 1 ? 'part' : 'parts'}, {connections} {connections === 1 ? 'connection' : 'connections'}
          </div>
          {check && shared && <div className="detail">This is the drawing as it was sent. The findings are about this drawing.</div>}
        </div>

        {demo && (
          <div className="demo-note">
            <strong>Demo reading</strong>
            <span>This is the example circuit, not your photo: no reading model is connected yet.</span>
          </div>
        )}

        {found && (holding ? <Holding done={pieces.length - open.length} total={pieces.length} onNow={() => setEarly(true)} /> : <Verdict findings={found} early={aiRead && early && !confirmed && !allSame} />)}

        {/* One thing at a time: these come back when what is open is done. */}
        {!check && !editing && separate.length > 1 && !both && (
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

        {!editing && asking.map((m) => (
          <div key={m.refs.join()} className="choice" role="group" aria-label={`Instead of ${m.part || 'the regulator'}`}>
            <div>
              <strong>{noNumber(m) ? `Which ${m.regulator ? 'regulator' : m.part} is ${listed(m.refs)}?` : `${m.part} isn't in our parts list`}</strong>
              <div>
                {noNumber(m)
                  ? 'Your schematic has no part number. Pick the one you have: each type has its own leg order.'
                  : m.symbol || m.regulator
                    ? 'You can build it with one of the same kind. It is a different part, so it may behave differently.'
                    : 'You can build it with a chip that does the same job. It is a different chip, so it may behave differently.'}
              </div>
            </div>
            {m.choices.map((e) => (
              <button key={e.id} className="btn" onClick={() => edit(buildWith(circuit, catalog, m, e.id))}>
                {e.id} <span>{describeChoice(e)}</span>
              </button>
            ))}
          </div>
        ))}

        {!check && !editing && adapters.map((a) => (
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
          <AskCard name={nameOf(asked)} pins={textOf(asked)} at={pieces.indexOf(asked)} done={pieces.length - open.length} total={pieces.length} compare={!example} board={!!asked.part.part && catalog.entry(asked.part.part)?.family === 'controller'} onSame={() => markSame(asked)} onFix={() => fix(asked)} onBack={goBack} />
        ) : (
          !check &&
          allSame &&
          !editing && (
            <div className="ask-done" role="status">
              <div className="ask-done-head">
                <FinishTick still={celebrated.current} />
                <div>
                  <strong>{pieces.length === 1 ? 'Checked' : `All ${pieces.length} parts checked`}</strong>
                  <span>{issues.length ? 'Fix the problems below, then build it.' : dangers ? `Look at the ${dangers === 1 ? 'warning' : 'warnings'} below before you build it.` : 'Ready to build.'}</span>
                </div>
                {goBack && <BackButton onBack={goBack} />}
              </div>
              <div className="ask-done-build">
                {buildButton}
                {findMistakes}
              </div>
            </div>
          )
        )}

        {!editing && doubts.map((d, i) =>
          d.legs ? (
            <div key={d.pins.join()} className="doubt" role="alert">
              <div>
                <strong>{`${d.pins[0].slice(0, d.pins[0].indexOf('.'))}: which way are its legs?`}</strong>
                <div>{d.note}</div>
              </div>
              <div className="doubt-actions">
                {d.legs.map((choice, k) => (
                  <button key={choice.label} className="btn" onClick={() => resolve(i, k === 0, k)}>
                    {choice.label}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div key={d.pins.join()} className="doubt" role="alert">
              <div>
                <strong>{d.turn ? 'Not sure which way round this goes' : 'Not sure about this wire'}</strong>
                <div>{d.turn ? d.note : `${ed.pinLabel(d.pins[0])} to ${ed.pinLabel(d.pins[1])}. ${d.note}`}</div>
              </div>
              <div className="doubt-actions">
                <button className="btn" onClick={() => resolve(i, true)}>
                  {d.turn ? 'Keep it as shown' : 'Keep it'}
                </button>
                <button className="btn" onClick={() => resolve(i, false)}>
                  {d.turn ? 'Turn it round' : 'Remove'}
                </button>
              </div>
            </div>
          ),
        )}

        {!editing && kinds.map((d) => (
          <div key={d.note} className="doubt" role="alert">
            <div>
              <strong>{`Which kind is ${d.name}?`}</strong>
              <div>The reads of your photo saw it differently. Pick the one your schematic shows.</div>
            </div>
            <div className="doubt-actions">
              {d.kinds.map((k) => (
                <button key={k} className="btn" onClick={() => pickKind(d, k)}>
                  {kindInWords(k)}
                </button>
              ))}
            </div>
          </div>
        ))}

        {!editing && nears.map((d) => (
          <div key={d.note} className="doubt" role="alert">
            <div>
              <strong>{`Which part ${d.refs.length === 1 ? 'is' : 'are'} ${listed(d.refs)}?`}</strong>
              <div>{`Your schematic says ${d.printed}, which isn't a part we know. It may be ${d.near}.`}</div>
            </div>
            <div className="doubt-actions">
              <button className="btn" onClick={() => pickNear(d, true)}>
                {d.near}
              </button>
              <button className="btn" onClick={() => pickNear(d, false)}>
                Another one
              </button>
            </div>
          </div>
        ))}

        {!editing && twoWays.map((d) => (
          <div key={d.note} className="doubt" role="alert">
            <div>
              <strong>{circuit.parts.some((p) => p.ref === d.name) ? `Which value is ${d.name}?` : `Which voltage is ${d.name}?`}</strong>
              <div>{d.unusual ? `${d.seen[0]} is unusual for ${d.unusual}.` : 'The reads of your photo saw it differently.'} Pick the one your schematic shows.</div>
            </div>
            <div className="doubt-actions">
              {d.seen.map((s) => (
                <button key={s} className="btn" onClick={() => pickRead(d, s)}>
                  {s}
                </button>
              ))}
            </div>
          </div>
        ))}

        {!editing && bare.map((d) => <AskVolts key={d.note} name={d.name} onVolts={(v) => giveVolts(d, v)} onLeave={() => giveVolts(d)} />)}

        {!editing && leftOut.map((text) => (
          <div key={text} className="doubt" role="alert">
            <div>
              <strong>Not all of your file is here</strong>
              <div>{text} The circuit is not complete without it.</div>
            </div>
            <div className="doubt-actions">
              <button
                className="btn"
                onClick={() => {
                  select(undefined);
                  setAdding(true);
                  toDrawing();
                }}
              >
                Add a part
              </button>
              <button className="btn" onClick={() => leftDealt(text)}>
                {added ? 'It is added' : 'Build without it'}
              </button>
            </div>
          </div>
        ))}

        {adding ? (
          <AddPart volts={ed.volts} onAdd={addNew} onSupply={(v) => ed.join(undefined, v)} onCancel={() => setAdding(false)} />
        ) : (
          <EditorPanel ed={ed} volts={ed.volts} onSave={savePart} />
        )}

        {!editing && shownNotes.length > 0 && (
          <details className="read-notes">
            <summary>
              {shownNotes.length === 1 ? 'A note' : `${shownNotes.length} notes`} {file ? 'from the file' : 'from the reading'}
            </summary>
            <ul>
              {shownNotes.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          </details>
        )}

        {shownChecks.length > 0 && (
          <ul className="checks">
            {shownChecks.map((x) => (
              <li key={x.message} className={x.severity}>
                <button onClick={() => x.refs[0] && select({ kind: 'part', ref: x.refs[0] })}>
                  <strong>{x.severity === 'danger' ? 'Danger' : 'Check'}</strong> {x.message}
                </button>
              </li>
            ))}
          </ul>
        )}

        {shownIssues.length > 0 && <MissingValues circuit={circuit} issues={shownIssues} onValue={setValue} onTyping={setTyping} />}

        {shownIssues.some((i) => !VALUE_ISSUES.has(i.code)) && (
          <ul className="issues">
            {shownIssues.filter((i) => !VALUE_ISSUES.has(i.code)).map((i) => (
              <li key={i.message}>{i.message}</li>
            ))}
          </ul>
        )}

        {found && !holding && <FindingList findings={found} onPick={(ref) => select({ kind: 'part', ref })} />}

        {!editing && (check ? <CheckFoot circuit={circuit} onBreadboard={breadboard} blocked={blocked} /> : (
            <div className="actions">
              {buildButton}
              {findMistakes}
            </div>
          ))}
      </section>
    </main>
  );
}
