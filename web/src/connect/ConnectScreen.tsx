// "What do you have?": the student picks a board and modules, by picture or by typing, and sees which wire goes
// where. The wires come from core (connect.ts); from here they go to the breadboard build, as any circuit does.

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { FormEvent } from 'react';
import { labelsAsked, setsOf } from '../../../core/src/ask-labels.ts';
import { namesFor } from '../../../core/src/called.ts';
import { electricalChecks } from '../../../core/src/checks.ts';
import type { CheckResult } from '../../../core/src/checks.ts';
import type { Circuit } from '../../../core/src/circuit.ts';
import { freePins, pinBlock, POWER } from '../../../core/src/connect.ts';
import type { ConnectAnswer, ConnectAsk, ConnectProblem } from '../../../core/src/connect.ts';
import { FindingList } from '../check/Findings.tsx';
import { basicFindable, find, libraryFindable } from '../parts/find.ts';
import type { LibraryItem } from '../parts/library.ts';
import { pictureNow, wantOthers } from '../parts/pictures.ts';
import '../parts/stills.ts';
import { copyText } from '../read/clipboard.ts';
import { savePng } from '../savePng.ts';
import { ShareButton, ShareIcon } from '../ShareButton.tsx';
import { scrolledTo } from '../route.ts';
import { keepConnect, keptConnect } from '../work.ts';
import type { Handed } from '../work.ts';
import { Bench, printed } from './Bench.tsx';
import type { Opened } from './Bench.tsx';
import { batteryOf } from './battery.ts';
import { benchOf, colourSignals } from './bench.ts';
import { BoardStrip } from './BoardStrip.tsx';
import { EmptyArt } from './EmptyArt.tsx';
import { boardsIn, KINDS, kindOf, modulesIn, offeredIn } from './have.ts';
import { parseHave, typedNow } from './parse.ts';
import type { Found } from './parse.ts';
import { catalog, library, others as named } from './parts.ts';
import { pickerOf } from './pick.ts';
import { Shelf } from './Shelf.tsx';
import { addParts, answer, askAgain, builtOf, closeNotices, fromLink, movedIn, movePin, moveWires, nothing, openNotices, pickBoard, removePart, reopened, waitedFor } from './state.ts';
import type { Connected } from './state.ts';
import { addedSaid, BUTTONS, HEADINGS, notModuleSaid, partsSaid, PLACEHOLDER, removedSaid, SAYS, unknownSaid } from './texts.ts';
import { Advice, WireTable } from './WireTable.tsx';
import { keptColours } from './wire-colours.ts';

const boards = boardsIn(library);
const modules = modulesIn(library);
// A module we can't wire yet has no tile, but it is known when it is typed or comes from a link.
const offered = offeredIn(library);
const all = [...boards, ...modules];
const items = new Map(all.map((i) => [i.id, i]));
const groups = KINDS.map((kind) => ({ kind, items: offered.filter((m) => kindOf(m) === kind) })).filter((g) => g.items.length);
// A resistor or an LED is a part we know, but not one that is wired here.
const others = () => [...named, ...(['resistor', 'led', 'capacitor', 'diode'] as const).map((k) => basicFindable(k, k))];

const UNO = 'ARDUINO-UNO';
const EXAMPLE = [UNO, 'HC-SR04'];
// The driver a motor with none can go on.
const DRIVER: Record<string, string> = { 'TT-MOTOR': 'L9110S', '28BYJ-48': 'ULN2003-BOARD' };
// What our checks say of a circuit that must not be built, and what is only worth a look.
const STOPS = new Set<ConnectProblem['code']>(['CIRCUIT', 'NO_ROOM']);
// Nothing is wrong yet: there is more to pick, or something to look at first. Said as quietly as what the checks advise.
const QUIET = new Set<ConnectProblem['code']>(['NO_DRIVER', 'NO_PIN_FOR_ALL', 'LEFT_FREE', 'SAME_ADDRESS']);

