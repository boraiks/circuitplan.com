// Report a problem with a chip. Nothing is sent from here: the student copies the report, or
// opens it as a ready-filled issue on GitHub and sends it there.

import { useState } from 'react';
import type { CatalogEntry, CatalogPin } from '../../../core/src/catalog.ts';
import { SOURCE_URL } from '../Footer.tsx';
import { copyText } from '../read/clipboard.ts';

const KINDS = ['A pin is wrong', 'A voltage limit is wrong', 'The 3D picture is wrong', 'Something else'] as const;
const MAX = 1000;

export function ReportForm({ entry, pin, onClose }: { entry: CatalogEntry; pin?: CatalogPin; onClose: () => void }) {
  const [kind, setKind] = useState<(typeof KINDS)[number]>(KINDS[0]);
  const [text, setText] = useState('');
  const [copied, setCopied] = useState(false);
  const [showText, setShowText] = useState(false);

  const s = entry.source;
  const report = [
    `Part: ${entry.partNumber} (${entry.manufacturer})`,
    `Problem: ${kind}`,
    ...(pin && kind === KINDS[0] ? [`Pin: ${pin.number} (${pin.name})`] : []),
    `Datasheet used: ${s.document}, ${s.revision}, page ${s.pinoutPage}`,
    '',
    text.trim(),
  ].join('\n');
  const issue = `${SOURCE_URL}/issues/new?${new URLSearchParams({ title: `${entry.partNumber}: ${kind.toLowerCase()}`, body: report })}`;
  const ready = text.trim().length > 0;

  const copy = async () => {
    if (await copyText(report)) setCopied(true);
    else setShowText(true);
  };

  return (
    <div className="report" role="group" aria-label={`Report a problem with ${entry.partNumber}`}>
      <div className="report-head">
        <strong>What is wrong?</strong>
        <button className="btn small" onClick={onClose}>
          Close
        </button>
      </div>
      <div className="report-kinds">
        {KINDS.map((k) => (
          <label key={k}>
            <input type="radio" name="report-kind" checked={kind === k} onChange={() => setKind(k)} />
            <span>{k}</span>
          </label>
        ))}
      </div>
      {kind === KINDS[0] && <div className="detail">{pin ? `About pin ${pin.number}, ${pin.name}. Tap another pin to change it.` : 'Tap the wrong pin in the picture or the list.'}</div>}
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
          <a className="btn next" href={issue} target="_blank" rel="noreferrer">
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
