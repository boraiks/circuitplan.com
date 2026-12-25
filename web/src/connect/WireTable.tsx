// The same wires as a table, module by module: what is printed on the module, and the pin it goes to. A tap on
// one says why, and moves it.

import type { ConnectResult } from '../../../core/src/connect.ts';
import type { Moves, Opened } from './Bench.tsx';
import type { BenchOf } from './bench.ts';
import { colourOf, isLow } from './bench.ts';
import { PinMenu } from './PinMenu.tsx';
import { BUTTONS, HEADINGS, jumpersSaid, resistorsSaid } from './texts.ts';

interface Props {
  result: ConnectResult;
  bench: BenchOf;
  colours: ReadonlyMap<string, string>;
  pictures: Map<string, string>;
  // The labels the student said are on it, to be asked again.
  labelsOf: (ref: string) => string | undefined;
  onAsk: (ref: string) => void;
  opened?: Opened;
  onOpen: (o?: Opened) => void;
  why: (key: string) => string[];
  moves?: Moves;
  onMove: (pin: string) => void;
  // A module, or one of its labels: "U2.Trig".
  onLight: (what?: string) => void;
  extraSaid: (ref: string) => string;
}

const Arrow = () => (
  <svg className="cn-arrow" width="18" height="10" viewBox="0 0 18 10" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <path d="M1 5h15M12.5 1.5L16 5l-3.5 3.5" />
  </svg>
);

// A resistor on a wire, as it is written under "You also need": "1k".
const valueOf = (result: ConnectResult, ref: string): string => result.added.find((p) => p.ref === ref)?.value ?? '';

export function WireTable({ result, bench, colours, pictures, labelsOf, onAsk, opened, onOpen, why, moves, onMove, onLight, extraSaid }: Props) {
  const resistors = result.added.filter((p) => p.kind === 'resistor');
  return (
    <>
      {result.wires.filter((g) => g.rows.length).map((g) => {
        const labels = labelsOf(g.ref);
        return (
          <section key={g.ref} className="cn-group" aria-label={g.name} onPointerEnter={(e) => e.pointerType === 'mouse' && onLight(g.ref)} onPointerLeave={() => onLight()}>
            <h3>
              <span className="cn-group-pic">{pictures.get(g.part) && <img src={pictures.get(g.part)} alt="" />}</span>
              <span>{g.name}</span>
              {labels && (
                <button className="cn-change" aria-label={`Change the labels of ${g.name}`} onClick={() => onAsk(g.ref)}>
                  {BUTTONS.change}
                </button>
              )}
            </h3>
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
                    <button className="cn-line mono" aria-expanded={open} aria-label={`${label} to ${r.at}`} onPointerEnter={(e) => e.pointerType === 'mouse' && onLight(key)} onPointerLeave={() => onLight(g.ref)} onClick={() => onOpen(open ? undefined : { key, from: 'table' })}>
                      <i data-low={isLow(r) || undefined} style={{ backgroundColor: colourOf(r, colours) }} />
                      <span>
                        {label} {r.by && <small>{r.by.map((ref) => valueOf(result, ref)).join(' + ')}</small>}
                      </span>
                      <Arrow />
                      <strong>{r.at}</strong>
                      <svg className="cn-more" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M3 4.5l3 3 3-3" />
                      </svg>
                    </button>
                    {open && <PinMenu why={why(key)} moves={moves} onMove={onMove} />}
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
      {(bench.extras.length > 0 || resistors.length > 0 || !!result.femaleWires) && (
        <section className="cn-group cn-also" aria-label={HEADINGS.added}>
          <h3>{HEADINGS.added}</h3>
          {bench.extras.map((x) => (
            <div key={x.ref} className="cn-extra">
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
    </>
  );
}