interface Props {
  // From a link, or a part's page: what to start from, or to add.
  have?: string[];
  onTaken: () => void;
  // With what moved of what the student may have built before.
  onBuild: (c: Circuit, handed: Handed) => void;
  onCheck: (c: Circuit, handed: Handed) => void;
  onDraw: () => void;
}

const PictureIcon = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <rect x="1.8" y="2.8" width="12.4" height="10.4" rx="1.8" />
    <path d="M2.2 11.400l3.400-3.400 2.800 2.800 1.900-1.900 3.400 3.200" />
    <circle cx="10.6" cy="6" r="0.6" />
  </svg>
);
const CheckIcon = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="8" cy="8" r="6.2" />
    <path d="M5.4 8.300l1.900 1.900 3.500-3.900" />
  </svg>
);

// On a phone the shelf is a page of its own, before the wires, and those are a list (as in styles.css).
const PHONE = '(max-width: 900px)';
const wideAs = (query: string) => typeof window !== 'undefined' && window.matchMedia(query).matches;
const useWide = (query: string): boolean =>
  useSyncExternalStore(
    useCallback((f) => {
      const m = window.matchMedia(query);
      m.addEventListener('change', f);
      return () => m.removeEventListener('change', f);
    }, [query]),
    () => wideAs(query),
  );
// The same function for as long as the screen is there, that does what the last one given does.
function useSame<A extends unknown[], R>(f: (...a: A) => R): (...a: A) => R {
  const last = useRef(f);
  useLayoutEffect(() => {
    last.current = f;
  });
  return useCallback((...a: A) => last.current(...a), []);
}

// The screen comes in a few pieces, one frame after the other, so that the first is there as soon as it can be and no
// tap waits for all of them: what it was opened for, then the rest around it, then what is further down the shelf.
// All at once where the page goes back to a place further down it.
const ALL = 3;
function usePieces(): number {
  const [n, setN] = useState(() => (scrolledTo() ? ALL : 0));
  useEffect(() => {
    if (n >= ALL) return;
    let wait: ReturnType<typeof setTimeout> | undefined;
    const frame = requestAnimationFrame(() => (wait = setTimeout(() => setN(n + 1))));
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(wait);
    };
  }, [n]);
  return n;
}

