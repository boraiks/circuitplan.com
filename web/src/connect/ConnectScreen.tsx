// "What do you have?": the student picks a board and modules, by picture or by typing, and sees which wire goes
// where. The wires come from core (connect.ts); from here they go to the breadboard build, as any circuit does.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { labelsAsked, setsOf } from '../../../core/src/ask-labels.ts';
import { namesFor } from '../../../core/src/called.ts';
import { electricalChecks } from '../../../core/src/checks.ts';
import type { CheckResult } from '../../../core/src/checks.ts';
import type { Circuit } from '../../../core/src/circuit.ts';
import { freePins, pinBlock } from '../../../core/src/connect.ts';
import type { ConnectAsk, ConnectProblem } from '../../../core/src/connect.ts';
import { FindingList } from '../check/Findings.tsx';
import { catalog } from '../data.ts';
import { basicFindable, find, libraryFindable } from '../parts/find.ts';
import { library } from '../parts/list.ts';
import type { LibraryItem } from '../parts/library.ts';
import { PICTURE, usePictures } from '../parts/pictures.ts';
import type { Pictured } from '../parts/pictures.ts';
import type { BesidePack } from '../../../core/src/packages.ts';
import { besideEntry } from '../../../core/src/table.ts';
import { copyText } from '../read/clipboard.ts';
import { ShareButton, ShareIcon } from '../ShareButton.tsx';
import { keepConnect, keptConnect } from '../work.ts';
import { printedOn } from './arrange.ts';
import { Bench } from './Bench.tsx';
import type { Opened } from './Bench.tsx';
import { benchOf, colourSignals } from './bench.ts';
import { EmptyArt } from './EmptyArt.tsx';
import { boardsIn, KINDS, kindOf, modulesIn, offeredIn } from './have.ts';
import { parseHave, typedNow } from './parse.ts';
import type { Found } from './parse.ts';
import { addParts, answer, fromLink, movePin, moveWires, nothing, pickBoard, removePart, reopened } from './state.ts';
import type { Connected } from './state.ts';
import { addedSaid, BUTTONS, HEADINGS, notModuleSaid, PLACEHOLDER, removedSaid, SAYS, unknownSaid } from './texts.ts';
import { WireTable } from './WireTable.tsx';

const boards = boardsIn(library);
const modules = modulesIn(library);
// A module we can't wire yet has no tile, but it is known when it is typed or comes from a link.
const offered = offeredIn(library);
const all = [...boards, ...modules];
const items = new Map(all.map((i) => [i.id, i]));
const groups = KINDS.map((kind) => ({ kind, items: offered.filter((m) => kindOf(m) === kind) })).filter((g) => g.items.length);
const findables = all.map(libraryFindable);
// A resistor or an LED is a part we know, but not one that is wired here.
const others = [...library.filter((i) => !items.has(i.id)).map(libraryFindable), ...(['resistor', 'led', 'capacitor', 'diode'] as const).map((k) => basicFindable(k, k))];

// A battery in its holder, as it lies beside the breadboard in the build.
const batteryOf = (value: string): Pictured => ({ id: `battery ${value}`, model: { type: 'board', pack: besideEntry({ ref: 'BT1', kind: 'battery', value }, catalog)!.package as BesidePack, names: ['+', '-'], cells: true } });

const UNO = 'ARDUINO-UNO';
const EXAMPLE = [UNO, 'HC-SR04'];
// The driver a motor with none can go on.
const DRIVER: Record<string, string> = { 'TT-MOTOR': 'L9110S', '28BYJ-48': 'ULN2003-BOARD' };
// What our checks say of a circuit that must not be built, and what is only worth a look.
const STOPS = new Set<ConnectProblem['code']>(['CIRCUIT', 'NO_ROOM']);

interface Props {
  // From a link, or a part's page: what to start from, or to add.
  have?: string[];
  onTaken: () => void;
  onBuild: (c: Circuit) => void;
  onCheck: (c: Circuit) => void;
  onDraw: () => void;
}

const Tick = () => (
  <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M2.5 6.5l2.5 2.5 4.5-5.5" />
  </svg>
);

