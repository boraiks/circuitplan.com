import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { mayStayOpen } from '../../../core/src/circuit.ts';
import type { Circuit } from '../../../core/src/circuit.ts';
import { askGround, markGround } from '../../../core/src/ask-ground.ts';
import { askJumpers, giveJumper } from '../../../core/src/ask-jumpers.ts';
import type { JumperAsk } from '../../../core/src/ask-jumpers.ts';
import { askLabels, giveLabels } from '../../../core/src/ask-labels.ts';
import type { LabelsAsk } from '../../../core/src/ask-labels.ts';
import { OTHER_LABELS } from '../../../core/src/catalog.ts';
import { askPower, givePower } from '../../../core/src/ask-power.ts';
import type { PowerAsk, PowerChoice } from '../../../core/src/ask-power.ts';
import { electricalChecks } from '../../../core/src/checks.ts';
import type { CheckResult } from '../../../core/src/checks.ts';
import { wireNamed } from '../../../core/src/compare.ts';
import { pinsInWords } from '../../../core/src/describe.ts';
import { addPart, connectSupply, leaveOpen, moveLegs, nameWire, setSupplyVolts, splitNet, swapLegs } from '../../../core/src/edit.ts';
import { isMainsNote } from '../../../core/src/files.ts';
import { notChecked } from '../../../core/src/findings.ts';
import type { FileKind } from '../../../core/src/import.ts';
import { listed } from '../../../core/src/naming.ts';
import { circuitsIn, only } from '../../../core/src/split.ts';
import { buildWith, describeChoice, missingChips, needsAdapter, swapChip } from '../../../core/src/stand-in.ts';
import { supplyIssues, validateCircuit } from '../../../core/src/validate.ts';
import { catalog } from '../data.ts';
import { FinishTick } from '../FinishTick.tsx';
import { isUpright } from '../phone.ts';
import { ShareButton } from '../ShareButton.tsx';
import { AddPart } from './AddPart.tsx';
import type { NewPart } from './AddPart.tsx';
import { AskCard, BackButton, OpenPill, SaysLine } from './AskCard.tsx';
import { EditorPanel, farSide } from './EditorPanel.tsx';
import { coveredByCard, mayBeMisread, questionsOf, readQuestions, refOf } from './asks.ts';
import type { Question } from './asks.ts';
import { FindingList } from './Findings.tsx';
import { MissingValues } from './MissingValues.tsx';
import { byNumber, kindInWords } from './PartEditor.tsx';
import { Questions } from './Questions.tsx';
import { WireIcon } from './PartIcon.tsx';
import { PartSteps, PhotoSheet } from './PhotoSheet.tsx';
import type { Look, Photo } from './PhotoSheet.tsx';
import { cardSays, flaggedBy, saidNow, settled, toCompare } from './says.ts';
import { ringReach } from './schematic.ts';
import type { PartGeo } from './schematic.ts';
import { Schematic } from './Schematic.tsx';
import { inPhotoOrder, seenAll, seenAt, seenNear, stackedBetter } from './seen.ts';
import type { Spot } from './seen.ts';
import { UndoRedo } from './UndoRedo.tsx';
import { useEditor } from './useEditor.ts';
import type { Unsure } from '../work.ts';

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
  // One of our own circuits.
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
  // The questions the student was not sure about, which are not asked again.
  unsure?: Unsure;
  // A note answered, a part left out that the student has dealt with, or a question left open.
  onReading?: (change: { notes?: string[]; left?: string[]; unsure?: Unsure }) => void;
  // It was read by AI, from a photo or a pasted answer: a finding may come from a misreading.
  aiRead?: boolean;
  // Whether it can be shared as it is now, for the menu of a phone, which has the button there.
  onSharable?: (sharable: boolean) => void;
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