export function ConnectScreen({ have, onTaken, onBuild, onCheck, onDraw }: Props) {
  // What a link brings is there from the first look.
  const [now, setNow] = useState<Connected>(() => {
    const kept = reopened(keptConnect(), catalog);
    return have ? fromLink(kept, have, catalog) : kept;
  });
  const pieces = usePieces();
  // A link's wires come before the shelf and the table, on a wide screen.
  const [wiresFirst] = useState(() => !!now.said.board && now.said.parts.length > 0);
  const { said, result } = now;
  // Kept with the parts, so that a wire has its colour also after a look at the build, and in it.
  const [colours] = useState(keptColours);
  // The colours start anew where all wires do, and where a part that was asked about gets its own: a link has them in the
  // order of the parts. A part that is added or taken away changes none.
  const showAnew = (next: Connected) => {
    colours.clear();
    show(next);
  };
  const [text, setText] = useState('');
  // What was typed and still needs a word from the student.
  const [left, setLeft] = useState<Found[]>([]);
  const [told, setTold] = useState('');
  // What is lit of the diagram (pick.ts).
  const [picker] = useState(pickerOf);
  const phone = useWide(PHONE);
  // On a phone, first the parts and then their wires.
  const [picking, setPicking] = useState(() => !said.board || !said.parts.length);
  const turnTo = (parts: boolean) => {
    setPicking(parts);
    window.scrollTo(0, 0);
  };
  const [opened, setOpened] = useState<Opened>();
  const [blocked, setBlocked] = useState(false);
  const [copied, setCopied] = useState<'yes' | 'no'>();
  const [saving, setSaving] = useState(false);
  const [unsaved, setUnsaved] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const page = useRef<HTMLElement>(null);

  // Once there is time for it: the wires come first. What is not kept yet when the page goes is kept then.
  const unkept = useRef<() => void>(undefined);
  useEffect(() => {
    const keep = () => {
      unkept.current = undefined;
      keepConnect(said.board || said.parts.length ? { ...said, colours: [...colours] } : null);
    };
    unkept.current = keep;
    const wait = setTimeout(keep, 120);
    return () => clearTimeout(wait);
  }, [said, colours]);
  useEffect(() => {
    const now = () => unkept.current?.();
    window.addEventListener('pagehide', now);
    return () => {
      window.removeEventListener('pagehide', now);
      now();
    };
  }, []);

  const show = useCallback((next: Connected) => {
    setNow(next);
    setOpened(undefined);
    setBlocked(false);
    setCopied(undefined);
    setUnsaved(false);
  }, []);
  const add = useCallback(
    (ids: string[], from = now) => {
      const next = addParts(from, ids, catalog);
      show(next);
      const fresh = next.said.parts.slice(from.said.parts.length);
      if (!fresh.length) return;
      picker.act({ do: 'clear' });
      const wires = next.result.wires.filter((g) => fresh.some((p) => p.ref === g.ref)).reduce((n, g) => n + g.rows.length, 0);
      setTold(addedSaid(fresh.map((p) => items.get(p.part)?.name ?? p.part).join(', '), wires));
    },
    [now, show, picker],
  );
  const board = (id?: string) => showAnew(pickBoard(now, id, catalog));
  const remove = (ref: string) => {
    const name = result.names[ref] ?? '';
    show(removePart(now, ref, catalog));
    setTold(removedSaid(name));
  };

  // What a link brought is taken once, and then the address is the screen's own.
  const taken = useRef(have);
  useEffect(() => {
    if (taken.current) onTaken();
  }, []);
  useEffect(() => {
    if (!have || taken.current === have) return;
    taken.current = have;
    const next = fromLink(now, have, catalog);
    show(next);
    setPicking(!next.said.board || !next.said.parts.length);
    onTaken();
  }, [have, now, show, onTaken]);

  // --- typing ---

  const query = typedNow(text);
  const hits = useMemo(() => (query ? new Set(find(all, query, libraryFindable).map((i) => i.id)) : undefined), [query]);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const found = parseHave(text, all.map(libraryFindable), others());
    if (!found.length) return;
    const ids = found.flatMap((f) => ('id' in f ? Array<string>(f.count).fill(f.id) : []));
    const picked = ids.filter((id) => boards.some((b) => b.id === id));
    const given = picked.length ? pickBoard(now, picked[0], catalog) : now;
    if (ids.length) add(ids.filter((id) => !picked.includes(id)), given);
    setLeft(found.filter((f) => !('id' in f)));
    setTwoBoards(new Set(picked).size > 1);
    setText('');
  };
  const [twoBoards, setTwoBoards] = useState(false);
  const choose = (f: Found, id: string) => {
    if (boards.some((b) => b.id === id)) board(id);
    else add(Array<string>('count' in f ? f.count : 1).fill(id));
    setLeft(left.filter((x) => x !== f));
  };

  // --- the picture and the table ---

  const bench = useMemo(() => {
    colourSignals(result, colours);
    return benchOf(result, colours);
  }, [result, colours]);
  // Those that are used before those of the shelf, and a battery before them all.
  const cells = result.added.filter((p) => p.kind === 'battery').map((p) => p.value ?? '').join();
  const used = useMemo(() => [...cells.split(',').filter(Boolean).map(batteryOf), ...all.filter((i) => said.parts.some((p) => p.part === i.id))], [cells, said.parts]);
  useEffect(() => wantOthers(used), [used]);
  const theBoard = said.board ? items.get(said.board) : undefined;
  const why = useSame((key: string) => [...new Set(result.reasons.filter((r) => r.pin === key).map((r) => r.text))]);
  // A wire that is opened is lit until it is closed.
  const openWire = useSame((o?: Opened) => {
    if (o) picker.act({ do: 'keep', what: o.key });
    else if (opened) picker.act({ do: 'let', what: opened.key });
    setOpened(o);
  });
  const moves = useMemo(() => {
    const [ref, pin] = opened ? [opened.key.slice(0, opened.key.indexOf('.')), opened.key.slice(opened.key.indexOf('.') + 1)] : [];
    const row = result.wires.find((g) => g.ref === ref)?.rows.find((r) => r.pin === pin);
    if (row?.is !== 'signal' || !row.to.startsWith('U1.')) return undefined;
    return { now: row.to.slice(3), pins: freePins(said as ConnectAsk, opened!.key, catalog) };
  }, [opened, result, said]);
  const move = useSame((pin: string) => void (opened && show(movePin(now, opened.key, pin, catalog))));
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpened(undefined);
      picker.act({ do: 'clear' });
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [picker]);

  const found = useMemo(() => {
    const checks = result.circuit.nets.length ? electricalChecks(result.circuit, catalog, namesFor(result.all, catalog)) : [];
    const problems = result.problems.filter((p) => p.code !== 'NO_BOARD' && p.code !== 'OTHER_LABELS');
    const own = problems.map((p): CheckResult => ({ severity: STOPS.has(p.code) ? 'danger' : 'warning', code: p.code as CheckResult['code'], message: p.message, refs: p.refs }));
    const list = [...own, ...checks.filter((c) => !own.some((o) => o.message === c.message))];
    const findings = [...list.filter((x) => x.severity === 'danger'), ...list.filter((x) => x.severity !== 'danger')];
    // What is wrong has a list of its own. Advice is with the part it is about, in the table, or under the buttons where
    // it is about two alike or a part with no wires.
    const isAdvice = (f: CheckResult) => f.severity !== 'danger' && (checks.includes(f) || QUIET.has(f.code as ConnectProblem['code']));
    const wrong = findings.filter((f) => !isAdvice(f));
    const placeOf = (f: CheckResult): string | undefined => {
      const mine = f.refs.filter((r) => result.wires.some((g) => g.ref === r && g.rows.length));
      // Of several motors, with the driver all of them are on.
      return f.code === ('SAME_ADDRESS' as CheckResult['code']) ? undefined : mine.length > 2 ? mine.at(-1) : mine[0];
    };
    const advice = findings.filter(isAdvice);
    return {
      problems,
      wrong,
      loose: advice.filter((f) => !placeOf(f)),
      placed: advice.flatMap((f) => (placeOf(f) ? [{ ref: placeOf(f)!, message: f.message }] : [])),
      refused: new Set(wrong.flatMap((f) => f.refs)),
      danger: findings.some((f) => f.severity === 'danger'),
    };
  }, [result]);
  const { problems, wrong, loose, refused, danger } = found;
  const adviceOf = useCallback((ref: string) => found.placed.filter((f) => f.ref === ref).map((f) => f.message), [found]);
  const wired = result.circuit.nets.length > 0;
  const open = waitedFor(result.questions);
  const drivers = [...new Set(result.problems.filter((p) => p.code === 'NO_DRIVER').flatMap((p) => DRIVER[said.parts.find((x) => x.ref === p.refs[0])?.part ?? ''] ?? []))].filter((id) => items.has(id));

  const notices = useMemo(() => openNotices(now, catalog), [now]);
  const handed = (): Handed => ({ moved: movedIn(now, catalog).map((n) => n.message), built: builtOf(now) });
  const build = () => {
    if (!open.length) {
      onBuild(result.circuit, handed());
      // Here too: while Build is still loading, this screen may be gone back to as it is.
      return setNow({ result, said: { ...said, built: builtOf(now), closed: undefined } });
    }
    setBlocked(true);
    page.current?.querySelector(`[data-tile="${open[0].ref}"] :is(.cn-ask, .cn-ask-short)`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  };
  // The whole diagram and its wires in words, for whoever builds along. It waits for the answers as Build does.
  const savePicture = async () => {
    if (open.length) return build();
    if (!theBoard || saving) return;
    setSaving(true);
    try {
      const { pictureOf } = await import('./picture.ts');
      const pictures = new Map(used.flatMap((p) => (pictureNow(p.id) ? [[p.id, pictureNow(p.id)!] as const] : [])));
      savePng(await pictureOf({ title: result.circuit.title, result, bench, colours, board: theBoard, parts: used, pictures }), `${result.circuit.title} wires`, 'wires');
    } catch (e) {
      console.error(e);
      setUnsaved(true);
    } finally {
      setSaving(false);
    }
  };
  const pictureButton = (
    <button className="share-button cn-picture" disabled={!wired || saving} title="Save what goes where" onClick={savePicture}>
      <PictureIcon />
      {BUTTONS.picture}
    </button>
  );
  const code = useMemo(() => pinBlock(result), [result]);
  const copy = async () => setCopied((await copyText(code)) ? 'yes' : 'no');
  useEffect(() => {
    if (copied !== 'yes') return;
    const t = setTimeout(() => setCopied(undefined), 2500);
    return () => clearTimeout(t);
  }, [copied]);
  const labelsOf = useCallback((ref: string): string | undefined => {
    const a = said.answers[ref];
    if (!a) return undefined;
    const entry = catalog.entry(said.parts.find((p) => p.ref === ref)?.part ?? '');
    return setsOf(entry).find((s) => s.id === a.labels)?.labels ?? (a.jumpers && Object.keys(a.jumpers).length ? 'jumper' : undefined);
  }, [said]);
  const askLabels = useSame((ref: string) => {
    show(askAgain(now, ref, catalog));
    setTimeout(() => page.current?.querySelector(`[data-tile="${ref}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
  });
  // Why there is a battery: said of what runs from it.
  const extraSaid = useSame((ref: string): string =>
    // One servo that could be on the board's own pin as well.
    bench.cables.filter((c) => c.to === `${ref}.+`).every((c) => result.questions.some((q) => q.ref === c.refs[0] && 'jumper' in q && q.jumper === POWER && !q.forced)) ? SAYS.oneServo : ref === 'VM' ? SAYS.supply : bench.cables.filter((c) => c.to === `${ref}.+`).every((c) => /^M\d/.test(c.refs[0]) || catalog.entry(said.parts.find((p) => p.ref === c.refs[0])?.part ?? '')?.module?.columns) ? SAYS.servoBattery : SAYS.battery);
  const onAnswer = useSame((ref: string, a: ConnectAnswer) => (a.jumpers?.[POWER] ? show : showAnew)(answer(now, ref, a, catalog)));
  const onRemove = useSame(remove);
  const list = useMemo(() => (!phone ? undefined : { questions: result.questions, refused, onAnswer, onRemove }), [phone, result, refused, onAnswer, onRemove]);
  const tryOne = () => {
    show(fromLink(nothing(catalog), EXAMPLE, catalog));
    setPicking(false);
  };

  // --- the shelf ---

  const partIds = said.parts.map((p) => p.part).join();
  const cleared = () => query && setText('');
  const onBoard = useSame((id?: string) => {
    board(id);
    cleared();
  });
  const onAdd = useSame((id: string) => {
    add([id]);
    cleared();
  });
  const onLess = useSame((id: string) => remove(said.parts.filter((p) => p.part === id).at(-1)!.ref));
  const nothingYet = !said.board && !said.parts.length;

  // On a phone it is beside the title, elsewhere with the other buttons.
  const startOver = (
    <button
      className="cn-over"
      onClick={() => {
        show(nothing(catalog));
        setLeft([]);
        setTwoBoards(false);
        picker.act({ do: 'clear' });
        turnTo(true);
      }}
    >
      {BUTTONS.over}
    </button>
  );

  // On a phone one thing at a time: the parts, or their wires.
  const around = phone || !wiresFirst || pieces >= 2;
  const step = !phone ? undefined : picking || nothingYet ? 'parts' : 'wires';
  const empty = !said.board ? (
    <div className="cn-empty">
      {nothingYet && <EmptyArt />}
      <strong>{nothingYet ? SAYS.empty : SAYS.noBoard}</strong>
      <div>
        {nothingYet ? (
          <button className="btn next" onClick={tryOne}>
            {BUTTONS.try}
          </button>
        ) : (
          <>
            <button className="btn next" onClick={() => board(UNO)}>
              {BUTTONS.uno}
            </button>
            <button className="btn" onClick={onDraw}>
              {BUTTONS.draw}
            </button>
          </>
        )}
      </div>
    </div>
  ) : (
    !said.parts.length && <p className="cn-hint">{SAYS.noModule}</p>
  );

  return (
    <main className="cn" ref={page} data-step={step}>
      <header className="cn-head">
        <div>
          <div className="cn-title">
            <h1>{step === 'wires' ? HEADINGS.wires : HEADINGS.title}</h1>
            {step === 'wires' ? (
              <button className="btn small" onClick={() => turnTo(true)}>
                {BUTTONS.edit}
              </button>
            ) : (
              !nothingYet && startOver
            )}
          </div>
          {step !== 'wires' && <p>{SAYS.prompt}</p>}
        </div>
        {step !== 'wires' && <form className="cn-type" onSubmit={submit}>
          <div className="search">
            <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
              <circle cx="7.75" cy="7.75" r="4.75" />
              <path d="M11.4 11.4L15.5 15.5" />
            </svg>
            <input ref={field} value={text} placeholder={PLACEHOLDER} aria-label={HEADINGS.title} autoComplete="off" autoCapitalize="off" spellCheck={false} enterKeyHint="done" onChange={(e) => setText(e.target.value)} />
          </div>
          <button className="btn next" disabled={!text.trim()}>
            {BUTTONS.add}
          </button>
        </form>}
        {(left.length > 0 || twoBoards) && (
          <div className="cn-left" role="status">
            {twoBoards && <p>{SAYS.oneBoard}</p>}
            {left.map((f, n) =>
              'choices' in f ? (
                <div key={n} className="asks-pills" role="group" aria-label={`${f.text}: ${HEADINGS.which}`}>
                  <span>
                    "{f.text}" <strong>{HEADINGS.which}</strong>
                  </span>
                  {f.choices.map((id) => (
                    <button key={id} onClick={() => choose(f, id)}>
                      {items.get(id)!.name}
                    </button>
                  ))}
                </div>
              ) : (
                <p key={n}>{'basic' in f ? notModuleSaid(f.text) : unknownSaid(f.text)}</p>
              ),
            )}
            <button
              className="cn-off"
              aria-label="Close"
              onClick={() => {
                setLeft([]);
                setTwoBoards(false);
              }}
            >
              <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                <path d="M2.5 2.5l7 7M9.5 2.5l-7 7" />
              </svg>
            </button>
          </div>
        )}
      </header>

      <div className="cn-body">
        {step === 'wires' ? null : wiresFirst && !around ? <div className="cn-shelf panel" /> : <Shelf whole={pieces >= ALL} boards={boards} groups={groups} query={query} hits={hits} board={said.board} parts={partIds} onBoard={onBoard} onAdd={onAdd} onLess={onLess} />}

        <div className="cn-main">
          {notices.length > 0 && (
            <div className="cn-moved" role="status">
              <svg className="cn-moved-icon" width="18" height="18" viewBox="0 0 18 18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
                <circle cx="9" cy="9" r="7" />
                <path d="M9 8.2v4M9 5.6v.1" />
              </svg>
              <div>
                {notices.map((n) => (
                  <p key={n.about}>{n.message}</p>
                ))}
              </div>
              <button className="cn-off" aria-label="Close" onClick={() => setNow(closeNotices(now, catalog))}>
                <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                  <path d="M2.5 2.5l7 7M9.5 2.5l-7 7" />
                </svg>
              </button>
            </div>
          )}
          {!phone && pieces < 1 ? (
            <section className="panel cn-stage cn-stage-empty" />
          ) : !phone ? (
            <section className="panel cn-stage" aria-label="Your parts and their wires">
              <Bench
                bench={bench}
                board={theBoard}
                items={items}
                picker={picker}
                questions={result.questions}
                refused={refused}
                onAnswer={onAnswer}
                onRemove={onRemove}
                opened={opened}
                onOpen={openWire}
                why={why}
                moves={moves}
                onMove={move}
              >
                {empty}
              </Bench>
            </section>
          ) : theBoard && said.parts.length > 0 && step !== 'parts' ? (
            <BoardStrip bench={bench} board={theBoard} printed={printed} picker={picker} />
          ) : (
            (step !== 'parts' || nothingYet) && <section className="panel cn-stage cn-stage-empty">{empty}</section>
          )}

          <div className="cn-actions check-actions" role="group" aria-label="What next">
            {step === 'parts' ? (
              <>
                <span className="cn-have">{partsSaid(theBoard?.name, said.parts.length).map((x) => <div key={x}>{x}</div>)}</span>
                <button className="btn next" disabled={!theBoard || !said.parts.length} onClick={() => turnTo(false)}>
                  {BUTTONS.show}
                </button>
              </>
            ) : (
              <>
            <button className="btn next" disabled={!wired || danger} onClick={build}>
              {BUTTONS.build}
            </button>
            <button className="btn" disabled={!wired} onClick={() => onCheck(result.circuit, handed())}>
              <CheckIcon />
              {BUTTONS.check}
            </button>
            {wired ? (
              <ShareButton circuit={result.circuit} community={false} />
            ) : (
              <div className="share">
                <button className="share-button" disabled>
                  <ShareIcon done={false} />
                  Share
                </button>
              </div>
            )}
            {pictureButton}
            {!nothingYet && startOver}
              </>
            )}
            {unsaved && <div className="field-error">{SAYS.unsaved}</div>}
            {blocked && open.length > 0 && <div className="field-error">Answer the question first.</div>}
          </div>

          {step !== 'parts' && (wrong.length > 0 || loose.length > 0 || result.canMove) && (
            <div className="found">
              {wrong.length > 0 && <FindingList checks={wrong} onPick={(ref) => picker.act({ do: 'keep', what: ref })} />}
              {loose.map((f) => (
                <Advice key={f.message}>{f.message}</Advice>
              ))}
              {result.canMove && (
                <div className="cn-can">
                  <span>{SAYS.canMove}</span>
                  <button className="btn small" onClick={() => showAnew(moveWires(now, catalog))}>
                    {BUTTONS.move}
                  </button>
                </div>
              )}
              {problems.some((p) => p.code === 'NOT_YET') && (
                <div className="cn-can">
                  <button className="btn small" onClick={onDraw}>
                    {BUTTONS.draw}
                  </button>
                </div>
              )}
              {drivers.map((id) => (
                <div key={id} className="cn-can">
                  <button className="btn small" onClick={() => add([id])}>
                    Add {items.get(id)!.name}
                  </button>
                </div>
              ))}
            </div>
          )}

          {around && (wired || (phone && said.board)) && step !== 'parts' && (
            <WireTable
              result={result}
              bench={bench}
              colours={colours}
              labelsOf={labelsOf}
              onAsk={askLabels}
              opened={opened}
              onOpen={openWire}
              why={why}
              moves={moves}
              onMove={move}
              picker={picker}
              extraSaid={extraSaid}
              adviceOf={adviceOf}
              list={list}
            >
              {code && (
                <section className="cn-group cn-code" aria-label={HEADINGS.code}>
                  <h3>
                    <span>{HEADINGS.code}</span>
                    <button className="btn small" onClick={copy}>
                      <span aria-live="polite">{copied === 'yes' ? BUTTONS.copied : BUTTONS.copy}</span>
                    </button>
                  </h3>
                  <pre className="mono">{code}</pre>
                  {copied === 'no' && <p>{SAYS.copyFailed}</p>}
                </section>
              )}
            </WireTable>
          )}
        </div>
      </div>
      <div className="sr-only" role="status">
        {told}
      </div>
    </main>
  );
}
