// The same wires as a table, module by module: what is printed on the module, and the pin it goes to. A tap on
// one says why, and moves it. Where there is no room for the picture (`list`) this is all there is under the board: a
// block for each module with everything of it, also its question, and one for a module that has no wires.

import { memo, useEffect, useRef } from 'react';
import type { ConnectAnswer, ConnectQuestion, ConnectResult } from '../../../core/src/connect.ts';
import { PICTURE, usePicture } from '../parts/pictures.ts';
import type { Moves, Opened } from './Bench.tsx';
import type { BenchOf } from './bench.ts';
import { colourOf, isLow } from './bench.ts';
import { useLit } from './pick.ts';
import type { Picker } from './pick.ts';
import { PinMenu } from './PinMenu.tsx';
import { TileAsk } from './TileAsk.tsx';
import { BUTTONS, HEADINGS, jumpersSaid, resistorsSaid } from './texts.ts';

interface Props {
  result: ConnectResult;
  bench: BenchOf;
  colours: ReadonlyMap<string, string>;
  // The labels the student said are on it, to be asked again.
  labelsOf: (ref: string) => string | undefined;
  onAsk: (ref: string) => void;
  opened?: Opened;
  onOpen: (o?: Opened) => void;
  why: (key: string) => string[];
  moves?: Moves;
  onMove: (pin: string) => void;
  picker: Picker;
  extraSaid: (ref: string) => string;
  // What the checks advise about a module.
  adviceOf: (ref: string) => string[];
  // The blocks of a phone, each with what else there is of its module.
  list?: {
    questions: ConnectQuestion[];
    refused: ReadonlySet<string>;
    onAnswer: (ref: string, a: ConnectAnswer) => void;
    onRemove: (ref: string) => void;
  };
}

// Something to know, not a mistake: one quiet line.
export const Advice = ({ children }: { children: string }) => <p className="cn-advice">{children}</p>;

const Arrow = () => (
  <svg className="cn-arrow" width="18" height="10" viewBox="0 0 18 10" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <path d="M1 5h15M12.5 1.5L16 5l-3.5 3.5" />
  </svg>
);

// A resistor on a wire, as it is written under "You also need": "1k".
const valueOf = (result: ConnectResult, ref: string): string => result.added.find((p) => p.ref === ref)?.value ?? '';

const Picture = ({ id }: { id: string }) => {
  const src = usePicture(id);
  return <span className="cn-group-pic">{src && <img src={src} alt="" width={PICTURE.width} height={PICTURE.height} draggable={false} />}</span>;
};
const Cross = () => (
  <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
    <path d="M3 3l8 8M11 3l-8 8" />
  </svg>
);

// The block that is read is the one a third of the way down what the board leaves of the screen: its pins are marked.
function useReading(on: boolean, picker: Picker, blocks: unknown) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    if (!on || !el) return;
    let watch: IntersectionObserver | undefined;
    const strip = el.closest('.cn')?.querySelector<HTMLElement>('.cn-strip');
    const start = () => {
      watch?.disconnect();
      const top = Math.round((strip && getComputedStyle(strip).position === 'sticky' ? strip.offsetHeight : 0) + (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--top-h')) || 0));
      el.style.setProperty('--read', `${top + 12}px`);
      const line = Math.min(window.innerHeight - 2, top + Math.round((window.innerHeight - top) * 0.22));
      watch = new IntersectionObserver((seen) => {
        const now = seen.find((x) => x.isIntersecting);
        if (now) picker.act({ do: 'read', what: (now.target as HTMLElement).dataset.tile });
      }, { rootMargin: `-${line}px 0px -${window.innerHeight - line - 1}px 0px` });
      for (const b of el.children) watch.observe(b);
    };
    start();
    // The board is as high as it is only once it has been measured.
    const grown = new ResizeObserver(start);
    if (strip) grown.observe(strip);
    window.addEventListener('resize', start);
    return () => {
      grown.disconnect();
      watch?.disconnect();
      window.removeEventListener('resize', start);
    };
  }, [on, picker, blocks]);
  return box;
}
// Which block is lit, for the styles alone.
function LitBlock({ box, picker }: { box: React.RefObject<HTMLDivElement | null>; picker: Picker }) {
  const lit = useLit(picker);
  useEffect(() => {
    for (const x of box.current?.querySelectorAll<HTMLElement>('[data-tile]') ?? []) x.toggleAttribute('data-lit', x.dataset.tile === lit?.replace(/[.>].*/, ''));
  });
  return null;
}

