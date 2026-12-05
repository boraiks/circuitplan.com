// At the end of a build: did it work? Nothing is sent from here. "It works" only says thanks.
// "Something was wrong" makes a report the student copies, or opens as a ready-filled issue on
// GitHub and sends it there. The report carries a link that holds the circuit, so the same build
// can be made again and looked at.

import { useEffect, useState } from 'react';
import type { Circuit } from '../../core/src/circuit.ts';
import { toShareCode } from '../../core/src/share.ts';
import { SOURCE_URL, TO_GITHUB } from './Footer.tsx';
import { GitHubStar } from './GitHubStar.tsx';
import { copyText } from './read/clipboard.ts';
import { linkTo } from './route.ts';

const KINDS = ['A part goes in the wrong holes', 'A wire is wrong or missing', 'It read my schematic wrong', 'Something else'] as const;
const MAX = 1000;
// GitHub turns away addresses much longer than this. A longer report is copied instead.
const LONGEST_ISSUE = 7000;

export function BuildFeedback({ circuit }: { circuit: Circuit }) {
  const [answer, setAnswer] = useState<'' | 'works' | 'wrong'>('');
  const [kind, setKind] = useState<(typeof KINDS)[number]>(KINDS[0]);
  const [text, setText] = useState('');
  const [link, setLink] = useState('');
  const [copied, setCopied] = useState(false);
  const [showText, setShowText] = useState(false);

  // Made ahead, because a browser only copies right on the click.
  useEffect(() => {
    let gone = false;
    void toShareCode(circuit).then(
      (code) => !gone && setLink(linkTo(code)),
      () => {},
    );
    return () => {
      gone = true;
    };
  }, [circuit]);

  const report = [`Circuit: ${circuit.title}`, `Problem: ${kind}`, ...(link ? [`Link to the circuit: ${link}`] : []), '', text.trim()].join('\n');
  const issue = `${SOURCE_URL}/issues/new?${new URLSearchParams({ title: `Wrong build: ${kind.toLowerCase()}`, body: report })}`;
  const ready = text.trim().length > 0;
  const tooLong = issue.length > LONGEST_ISSUE;

  const copy = async () => {
    if (await copyText(report)) setCopied(true);
    else setShowText(true);
  };

  if (answer === 'works') {
    return (
      <div className="feedback" role="status">
        <p className="feedback-thanks">Good to hear. A star on GitHub helps other students find it.</p>
        <GitHubStar />
      </div>
    );
  }

  if (answer === 'wrong') {
    return (
      <div className="report feedback" role="group" aria-label="Report a wrong build">
        <div className="report-head">
          <strong>What was wrong?</strong>
          <button className="btn small" onClick={() => setAnswer('')}>
            Close
          </button>
        </div>
        <div className="report-kinds">
          {KINDS.map((k) => (
            <label key={k}>
              <input type="radio" name="build-report-kind" checked={kind === k} onChange={() => setKind(k)} />
              <span>{k}</span>
            </label>
          ))}
        </div>
        <label className="report-text">
          <span>Which step, and what did you see?</span>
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
        <div className="detail">The report has a link to this circuit. GitHub issues are public, so leave out names and other personal details.</div>
        <div className="snap-actions">
          {ready && !tooLong ? (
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
        {ready && tooLong && <div className="detail">This circuit is too big for a GitHub link. Copy the report and paste it into a new issue.</div>}
        {showText && <textarea className="paste-box" readOnly rows={6} value={report} onFocus={(e) => e.target.select()} aria-label="Your report" />}
      </div>
    );
  }

  return (
    <div className="feedback feedback-ask" role="group" aria-label="Did it work?">
      <span>Did it work?</span>
      <button className="btn small" onClick={() => setAnswer('works')}>
        It works
      </button>
      <button className="btn small" onClick={() => setAnswer('wrong')}>
        Something was wrong
      </button>
    </div>
  );
}