export function ConnectScreen({ have, onTaken, onBuild, onCheck, onDraw }: Props) {
  const [now, setNow] = useState<Connected>(() => reopened(keptConnect(), catalog));
  const { said, result } = now;
  const [text, setText] = useState('');
  // What was typed and still needs a word from the student.
  const [left, setLeft] = useState<Found[]>([]);
  const [told, setTold] = useState('');
  const [newest, setNewest] = useState<string>();
  const [opened, setOpened] = useState<Opened>();
  const [lit, setLit] = useState<string>();
  const [blocked, setBlocked] = useState(false);
  const [copied, setCopied] = useState<'yes' | 'no'>();
  const field = useRef<HTMLInputElement>(null);
  const page = useRef<HTMLElement>(null);

  useEffect(() => keepConnect(said.board || said.parts.length ? said : null), [said]);

  const show = useCallback((next: Connected) => {
    setNow(next);
    setOpened(undefined);
    setBlocked(false);
    setCopied(undefined);
  }, []);
  const add = useCallback(
    (ids: string[], from = now) => {
      const next = addParts(from, ids, catalog);
      show(next);
      const fresh = next.said.parts.slice(from.said.parts.length);
      if (!fresh.length) return;
      setNewest(fresh.at(-1)!.ref);
      const wires = next.result.wires.filter((g) => fresh.some((p) => p.ref === g.ref)).reduce((n, g) => n + g.rows.length, 0);
      setTold(addedSaid(fresh.map((p) => items.get(p.part)?.name ?? p.part).join(', '), wires));
    },
    [now, show],
  );
  const board = (id?: string) => show(pickBoard(now, id, catalog));
  const remove = (ref: string) => {
    const name = result.names[ref] ?? '';
    show(removePart(now, ref, catalog));
    setNewest(undefined);
    setTold(removedSaid(name));
  };

  // What a link brought is taken once, and then the address is the screen's own.
  const taken = useRef<string[]>(undefined);
  useEffect(() => {
    if (!have || taken.current === have) return;
    taken.current = have;
    const next = fromLink(now, have, catalog);
    show(next);
    setNewest(next.said.parts.at(-1)?.ref);
    onTaken();
  }, [have, now, show, onTaken]);

  // --- typing ---

  const query = typedNow(text);
  const hits = useMemo(() => (query ? new Set(find(all, query, libraryFindable).map((i) => i.id)) : undefined), [query]);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const found = parseHave(text, findables, others);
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

  const [colours] = useState(() => new Map<string, string>());
  const bench = useMemo(() => {
    colourSignals(result, colours);
    return benchOf(result, colours);
  }, [result, colours]);
  const printed = useMemo(() => new Map(said.parts.flatMap(({ ref, part }) => {
    const entry = catalog.entry(part);
    return entry ? [[ref, printedOn(entry, said.answers[ref]?.labels)] as const] : [];
  })), [said]);
  // The batteries first: they are on the bench already.
  const cells = result.added.filter((p) => p.kind === 'battery').map((p) => p.value ?? '').join();
  const pictures = usePictures(useMemo(() => [...cells.split(',').filter(Boolean).map(batteryOf), ...all], [cells]));
  const theBoard = said.board ? items.get(said.board) : undefined;
  const why = (key: string) => [...new Set(result.reasons.filter((r) => r.pin === key).map((r) => r.text))];
  const moves = useMemo(() => {
    const [ref, pin] = opened ? [opened.key.slice(0, opened.key.indexOf('.')), opened.key.slice(opened.key.indexOf('.') + 1)] : [];
    const row = result.wires.find((g) => g.ref === ref)?.rows.find((r) => r.pin === pin);
    if (row?.is !== 'signal' || !row.to.startsWith('U1.')) return undefined;
    return { now: row.to.slice(3), pins: freePins(said as ConnectAsk, opened!.key, catalog) };
  }, [opened, result, said]);
  const move = (pin: string) => opened && show(movePin(now, opened.key, pin, catalog));
  useEffect(() => {
    if (!opened) return;
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpened(undefined);
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [opened]);

  const checks = useMemo(() => (result.circuit.nets.length ? electricalChecks(result.circuit, catalog, namesFor(result.all, catalog)) : []), [result]);
  const problems = result.problems.filter((p) => p.code !== 'NO_BOARD' && p.code !== 'OTHER_LABELS');
  const findings = useMemo(() => {
    const own = problems.map((p): CheckResult => ({ severity: STOPS.has(p.code) ? 'danger' : 'warning', code: p.code as CheckResult['code'], message: p.message, refs: p.refs }));
    const list = [...own, ...checks.filter((c) => !own.some((o) => o.message === c.message))];
    return [...list.filter((x) => x.severity === 'danger'), ...list.filter((x) => x.severity !== 'danger')];
  }, [result, checks]);
  const danger = findings.some((f) => f.severity === 'danger');
  const wired = result.circuit.nets.length > 0;
  const open = result.questions.filter((q) => 'jumper' in q || !q.other);
  const drivers = [...new Set(result.problems.filter((p) => p.code === 'NO_DRIVER').flatMap((p) => DRIVER[said.parts.find((x) => x.ref === p.refs[0])?.part ?? ''] ?? []))].filter((id) => items.has(id));

  const build = () => {
    if (!open.length) return onBuild(result.circuit);
    setBlocked(true);
    page.current?.querySelector('.cn-ask')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  };
  const code = pinBlock(result);
  const copy = async () => setCopied((await copyText(code)) ? 'yes' : 'no');
  useEffect(() => {
    if (copied !== 'yes') return;
    const t = setTimeout(() => setCopied(undefined), 2500);
    return () => clearTimeout(t);
  }, [copied]);
  const labelsOf = (ref: string): string | undefined => {
    const a = said.answers[ref];
    if (!a) return undefined;
    const entry = catalog.entry(said.parts.find((p) => p.ref === ref)?.part ?? '');
    return setsOf(entry).find((s) => s.id === a.labels)?.labels ?? (a.jumpers && Object.keys(a.jumpers).length ? 'jumper' : undefined);
  };
  const askAgain = (ref: string) => {
    const { [ref]: _, ...answers } = said.answers;
    show(reopened({ ...said, answers }, catalog));
    setTimeout(() => page.current?.querySelector(`[data-tile="${ref}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
  };
  // Why there is a battery: said of what runs from it.
  const extraSaid = (ref: string): string =>
    ref === 'VM' ? SAYS.supply : bench.cables.filter((c) => c.to === `${ref}.+`).every((c) => /^M\d/.test(c.refs[0]) || catalog.entry(said.parts.find((p) => p.ref === c.refs[0])?.part ?? '')?.module?.columns) ? SAYS.servoBattery : SAYS.battery;

  // --- the shelf ---

  const count = (id: string) => said.parts.filter((p) => p.part === id).length;
  const pic = (i: LibraryItem) => <span className="cn-pic">{pictures.get(i.id) && <img src={pictures.get(i.id)} alt="" width={PICTURE.width} height={PICTURE.height} draggable={false} />}</span>;
  const shown = (list: LibraryItem[]) => (hits ? list.filter((i) => hits.has(i.id)) : list);
  const shelf = useRef<HTMLDivElement>(null);
  const toKind = (kind: string) => {
    const [strip, at] = [shelf.current, shelf.current?.querySelector<HTMLElement>(`[data-kind="${kind}"]`)];
    if (strip && at) strip.scrollTo({ left: at.offsetLeft - strip.offsetLeft, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  };
  const nothingYet = !said.board && !said.parts.length;

  // On a phone it is beside the title, elsewhere with the other buttons.
  const startOver = (
    <button
      className="cn-over"
      onClick={() => {
        show(nothing(catalog));
        setLeft([]);
        setTwoBoards(false);
        setNewest(undefined);
      }}
    >
      {BUTTONS.over}
    </button>
  );

  return (
    <main className="cn" ref={page}>
      <header className="cn-head">
        <div>
          <div className="cn-title">
            <h1>{HEADINGS.title}</h1>
            {!nothingYet && startOver}
          </div>
          <p>{SAYS.prompt}</p>
        </div>
        <form className="cn-type" onSubmit={submit}>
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
        </form>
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
        <div className="cn-shelf panel">
          {hits && !shown([...boards, ...offered]).length && <p className="cn-none">{hits.size ? SAYS.notYet : unknownSaid(query)}</p>}
          {shown(boards).length > 0 && (
            <section aria-label={HEADINGS.board}>
              <h2>{HEADINGS.board}</h2>
              <div className="cn-tiles cn-boards">
                {shown(boards).map((i) => (
                  <button
                    key={i.id}
                    className="cn-tile"
                    aria-pressed={said.board === i.id}
                    onClick={() => {
                      board(said.board === i.id ? undefined : i.id);
                      if (query) setText('');
                    }}
                  >
                    {pic(i)}
                    <span className="cn-tile-name">{i.name}</span>
                    {said.board === i.id && (
                      <span className="cn-tick">
                        <Tick />
                      </span>
                    )}
                  </button>
                ))}
              </div>
            </section>
          )}
          {shown(offered).length > 0 && (
            <section aria-label={HEADINGS.modules}>
              <div className="cn-mods-head">
                <h2>{HEADINGS.modules}</h2>
                {!hits && (
                <div className="kinds cn-kinds" role="group" aria-label="Go to">
                  {groups.map((g) => (
                    <button key={g.kind} onClick={() => toKind(g.kind)}>
                      {g.kind}
                    </button>
                  ))}
                </div>
                )}
              </div>
              <div className="cn-groups" ref={shelf}>
                {groups.map((g) => {
                  const list = shown(g.items);
                  return (
                    list.length > 0 && (
                      <div key={g.kind} className="cn-kind" data-kind={g.kind} role="group" aria-label={g.kind}>
                        <h3>{g.kind}</h3>
                        <div className="cn-tiles">
                          {list.map((i) => {
                            const n = count(i.id);
                            return (
                              <div key={i.id} className="cn-tile-box">
                                <button
                                  className="cn-tile"
                                  data-on={n ? '' : undefined}
                                  aria-label={n ? `${i.name}, ${n} added` : i.name}
                                  title={i.short}
                                  onClick={() => {
                                    add([i.id]);
                                    if (query) setText('');
                                  }}
                                >
                                  {pic(i)}
                                  <span className="cn-tile-name">{i.name}</span>
                                </button>
                                {n > 0 && (
                                  <button className="cn-count" aria-label={`Remove one ${i.name}`} title="Remove one" onClick={() => remove(said.parts.filter((p) => p.part === i.id).at(-1)!.ref)}>
                                    <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                                      <path d="M2 5h6" />
                                    </svg>
                                    <b>{n}</b>
                                  </button>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )
                  );
                })}
              </div>
            </section>
          )}
        </div>

        <div className="cn-main">
          <section className="panel cn-stage" aria-label="Your parts and their wires">
            <Bench
              bench={bench}
              board={theBoard}
              pictures={pictures}
              items={items}
              printed={printed}
              questions={result.questions}
              onAnswer={(ref, a) => show(answer(now, ref, a, catalog))}
              onRemove={remove}
              opened={opened}
              onOpen={setOpened}
              why={why}
              moves={moves}
              onMove={move}
              newest={newest}
              lit={lit}
            >
              {!said.board ? (
                <div className="cn-empty">
                  {nothingYet && <EmptyArt />}
                  <strong>{nothingYet ? SAYS.empty : SAYS.noBoard}</strong>
                  <div>
                    {nothingYet ? (
                      <button className="btn next" onClick={() => show(fromLink(nothing(catalog), EXAMPLE, catalog))}>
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
              )}
            </Bench>
          </section>

          <div className="cn-actions check-actions" role="group" aria-label="What next">
            <button className="btn next" disabled={!wired || danger} onClick={build}>
              {BUTTONS.build}
            </button>
            <button className="btn" disabled={!wired} onClick={() => onCheck(result.circuit)}>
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
            {!nothingYet && startOver}
            {blocked && open.length > 0 && <div className="field-error">Answer the question first.</div>}
          </div>

          {findings.length > 0 && (
            <div className="found">
              <FindingList checks={findings} onPick={setLit} />
              {result.canMove && (
                <div className="cn-can">
                  <span>{SAYS.canMove}</span>
                  <button className="btn small" onClick={() => show(moveWires(now, catalog))}>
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

          {wired && (
            <div className="cn-table">
              <WireTable
                result={result}
                bench={bench}
                colours={colours}
                pictures={pictures}
                labelsOf={labelsOf}
                onAsk={askAgain}
                opened={opened}
                onOpen={setOpened}
                why={why}
                moves={moves}
                onMove={move}
                onLight={setLit}
                extraSaid={extraSaid}
              />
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
            </div>
          )}
        </div>
      </div>
      <div className="sr-only" role="status">
        {told}
      </div>
    </main>
  );
}
