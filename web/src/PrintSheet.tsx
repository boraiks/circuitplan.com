// The whole build on paper, for the lab bench: what to have ready, then every step with a box to
// tick. Hidden on screen; the browser prints it instead of the page (styles.css, @media print).

import type { Lettering, RailOrder } from '../../core/src/board.ts';
import type { WireStyle } from '../../core/src/place.ts';
import type { BuildStep, KitItem } from '../../core/src/steps.ts';
import { edgesOf, rowsDown } from './RailPicker.tsx';

const colourOf = (k: KitItem) => (k.colour === 'other' ? 'Other colour' : k.colour![0].toUpperCase() + k.colour!.slice(1));
const kitLabel = (k: KitItem) => (k.kind !== 'wire' ? k.label : k.label.startsWith('Flat') || k.label.startsWith('Female') ? `${colourOf(k)} ${k.label.toLowerCase()}` : `${colourOf(k)} jumper wire`);

interface Props {
  title: string;
  steps: BuildStep[];
  board: string;
  rails?: RailOrder;
  lettering?: Lettering;
  wires: WireStyle;
  // The finished board, when the build was on its last step as it was printed.
  picture?: string;
}

export function PrintSheet({ title, steps, board, rails, lettering, wires, picture }: Props) {
  const kit = steps.find((s) => s.kit)?.kit ?? [];
  const today = new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
  return (
    <article className="print-sheet" aria-hidden="true">
      <header>
        <h1>{title}</h1>
        <p>
          {board}
          {rails ? `, red rail ${edgesOf(rails).top === 'red' ? 'at the top edge' : 'second from the top'}` : ''}
          {lettering ? `, rows ${rowsDown(lettering)} from the top` : ''}, {wires === 'flat' ? 'flat wires' : 'jumper wires'} · {steps.length} steps · {today}
        </p>
      </header>
      {picture && <img className="print-board" src={picture} alt="" />}
      {kit.length > 0 && (
        <section>
          <h2>Have these ready</h2>
          <ul className="print-kit">
            {kit.map((k) => (
              <li key={k.kind + k.label + (k.colour ?? '')}>
                <span className="print-box" />
                {k.count}× {kitLabel(k)}
              </li>
            ))}
          </ul>
        </section>
      )}
      <section>
        <h2>Steps</h2>
        <ol className="print-list">
          {steps.map((s, i) => (
            <li key={i}>
              <span className="print-box" />
              <div>
                <strong>
                  {i + 1}. {s.title}
                </strong>
                {s.detail && <span className="print-detail"> {s.detail}</span>}
                {s.at.length > 0 && <div className="print-at">{s.at.join(s.at.length === 2 && s.item && s.group !== 'Chips' ? ' → ' : ' · ')}</div>}
                {s.notes.map((n) => (
                  <div key={n} className="print-note">
                    {n}
                  </div>
                ))}
                {s.checklist?.map((c) => (
                  <div key={c} className="print-check">
                    <span className="print-box small" /> {c}
                  </div>
                ))}
                {s.finish && (
                  <>
                    {s.finish.see.map((x) => (
                      <div key={x}>{x}</div>
                    ))}
                    {s.finish.look.length > 0 && <div className="print-note">If it doesn't work: {s.finish.look.join(' ')}</div>}
                  </>
                )}
              </div>
            </li>
          ))}
        </ol>
      </section>
      <footer>Made with circuitplan.com</footer>
    </article>
  );
}
