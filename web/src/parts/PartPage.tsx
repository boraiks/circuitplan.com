// A part on its own page, with its legs named in 3D. Where the facts come from is one tap away, and so is reporting a
// mistake. Chips that still wait for their second check are marked: the app does not build
// with them yet.

import { useState } from 'react';
import type { PartView } from '../scene/PartScene.ts';
import type { LibraryItem } from './library.ts';
import { PartView3D } from './PartView3D.tsx';
import { ReportForm } from './ReportForm.tsx';

const VIEWS: { id: PartView; label: string }[] = [
  { id: 'top', label: 'Top' },
  { id: 'tilted', label: 'Tilted' },
];

// On a phone the names have the most room in the top view.
const narrow = typeof window !== 'undefined' && window.matchMedia('(max-width: 820px)').matches;

const STATE: Record<LibraryItem['state'], string> = {
  basic: "Any maker's part works.",
  ready: 'Checked against the datasheet by two people.',
  waiting: 'Checked by one person so far. Not used in builds yet.',
};

// Where each fact comes from, folded away until asked for.
function Sources({ item }: { item: LibraryItem }) {
  const chip = item.chip;
  const basic = item.basic?.source;
  if (!chip && !basic) return null;
  return (
    <details className="fold">
      <summary>Where this comes from</summary>
      {chip && (
        <p>
          {chip.manufacturer} {chip.source.document}, {chip.source.revision}.{' '}
          <a href={`${chip.source.url}#page=${chip.source.pinoutPage}`} target="_blank" rel="noreferrer">
            Pins, page {chip.source.pinoutPage}
          </a>
          {chip.source.limitsPage !== undefined && (
            <>
              ,{' '}
              <a href={`${chip.source.url}#page=${chip.source.limitsPage}`} target="_blank" rel="noreferrer">
                voltages, page {chip.source.limitsPage}
              </a>
            </>
          )}
          .
        </p>
      )}
      {basic && (
        <p>
          {basic.maker} {basic.part}, {basic.revision}.{' '}
          <a href={`${basic.url}#page=${basic.page}`} target="_blank" rel="noreferrer">
            Page {basic.page}
          </a>
          : {basic.reference}.
        </p>
      )}
    </details>
  );
}

export function PartPage({ item, onBack }: { item: LibraryItem; onBack: () => void }) {
  const [view, setView] = useState<PartView>(narrow && item.chip ? 'top' : 'tilted');
  const [leg, setLeg] = useState<number | null>(null);
  const [reporting, setReporting] = useState(false);
  const chip = item.chip;
  const volts = chip?.limits?.supplyVolts;
  const chosen = item.legs.find((l) => l.number === leg);

  const legList = (
    <ul className="leg-list">
      {item.legs.map((l) => (
        <li key={l.number}>
          <button aria-pressed={leg === l.number} onClick={() => setLeg(leg === l.number ? null : l.number)}>
            {chip && <span className="leg-number">{l.number}</span>}
            <strong>{l.name}</strong>
            <span>{l.about}</span>
          </button>
        </li>
      ))}
    </ul>
  );

  return (
    <main className="main">
      <section className="panel scene-panel part-stage" aria-label={`${item.name} in 3D`}>
        <PartView3D item={item} view={view} leg={leg} onLeg={setLeg} />
        <div className="views" role="group" aria-label="View">
          {VIEWS.map((v) => (
            <button key={v.id} aria-pressed={view === v.id} onClick={() => setView(v.id)}>
              {v.label}
            </button>
          ))}
        </div>
      </section>

      <section className="panel step-panel part-info">
        <button className="back-link" onClick={onBack}>
          ← All parts
        </button>
        <div>
          <h1 className="part-title">{item.name}</h1>
          <p className="part-about">{item.about}</p>
        </div>
        {volts && (
          <p className="part-volts">
            <strong>
              {volts.min} to {volts.max} V
            </strong>
            {chip.pins.some((p) => p.type === 'negative-supply') ? ' between its two power pins' : ' supply'}
          </p>
        )}
        {chip ? (
          <>
            <p className="part-hint" role="status">
              {chosen ? (
                <>
                  <strong>
                    Pin {chosen.number}, {chosen.name}
                  </strong>
                  : {chosen.about.toLowerCase()}
                </>
              ) : (
                'Tap a pin to see what it is.'
              )}
            </p>
            <details className="fold">
              <summary>All {item.legs.length} pins</summary>
              {legList}
              {item.legs.some((l) => l.name.includes("'")) && <p>A ' means the datasheet draws a line over the name.</p>}
            </details>
          </>
        ) : item.legs[0].about === item.legs[1].about ? (
          <p className="part-hint">No direction. Both legs are the same.</p>
        ) : (
          legList
        )}
        <Sources item={item} />
        {reporting ? (
          <ReportForm item={item} leg={chosen} onClose={() => setReporting(false)} />
        ) : (
          <div className="part-foot">
            <span data-state={item.state}>{STATE[item.state]}</span>
            {item.state === 'waiting' && <a href="?review">Help check it</a>}
            <button onClick={() => setReporting(true)}>Report a problem</button>
          </div>
        )}
      </section>
    </main>
  );
}
