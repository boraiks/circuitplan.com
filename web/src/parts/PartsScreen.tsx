// The parts library: every chip in the catalog in 3D with its pinout, where each fact comes
// from, and a way to report a mistake. Chips that still wait for their second check are
// shown too, clearly marked, because the app does not build with them yet.

import { useState } from 'react';
import type { CatalogEntry, PinType } from '../../../core/src/catalog.ts';
import { awaitingReview, everyChip } from '../data.ts';
import type { ChipView } from '../scene/ChipScene.ts';
import { ChipView3D } from './ChipView3D.tsx';
import { ReportForm } from './ReportForm.tsx';

const VIEWS: { id: ChipView; label: string }[] = [
  { id: 'top', label: 'Top' },
  { id: 'tilted', label: 'Tilted' },
];

const TYPE_WORDS: Record<PinType, string> = {
  supply: 'Power (+)',
  'negative-supply': 'Power (-)',
  ground: 'Ground',
  input: 'Input',
  output: 'Output',
  'input-output': 'Input and output',
  nc: 'Not connected',
};

// On a phone the names have the most room in the top view.
const narrow = typeof window !== 'undefined' && window.matchMedia('(max-width: 820px)').matches;

const waiting = (e: CatalogEntry) => awaitingReview.includes(e);
// Ready chips first; inside each group the catalog's own order.
const CHIPS = [...everyChip].sort((a, b) => Number(waiting(a)) - Number(waiting(b)));
const page = (e: CatalogEntry, n: number) => `${e.source.url}#page=${n}`;

export function PartsScreen() {
  const [selected, setSelected] = useState(CHIPS[0].id);
  const [view, setView] = useState<ChipView>(narrow ? 'top' : 'tilted');
  const [pin, setPin] = useState<number | null>(null);
  const [reporting, setReporting] = useState(false);
  const entry = CHIPS.find((e) => e.id === selected) ?? CHIPS[0];
  const volts = entry.limits?.supplyVolts;
  const s = entry.source;

  const choose = (id: string) => {
    setSelected(id);
    setPin(null);
    setReporting(false);
  };

  return (
    <main className="parts">
      <nav className="panel parts-list" aria-label="Chips">
        {CHIPS.map((e) => (
          <button key={e.id} aria-pressed={e.id === entry.id} onClick={() => choose(e.id)}>
            <span className="debug-dot" data-state={waiting(e) ? 'warn' : 'ok'} aria-hidden="true" />
            <span className="parts-name">{e.partNumber}</span>
            <span className="parts-desc">{e.description}</span>
          </button>
        ))}
      </nav>

      <section className="panel scene-panel" aria-label={`${entry.partNumber} in 3D`}>
        <ChipView3D entry={entry} view={view} pin={pin} onPin={setPin} />
        <div className="views" role="group" aria-label="View">
          {VIEWS.map((v) => (
            <button key={v.id} aria-pressed={view === v.id} onClick={() => setView(v.id)}>
              {v.label}
            </button>
          ))}
        </div>
      </section>

      <section className="panel step-panel">
        <div>
          <h1 className="title">{entry.partNumber}</h1>
          <div className="detail">
            {entry.description}, {entry.package.pins}-pin {entry.package.type}, {entry.manufacturer}
          </div>
        </div>

        {waiting(entry) ? (
          <div className="part-state" data-state="waiting">
            <strong>Waiting for its second check</strong>
            <span>
              One reader compared it with the datasheet. CircuitPlan won't build with it until a second person does. <a href="?review">Help check it</a>
            </span>
          </div>
        ) : (
          <div className="part-state" data-state="ready">
            <strong>Checked twice</strong>
            <span>Two readers compared it with the datasheet. CircuitPlan builds with it.</span>
          </div>
        )}

        <table className="pin-table">
          <thead>
            <tr>
              <th scope="col">Pin</th>
              <th scope="col">Name</th>
              <th scope="col">What it is</th>
            </tr>
          </thead>
          <tbody>
            {entry.pins.map((p) => (
              <tr key={p.number} data-on={pin === p.number || undefined} onClick={() => setPin(pin === p.number ? null : p.number)}>
                <td>{p.number}</td>
                <td>{p.name}</td>
                <td>{TYPE_WORDS[p.type]}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {entry.pins.some((p) => p.name.includes("'")) && <div className="detail">A ' means the datasheet draws a line over the name.</div>}

        <dl className="part-facts">
          {volts && (
            <div>
              <dt>Supply</dt>
              <dd>
                {volts.min} to {volts.max} V
                {entry.limits?.absoluteMaxSupplyVolts !== undefined && `, never above ${entry.limits.absoluteMaxSupplyVolts} V`}
                {entry.pins.some((p) => p.type === 'negative-supply') && ', measured between the two power pins'}
              </dd>
            </div>
          )}
          <div>
            <dt>Source</dt>
            <dd>
              {s.document} ({s.revision}):{' '}
              <a href={page(entry, s.pinoutPage)} target="_blank" rel="noreferrer">
                pins on page {s.pinoutPage}
              </a>
              {s.limitsPage !== undefined && (
                <>
                  ,{' '}
                  <a href={page(entry, s.limitsPage)} target="_blank" rel="noreferrer">
                    limits on page {s.limitsPage}
                  </a>
                </>
              )}
            </dd>
          </div>
          {entry.printedAs && (
            <div>
              <dt>Also drawn as</dt>
              <dd>{entry.printedAs.join(', ')}</dd>
            </div>
          )}
        </dl>

        {reporting ? (
          <ReportForm key={entry.id} entry={entry} pin={entry.pins.find((p) => p.number === pin)} onClose={() => setReporting(false)} />
        ) : (
          <div className="snap-actions">
            <button className="btn" onClick={() => setReporting(true)}>
              Report a problem
            </button>
          </div>
        )}
      </section>
    </main>
  );
}
