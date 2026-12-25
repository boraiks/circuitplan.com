// Report a problem with a part. Nothing is sent from here: the student copies the report, or
// opens it as a ready-filled issue on GitHub and sends it there.

import { useState } from 'react';
import { atPage } from '../../../core/src/catalog.ts';
import { SOURCE_URL, TO_GITHUB } from '../Footer.tsx';
import { copyText } from '../read/clipboard.ts';
import type { LibraryItem, LibraryLeg } from './library.ts';

const KINDS = ['A leg is wrong', 'A voltage limit is wrong', 'The 3D picture is wrong', 'Something else'] as const;
const MAX = 1000;

export function ReportForm({ item, leg, onClose }: { item: LibraryItem; leg?: LibraryLeg; onClose: () => void }) {
  const [kind, setKind] = useState<(typeof KINDS)[number]>(KINDS[0]);
  const [text, setText] = useState('');
  const [copied, setCopied] = useState(false);
  const [showText, setShowText] = useState(false);

  const kinds = KINDS.filter((k) => item.chip || k !== 'A voltage limit is wrong');
  const chip = item.chip?.source;
  const basic = item.basic?.source;
  const source = chip ? `${chip.document}, ${chip.revision}${atPage(chip.pinoutPage)}` : basic ? `${basic.maker} ${basic.document}, ${basic.revision}, page ${basic.page}` : '';
  const legName = leg && (item.chip ? `pin ${item.chip.module ? '' : `${leg.number}, `}${leg.name}${leg.alias ? ` (${leg.alias})` : ''}` : leg.name);
  const report = [
    `Part: ${item.name}${item.chip ? ` (${item.chip.manufacturer})` : ''}`,
    `Problem: ${kind}`,
    ...(legName && kind === KINDS[0] ? [`Leg: ${legName}`] : []),
    ...(source ? [`${item.chip?.module ? 'Guide' : 'Datasheet'} used: ${source}`] : []),
    '',
    text.trim(),
  ].join('\n');
  const issue = `${SOURCE_URL}/issues/new?${new URLSearchParams({ title: `${item.name}: ${kind.toLowerCase()}`, body: report })}`;
  const ready = text.trim().length > 0;

  const copy = async () => {
    if (await copyText(report)) setCopied(true);
    else setShowText(true);
  };

  return (
    <div className="report" role="group" aria-label={`Report a problem with ${item.name}`}>
      <div className="report-head">
        <strong>What is wrong?</strong>
        <button className="btn small" onClick={onClose}>
          Close
        </button>
      </div>
      <div className="report-kinds">
        {kinds.map((k) => (
          <label key={k}>
            <input type="radio" name="report-kind" checked={kind === k} onChange={() => setKind(k)} />
            <span>{k}</span>
          </label>
        ))}
      </div>
      {kind === KINDS[0] && <div className="detail">{legName ? `About ${legName}. Tap another leg to change it.` : 'Tap the wrong leg in the picture or the list.'}</div>}
      <label className="report-text">
        <span>What did you expect, and where did you see it?</span>
        <textarea
          className="paste-box"
          rows={4}
          maxLength={MAX}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setCopied(false);
          }}
        />
      </label>
      <div className="detail">GitHub issues are public, so leave out names and other personal details.</div>
      <div className="snap-actions">
        {ready ? (
          <a className="btn next" href={issue} {...TO_GITHUB}>
            Open on GitHub
          </a>
        ) : (
          <button className="btn next" disabled>
            Open on GitHub
          </button>
        )}
        <button className="btn" onClick={copy} disabled={!ready}>
          {copied ? 'Copied' : 'Copy report'}
        </button>
      </div>
      {showText && <textarea className="paste-box" readOnly rows={6} value={report} onFocus={(e) => e.target.select()} aria-label="Your report" />}
    </div>
  );
}
