// A part on its own page, with its legs named in 3D. Where the facts come from is one tap away,
// and so is reporting a mistake. It says who compared the part with its datasheet: a person, or
// only AI so far.

import { useState } from 'react';
import { ConnectIcon } from '../connect/ConnectIcon.tsx';
import { No3D } from '../No3D.tsx';
import { isUpright } from '../phone.ts';
import { has3D } from '../scene/has3d.ts';
import type { PartView } from '../scene/PartScene.ts';
import { atPage, canWire, pageUrl } from '../../../core/src/catalog.ts';
import { factsOf, MODULE_STATE, noDatasheet, pinsCalled, seenOn, supplyOfKinds, supplySaid } from './library.ts';
import type { LibraryItem } from './library.ts';
import { PartView3D } from './PartView3D.tsx';
import { ReportForm } from './ReportForm.tsx';

const VIEWS: { id: PartView; label: string }[] = [
  { id: 'top', label: 'Top' },
  { id: 'tilted', label: 'Tilted' },
];

// On a phone the names of many legs have the most room in the top view.
const narrow = isUpright();

// A leg's words after its name: a capital kept where the word is one, as in TX or USB.
const lowerFirst = (s: string): string => (/^[A-Z][a-z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);

const STATE: Record<LibraryItem['state'], string> = {
  basic: "Any maker's part works.",
  person: 'Compared with the datasheet by a person and by AI.',
  ai: 'Only AI has compared it with the datasheet so far.',
};

// Where each fact comes from, folded away until asked for.
function Sources({ item }: { item: LibraryItem }) {
  const chip = item.chip;
  const basic = item.basic?.source;
  if (!chip && !basic) return null;
  if (chip?.module) {
    return (
      <details className="fold">
        <summary>Where this comes from</summary>
        <p>{noDatasheet(chip)}</p>
        <p>
          The labels were seen on boards from{' '}
          {seenOn(chip).map((s, i, all) => (
            <span key={s.url}>
              {i > 0 && (i === all.length - 1 ? ' and ' : ', ')}
              <a href={s.url} target="_blank" rel="noreferrer">
                {s.by}
              </a>
            </span>
          ))}
          .
        </p>
        <p>
          {factsOf(chip).said}:{' '}
          <a href={factsOf(chip).url} target="_blank" rel="noreferrer">
            {factsOf(chip).document}
          </a>
          .
        </p>
      </details>
    );
  }
  return (
    <details className="fold">
      <summary>Where this comes from</summary>
      {chip && (
        <p>
          {chip.manufacturer} {chip.source.document}, {chip.source.revision}.{' '}
          <a href={pageUrl(chip.source)} target="_blank" rel="noreferrer">
            Pins{atPage(chip.source.pinoutPage)}
          </a>
          {chip.source.limitsPage !== undefined && (
            <>
              ,{' '}
              <a href={pageUrl(chip.source, chip.source.limitsPage)} target="_blank" rel="noreferrer">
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

export function PartPage({ item, onBack, onReview, onConnect }: { item: LibraryItem; onBack: () => void; onReview: () => void; onConnect: (id: string) => void }) {
  const [view, setView] = useState<PartView>(narrow && item.legs.length > 4 ? 'top' : 'tilted');
  const [leg, setLeg] = useState<number | null>(null);
  const [reporting, setReporting] = useState(false);
  const chip = item.chip;
  const volts = chip?.limits?.supplyVolts;
  // A negative regulator: its input is below ground.
  const below = (chip?.outputVolts ?? 0) < 0;
  const chosen = item.legs.find((l) => l.number === leg);

  const legList = (
    <ul className="leg-list">
      {item.legs.map((l) => (
        <li key={l.number}>
          <button aria-pressed={leg === l.number} onClick={() => setLeg(leg === l.number ? null : l.number)}>
            {chip && !chip.module && <span className="leg-number">{l.number}</span>}
            <strong>
              {l.name}
              {l.alias && (
                <>
                  {' '}
                  <small className="leg-alias">{l.alias}</small>
                </>
              )}
            </strong>
            <span>{l.about}</span>
          </button>
        </li>
      ))}
    </ul>
  );

  return (
    <main className="main">
      <section className={`panel scene-panel part-stage${chip?.module ? ' of-module' : ''}`} aria-label={`${item.name} in 3D`}>
        {has3D ? (
          <>
            <PartView3D item={item} view={view} leg={leg} onLeg={setLeg} />
            <div className="views" role="group" aria-label="View">
              {VIEWS.map((v) => (
                <button key={v.id} aria-pressed={view === v.id} onClick={() => setView(v.id)}>
                  {v.label}
                </button>
              ))}
            </div>
          </>
        ) : (
          <No3D />
        )}
      </section>

      <section className="panel step-panel part-info">
        <button className="nav-link back-link" onClick={onBack}>
          <span className="nav-dot">
            <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M11.5 7h-9m3.7-3.7L2.5 7l3.7 3.7" />
            </svg>
          </span>
          All parts
        </button>
        <div>
          <h1 className="part-title">{item.name}</h1>
          <p className="part-about">{item.about}</p>
        </div>
        {chip && (chip.connect || canWire(chip)) && (
          <button className="btn next part-connect" onClick={() => onConnect(chip.id)}>
            <ConnectIcon />
            Connect it
          </button>
        )}
        {chip?.family === 'controller' ? (
          <p className="part-volts">
            <strong>USB</strong>, {chip.usb}
            {volts && (
              <>
                , or <strong>{`${volts.min} to ${volts.max} V`}</strong> on {chip.pins.find((p) => p.type === 'supply' && p.volts === undefined)?.name ?? 'VIN'}
              </>
            )}
          </p>
        ) : volts && (
          <p className="part-volts">
            <strong>
              {below ? `-${volts.max} to -${volts.min} V` : supplySaid(volts)}
            </strong>
            {chip.family === 'regulator' ? ' at its input' : chip.family === 'relay' ? ' on its coil' : chip.pins.some((p) => p.type === 'negative-supply') ? ' between its two power pins' : ' supply'}
          </p>
        )}
        {supplyOfKinds(chip).map((k) => (
          <p key={k.labels} className="part-volts">
            <strong>{k.volts}</strong> supply for the board marked {k.labels}
          </p>
        ))}
        {item.note && <p className="part-note">{item.note}</p>}
        {chip ? (
          <>
            {(chosen || has3D) && (
              <p className="part-hint" role="status">
                {chosen ? (
                  <>
                    <strong>
                      {pinsCalled(chip) === 'wires' ? 'Wire' : 'Pin'} {chip.module ? '' : `${chosen.number}, `}
                      {chosen.name}
                      {chosen.alias && ` (${chosen.alias})`}
                    </strong>
                    : {lowerFirst(chosen.about)}
                  </>
                ) : (
                  `Tap a ${pinsCalled(chip) === 'wires' ? 'wire' : 'pin'} to see what it is.`
                )}
              </p>
            )}
            <details className="fold" open={!has3D}>
              <summary>All {item.legs.length} {pinsCalled(chip)}</summary>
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
            <span data-state={item.state}>{(chip?.module ? MODULE_STATE : STATE)[item.state]}</span>
            {item.state === 'ai' && <button onClick={onReview}>Check it yourself</button>}
            <button onClick={() => setReporting(true)}>Report a problem</button>
          </div>
        )}
      </section>
    </main>
  );
}