export const WireTable = memo(function WireTable({ result, bench, colours, labelsOf, onAsk, opened, onOpen, why, moves, onMove, picker, extraSaid, adviceOf, list, children }: Props & { children?: React.ReactNode }) {
  const resistors = result.added.filter((p) => p.kind === 'resistor');
  const box = useReading(!!list, picker, result);
  // By the mouse, what is pointed at is lit; on a phone the block that is tapped.
  const over = (what: string, back?: string) => (list ? {} : { onPointerEnter: (e: React.PointerEvent) => e.pointerType === 'mouse' && picker.act({ do: 'over', what }), onPointerLeave: () => picker.act({ do: 'out', back }) });
  const tap = (ref: string) => (e: React.MouseEvent) => !(e.target as Element).closest('button, a, input') && picker.act({ do: 'tap', what: ref });
  return (
    <div className="cn-table" data-list={list ? '' : undefined} ref={box}>
      {list && <LitBlock box={box} picker={picker} />}
      {result.wires.filter((g) => list || g.rows.length).map((g) => {
        const labels = g.rows.length ? labelsOf(g.ref) : undefined;
        const ask = list?.questions.find((q) => q.ref === g.ref);
        return (
          <section key={g.ref} className="cn-group" data-tile={g.ref} data-out={(list?.refused.has(g.ref) && !g.rows.length) || undefined} aria-label={g.name} onClick={list && tap(g.ref)} {...over(g.ref)}>
            <h3>
              <Picture id={g.part} />
              <span>{g.name}</span>
              {labels && (
                <button className="cn-change" aria-label={`Change the labels of ${g.name}`} onClick={() => onAsk(g.ref)}>
                  {BUTTONS.change}
                </button>
              )}
              {list && (
                <button className="cn-off" aria-label={`Remove ${g.name}`} onClick={() => list.onRemove(g.ref)}>
                  <Cross />
                </button>
              )}
            </h3>
            {list && ask && <TileAsk ask={ask} onAnswer={(a) => list.onAnswer(g.ref, a)} />}
            {list && !g.rows.length && !ask && <p className="cn-none">{HEADINGS.loose}</p>}
            <ul>
              {g.rows.map((r) => {
                // The two wires of a motor can go either way round: one line for both.
                const twins = r.is === 'motor' ? g.rows.filter((x) => x.label === r.label && x.at === r.at) : [r];
                if (twins[0] !== r) return null;
                const label = twins.length > 1 ? `${twins.length} ${r.label}s` : r.label;
                const key = `${g.ref}.${r.pin}`;
                const open = opened?.from === 'table' && opened.key === key;
                return (
                  <li key={key} data-open={open || undefined}>
                    <button className="cn-line mono" aria-expanded={open} aria-label={`${label} to ${r.at}`} {...over(key, g.ref)} onClick={() => onOpen(open ? undefined : { key, from: 'table' })}>
                      <i data-low={isLow(r) || undefined} style={{ backgroundColor: colourOf(r, colours) }} />
                      <span>
                        {label} {r.by && <small>{r.by.map((ref) => valueOf(result, ref)).join(' + ')}</small>}
                      </span>
                      <Arrow />
                      {/* A sign stays with its word. */}
                      <strong>{r.at.replace(/ ([+-]|[A-Z])$/, '\u00a0$1')}</strong>
                      <svg className="cn-more" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M3 4.5l3 3 3-3" />
                      </svg>
                    </button>
                    {open && <PinMenu why={why(key)} moves={moves} onMove={onMove} />}
                  </li>
                );
              })}
            </ul>
            {adviceOf(g.ref).map((text) => (
              <Advice key={text}>{text}</Advice>
            ))}
          </section>
        );
      })}
      {(bench.extras.length > 0 || resistors.length > 0 || !!result.femaleWires) && (
        <section className="cn-group cn-also" aria-label={HEADINGS.added}>
          <h3>{HEADINGS.added}</h3>
          {bench.extras.map((x) => (
            <div key={x.ref} className="cn-extra" data-extra={x.ref}>
              <strong>{x.name}</strong>
              <p>{extraSaid(x.ref)}</p>
              <ul>
                {x.rows.map((r) => (
                  <li key={r.label}>
                    <span className="cn-line mono">
                      <i style={{ background: r.colour }} />
                      <span>{r.label}</span>
                      <Arrow />
                      {/* One line for each part it goes to. */}
                      <strong>{r.at.split(', ').map((at) => <div key={at}>{at}</div>)}</strong>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          {resistors.length > 0 && (
            <div className="cn-extra">
              <strong>Resistors</strong>
              <p>{resistorsSaid(resistors.map((r) => r.value ?? ''))}</p>
            </div>
          )}
          {!!result.femaleWires && (
            <div className="cn-extra">
              <strong>{HEADINGS.jumpers}</strong>
              <p>{jumpersSaid(result.femaleWires)}</p>
            </div>
          )}
        </section>
      )}
      {children}
    </div>
  );
});