export function CheckScreen({ circuit, onChange, onBuild, photo, same, onSame, example, notes, demo, shared, file, left, unsure, onReading, aiRead = false, onSharable }: Props) {
  const compare = toCompare({ example, shared });
  const [views, setViews] = useState<Views>('both');
  const [dangerOk, setDangerOk] = useState(false);
  const [blocked, setBlocked] = useState('');
  // Skip and build was pressed with something found: the card says what, in place of the questions.
  const [skipped, setSkipped] = useState(false);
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
  // What the reading asks besides the parts (asks.ts): a supply read as two voltages, a part number
  // that is no part, a supply with no voltage. Which value or kind a part is, its own card asks.
  const [answered, setAnswered] = useState<string[]>([]);
  const { volts, nears, bare } = readQuestions(circuit, notes ?? [], answered);
  // How many questions were answered here, for "2 of 6".
  const [answers, setAnswers] = useState(0);
  // Parts of the file that were left out, and the parts there were when the screen opened.
  const [leftDone, setLeftDone] = useState<string[]>([]);
  const leftOut = (left ?? []).filter((t) => !leftDone.includes(t));
  const [atStart] = useState(() => circuit.parts.map((p) => p.ref));
  const added = circuit.parts.some((p) => !atStart.includes(p.ref));
  // A note about a part that is gone says nothing any more.
  const shownNotes = (notes ?? []).filter((n) => !isMainsNote(n) && !coveredByCard(circuit, n) && !volts.some((d) => d.note === n) && !nears.some((d) => d.note === n) && !bare.some((d) => d.note === n) && !answered.includes(n)).filter((n) => {
    const ref = /^([A-Z]+\d+)(?=[ ,])/.exec(n)?.[1];
    return !ref || circuit.parts.some((p) => p.ref === ref);
  });
  const allMissing = useMemo(() => missingChips(circuit, catalog), [circuit]);
  // A part asked about by the number it is one character off is offered others once that is answered.
  const missing = allMissing.filter((m) => !nears.some((d) => d.refs.some((r) => m.refs.includes(r))));
  const adapters = useMemo(() => needsAdapter(circuit, catalog), [circuit]).filter((a) => !onAdapter.includes(a.chip.id));
  // What the checks find is written with the names already (checks.ts); the rest gets them here.
  const { names } = ed;
  const issues = useMemo(() => [...validateCircuit(circuit, catalog), ...supplyIssues(circuit, catalog)].map((i) => ({ ...i, message: names.in(i.message) })), [circuit, names]);
  // Mains is said by the checks. A file opened before the circuit itself kept it has it in its notes.
  const mains = (notes ?? []).find(isMainsNote);
  const checks = useMemo((): CheckResult[] => {
    const found = electricalChecks(circuit, catalog);
    return dangersFirst(!mains || found.some((x) => x.code === 'MAINS') ? found : [{ severity: 'danger', code: 'MAINS', message: mains, refs: [] }, ...found]);
  }, [circuit, mains]);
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
  // A chip on no supply, where there is a schematic to look at. Not one on a wire whose own question
  // asks for its voltage.
  const power = useMemo(() => {
    if (!compare) return undefined;
    const wires = [...bare.map((d) => d.name), ...(unsure?.wires ?? [])].flatMap((name) => wireNamed(circuit, name)?.name ?? []);
    return askPower(circuit, catalog, { wires, refs: unsure?.refs });
  }, [circuit, compare, bare.map((d) => d.name).join(), unsure]);
  const ground = useMemo(() => (compare && !unsure?.ground ? askGround(circuit, catalog) : undefined), [circuit, compare, unsure]);
  // Which labels a module has: about the student's own board, so it is asked of one of our own circuits
  // and of one someone sent too. That it can't be wired with other ones is said once.
  const [otherSaid, setOtherSaid] = useState<string[]>([]);
  const labels = useMemo(() => askLabels(circuit, catalog).filter((x) => !x.other || !otherSaid.includes(x.ref)), [circuit, otherSaid]);
  // And where a jumper on it is.
  const jumpers = useMemo(() => askJumpers(circuit, catalog), [circuit]);
  // A question about what is being built at all comes first.
  const questions = questionsOf(doubts, { volts, nears, bare }, missing, { ground, power, labels, jumpers });
  const question: Question | undefined = questions[0];
  const waiting = questions.length > 0 || leftOut.length > 0 || (separate.length > 1 && !both) || adapters.length > 0;
  // The list of missing values, opened from a part's card.
  const [valuing, setValuing] = useState(false);
  const blanks = issues.filter((i) => VALUE_ISSUES.has(i.code));
  const asked = waiting || selection || joining || adding || !compare || skipped || valuing ? undefined : (pieces.find((g) => g.key === againKey) ?? open.find((g) => g.key === askKey) ?? open[0]);
  // The part a question is about is shown like one asked about.
  const questionRef = question && refOf(question);
  const turningKey = questionRef ? pieces.find((g) => g.part.ref === questionRef)?.key : undefined;
  // The one before it, or the last one when all are done.
  const before = pieces[(asked ? pieces.indexOf(asked) : pieces.length) - 1];
  const goBack = !compare ? undefined : skipped ? () => setSkipped(false) : before && (() => setAgainKey(before.key));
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
  // No part is asked about any more.
  const end = !compare || allSame || skipped;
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
    const entry = g.part.part ? catalog.entry(g.part.part) : undefined;
    const family = entry?.family;
    const kind = kindInWords(family ?? g.part.kind);
    // A board by its name as people write it, not as the parts list files it: Arduino UNO.
    const board = family === 'controller' && g.part.part ? g.part.part.split('-').map((w) => (/^[A-Z]{4,}$/.test(w) ? w[0] + w.slice(1).toLowerCase() : w)).join(' ') : undefined;
    const what = g.part.kind === 'led' ? `${g.part.value ?? ''} LED`.trim() : family && !byNumber(family) ? `${g.part.value ?? ''} ${kind}`.trim() : (board ?? (entry?.module ? entry.partNumber : g.part.value ?? g.part.part ?? kind));
    return `${g.name} (${what})`;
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
  const below = asked ? 'question' : selection ? selection.kind : joining ? 'wire' : adding ? undefined : valuing ? 'values' : question?.key;
  // A part, or a wire's start, picked after another is a new card: the old one, gone, would measure 0.
  // The card at the end: what the checks found goes above it.
  const done = !waiting && !selection && !joining && !adding && !valuing && !asked && pieces.length > 0 && end;
  const card = done ? 'done' : below && `${below} ${ed.part?.ref ?? ''} ${joining?.from ?? ''}`;
  useLayoutEffect(() => {
    const el = card && main.current?.querySelector<HTMLElement>('.ask, .ask-done, .editor');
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
    const fixed = ed.fixing ? drawing.parts.find((g) => g.key === ed.fixing) : undefined;
    ed.savePart((next) => fixed && markSame(fixed, next));
  };

  // Keeping a doubted wire just clears the doubt; removing it takes away the pins the doubt
  // names (or, if it names none, the far side of the drawn wire). A part asked about which way
  // round it goes is turned round instead, and one asked about where its legs go takes the
  // legs picked.
  const resolve = (index: number, keep: boolean, pick = 0) => {
    setAnswers((n) => n + 1);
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

  // While parts are being checked, everything the checks found is said, and how many on every card; what
  // stops the build and what could not be checked come when every part is done or Build is pressed.
  // While the reading is still asked about, nothing of it is (says.ts).
  const unchecked = useMemo(() => notChecked(circuit, catalog, issues).map((u) => ({ ...u, message: names.in(u.message) })), [circuit, issues, names]);
  const said = saidNow({ checks, issues, unchecked, questions: questions.length, leftOut: leftOut.length, end: end || !!blocked });

  const sharable = pieces.length > 0 && settled({ questions: questions.length, leftOut: leftOut.length });
  useEffect(() => onSharable?.(sharable), [sharable, onSharable]);

  // The button asks for a second press, with the danger in sight: on the card where that is fixed over
  // the page, and in the list where the card is above it in the panel.
  const arm = () => {
    setBlocked('');
    setDangerOk(true);
    setTimeout(() => {
      const card = main.current?.querySelector('.ask, .ask-done');
      if (card && getComputedStyle(card).position !== 'fixed') showFound('.checks .danger');
    });
  };

  // `skip`: with parts still to check, what was found is said on the card first, and the button on it
  // builds.
  const build = (skip = !end) => {
    if (questions.length) return setBlocked('Answer the question first.');
    if (leftOut.length) return setBlocked('Add what was left out first, or choose to build without it.');
    if (skip && (checks.length || issues.length)) {
      setSkipped(true);
      if (!issues.length && checks.some((x) => x.severity === 'danger')) arm();
      return;
    }
    if (issues.length) {
      setBlocked('Fix the problems listed above first.');
      return showFound('.values, .issues');
    }
    // Danger means a part could be damaged at power on: ask once more before building.
    if (checks.some((x) => x.severity === 'danger') && !dangerOk) {
      return arm();
    }
    onBuild();
  };

  // What the card speaks of, brought above it (scroll-margin in styles.css): what stops the build, once
  // that is said, or the list of what was found. After the list is drawn, where it only now is.
  const showFound = (what = said.issues.length && !checks.some((x) => x.severity === 'danger') ? '.values, .issues' : '.found') => {
    setTimeout(() => main.current?.querySelector(what)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
  };

  // A question in the notes of the reading answered: it goes from them.
  const noteAnswered = (note: string) => {
    setAnswers((n) => n + 1);
    setAnswered([...answered, note]);
    onReading?.({ notes: (notes ?? []).filter((n) => n !== note) });
  };
  // The voltage the student picked for a supply read as two.
  const pickVolts = (d: (typeof volts)[number], value: number) => {
    edit(setSupplyVolts(circuit, d.name, value));
    noteAnswered(d.note);
  };
  // Which part one with no number, or one we don't know, is.
  const pickPart = (m: (typeof missing)[number], id: string) => {
    setAnswers((n) => n + 1);
    edit(buildWith(circuit, catalog, m, id));
  };
  // The part proposed for a number that is no part, or another one, picked from those listed then.
  const pickNear = (d: (typeof nears)[number], take: boolean) => {
    if (take) {
      const m = allMissing.find((x) => x.refs.some((r) => d.refs.includes(r)));
      edit(m ? buildWith(circuit, catalog, m, d.near) : swapChip(circuit, d.refs, d.near));
    }
    noteAnswered(d.note);
  };
  // The voltage the student gives a supply that has none on the schematic. Its name said it was one,
  // so that goes; without a voltage it stays an open wire with its name.
  const giveVolts = (d: (typeof bare)[number], volts?: number) => {
    const pin = wireNamed(circuit, d.name)?.pins[0];
    if (pin && volts !== undefined) edit(connectSupply(nameWire(circuit, pin), pin, volts));
    noteAnswered(d.note);
    if (volts === undefined) onReading?.({ unsure: { ...unsure, wires: [...(unsure?.wires ?? []), d.name] } });
  };
  // What the chips on no supply run from. Not known, they stay as they are, and the checks say so.
  const pickPower = (ask: PowerAsk, choice?: PowerChoice) => {
    setAnswers((n) => n + 1);
    if (choice) edit(givePower(circuit, catalog, ask, choice));
    else onReading?.({ unsure: { ...unsure, refs: [...(unsure?.refs ?? []), ...ask.refs] } });
  };
  const pickGround = (pick: { pin: string } | 'drawing' | undefined) => {
    if (pick === 'drawing') return ed.join(undefined, 0);
    setAnswers((n) => n + 1);
    if (pick) edit(markGround(circuit, pick.pin));
    else onReading?.({ unsure: { ...unsure, ground: true } });
  };
  const pickLabels = ({ ref }: LabelsAsk, id?: string) => {
    if (id !== undefined && id !== OTHER_LABELS) setAnswers((n) => n + 1);
    setOtherSaid(otherSaid.filter((r) => r !== ref));
    edit(giveLabels(circuit, ref, id));
  };
  const passOther = ({ ref }: LabelsAsk) => {
    setAnswers((n) => n + 1);
    setOtherSaid([...otherSaid, ref]);
  };
  const pickJumper = ({ ref, jumper }: JumperAsk, place: string) => {
    setAnswers((n) => n + 1);
    edit(giveJumper(circuit, ref, jumper, place));
  };
  // A leg with no wire on the schematic either. The part is as it was, so one found the same stays so.
  const openLeg = (pin: string) => edit(leaveOpen(circuit, pin));
  const mayOpen = (ref: string): string[] => {
    const part = circuit.parts.find((p) => p.ref === ref);
    return part ? mayStayOpen(circuit, part) : [];
  };
  const compared = (ref: string) => pieces.some((g) => g.part.ref === ref) && !open.some((g) => g.part.ref === ref);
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
  // Why it doesn't build yet is said above the button, but not on the card, which says what was found.
  const buildButton = (onCard: boolean) => (
    <div style={{ flex: 1 }}>
      {blocked && !onCard && <div className="field-error">{blocked}</div>}
      <button className={armed ? 'btn sure' : (allSame || (!compare && !waiting)) && !asked ? 'btn next' : 'btn skip'} style={{ width: '100%' }} onClick={() => build()}>
        {armed ? 'Yes, build it anyway' : end ? 'Build it' : 'Skip and build'}
      </button>
    </div>
  );
  // What can be done in the drawing right now: while a wire is on its way, and until the first
  // part is answered. After that it would only be one more thing to read.
  const hint = joining ? ed.wiringHint : Object.keys(same).length === 0 && !editing ? 'Tap anything to change it. Drag a part to move it.' : '';
  const dangers = checks.filter((x) => x.severity === 'danger').map((x) => x.message);
  const says = cardSays({ dangers, warnings: checks.length - dangers.length, issues: issues.length, armed, unchecked: said.unchecked.length });
  // While the parts are gone through, how much was found stays in sight on their cards.
  const saidOnCards = said.checks.length ? cardSays({ dangers, warnings: checks.length - dangers.length, issues: 0, armed }) : undefined;
  // It was read from a photo, and there are still parts to compare with it.
  const misread = mayBeMisread({ aiRead, found: said.checks.length, open: open.length });
  const pickFound = (ref: string) => select({ kind: 'part', ref });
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
          {/* On a phone, while a part is asked about, instead of the tools. */}
          {asked && (
            <button className="sch-skip" onClick={() => build()}>
              Skip and build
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
              askReach={photo && look && circuit.layout?.scale && lookAt?.key === (typed?.key ?? asked?.key ?? turningKey) ? ringReach(look.wide, photo, circuit.layout.scale) : undefined}
              bring={bring}
              beside={!!photo && shownViews === 'both'}
              flagged={flaggedBy(said.checks)}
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
          <h1 className="title">{example ? 'Check the circuit' : shared ? 'Check what you were sent' : file ? `Check what we read from your ${file === 'SPICE' ? 'netlist' : `${file} file`}` : 'Check what we read'}</h1>
          <div className="detail">
            {circuit.parts.length} {circuit.parts.length === 1 ? 'part' : 'parts'}, {connections} {connections === 1 ? 'connection' : 'connections'}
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
                Circuit {i + 1} <span>with {names.in(named(refs))}</span>
              </button>
            ))}
            <button className="btn" onClick={() => setBoth(true)}>
              All of them, on one board
            </button>
          </div>
        )}

        {!editing && valuing && <MissingValues circuit={circuit} names={names} issues={blanks} onValue={setValue} onTyping={setTyping} onDone={() => setValuing(false)} />}

        {/* A value typed may bring one up, which chips run from a battery: after the list. */}
        {!editing && !valuing && question && (
          <Questions
            question={question}
            names={names}
            answered={answers}
            left={questions.length}
            pinLabel={ed.pinLabel}
            onDoubt={resolve}
            onPart={pickPart}
            onNear={(take) => question.kind === 'near' && pickNear(question.near, take)}
            onVolts={(v) => (question.kind === 'volts' ? v !== undefined && pickVolts(question.volts, v) : question.kind === 'bare' && giveVolts(question.bare, v))}
            onGround={pickGround}
            onPower={(choice) => question.kind === 'power' && pickPower(question.power, choice)}
            onLabels={(id) => question.kind === 'labels' && pickLabels(question.labels, id)}
            onOther={() => question.kind === 'labels' && passOther(question.labels)}
            onJumper={(place) => question.kind === 'jumper' && pickJumper(question.jumper, place)}
          />
        )}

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
          <AskCard name={nameOf(asked)} pins={textOf(asked)} at={pieces.indexOf(asked)} done={pieces.length - open.length} total={pieces.length} board={!!asked.part.part && catalog.entry(asked.part.part)?.family === 'controller'} mayOpen={mayOpen(asked.part.ref)} onOpen={openLeg} onSame={() => markSame(asked)} onFix={() => fix(asked)} onBack={goBack} found={saidOnCards} onFound={() => showFound()} blanks={blanks.length} onBlanks={() => setValuing(true)} />
        ) : (
          done && (
            <div className="ask-done" role="status">
              <div className="ask-done-head" data-alone={compare ? undefined : ''}>
                {allSame && <FinishTick still={celebrated.current} />}
                <div>
                  {compare && <strong>{!allSame ? `${pieces.length - open.length} of ${pieces.length} parts checked` : pieces.length === 1 ? 'Checked' : `All ${pieces.length} parts checked`}</strong>}
                  <SaysLine says={says} onShow={() => showFound()} />
                </div>
                {goBack && <BackButton onBack={goBack} />}
              </div>
              <div className="ask-done-build">{buildButton(true)}</div>
            </div>
          )
        )}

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

        {said.checks.length > 0 && (
          <div className="found">
            {misread && <p className="misread">We may have misread your photo. Compare it first.</p>}
            <FindingList checks={said.checks} onPick={pickFound} />
          </div>
        )}

        {said.issues.length > 0 && !valuing && <MissingValues circuit={circuit} names={names} issues={said.issues} onValue={setValue} onTyping={setTyping} />}

        {said.issues.some((i) => !VALUE_ISSUES.has(i.code)) && (
          <ul className="issues">
            {said.issues.filter((i) => !VALUE_ISSUES.has(i.code)).map((i) => {
              const pin = `${i.ref}.${i.pin}`;
              return (
                <li key={i.message}>
                  {i.ref && circuit.parts.some((p) => p.ref === i.ref) ? (
                    <button className="issue-part" onClick={() => pickFound(i.ref!)}>
                      {i.message}
                    </button>
                  ) : (
                    i.message
                  )}
                  {/* Only for a part looked at beside the schematic: a wire the reading missed looks the same. */}
                  {i.code === 'UNCONNECTED_PIN' && compared(i.ref!) && mayOpen(i.ref!).includes(pin) && <OpenPill onOpen={() => openLeg(pin)} />}
                </li>
              );
            })}
          </ul>
        )}

        {said.unchecked.length > 0 && (
          <div className="found">
            <FindingList unchecked={said.unchecked} onPick={pickFound} />
          </div>
        )}

        {!editing && (
          <div className="actions check-actions">
            {buildButton(false)}
            {sharable && <ShareButton circuit={circuit} community={false} />}
          </div>
        )}
      </section>
    </main>
  );
}
