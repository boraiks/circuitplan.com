import { useEffect, useState } from 'react';
import type { Circuit } from '../../core/src/circuit.ts';
import { toShareCode } from '../../core/src/share.ts';
import { copyText } from './read/clipboard.ts';
import { linkTo } from './route.ts';

// A phone has its own sheet for sending things; on a computer the link is copied.
const hasSheet = () => 'share' in navigator && window.matchMedia('(pointer: coarse)').matches;

// A link that opens this circuit. The circuit is in the link itself, so nothing is uploaded.
function useShare(circuit: Circuit) {
  // Made ahead, because a browser only copies right on the click.
  const [link, setLink] = useState('');
  const [state, setState] = useState<'' | 'copied' | 'show'>('');

  useEffect(() => {
    let gone = false;
    setLink('');
    setState('');
    void toShareCode(circuit).then((code) => !gone && setLink(linkTo(code)));
    return () => {
      gone = true;
    };
  }, [circuit]);

  useEffect(() => {
    if (state !== 'copied') return;
    const t = setTimeout(() => setState(''), 2500);
    return () => clearTimeout(t);
  }, [state]);

  const share = async () => {
    if (hasSheet()) {
      try {
        await navigator.share({ title: `${circuit.title} · CircuitPlan`, url: link });
        return;
      } catch (e) {
        // Closed without sending.
        if (e instanceof DOMException && e.name === 'AbortError') return;
      }
    }
    setState((await copyText(link)) ? 'copied' : 'show');
  };

  // Where nothing else works, the link to copy by hand.
  const box = state === 'show' && (
    <label className="share-box">
      Copy this link:
      <input readOnly value={link} autoFocus onFocus={(e) => e.target.select()} onBlur={() => setState('')} />
    </label>
  );
  return { share, box, ready: !!link, copied: state === 'copied' };
}

const ShareIcon = ({ done }: { done: boolean }) => (
  <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    {done ? <path d="M3 8.600l3.2 3.200L13 4.8" /> : <path d="M8 10V2m0 0L5.2 4.800M8 2l2.8 2.800M3 9v3.500A1.5 1.5 0 0 0 4.5 14h7a1.5 1.5 0 0 0 1.5-1.500V9" />}
  </svg>
);

export function ShareButton({ circuit }: { circuit: Circuit }) {
  const { share, box, ready, copied } = useShare(circuit);
  return (
    <div className="share">
      <button className="share-button" onClick={share} disabled={!ready} title="A link that opens this circuit">
        <ShareIcon done={copied} />
        <span aria-live="polite">{copied ? 'Link copied' : 'Share'}</span>
      </button>
      {box}
    </div>
  );
}

// The same in a phone's menu, where a finger on the board can't press it by accident.
export function ShareItem({ circuit }: { circuit: Circuit }) {
  const { share, box, ready, copied } = useShare(circuit);
  return (
    <>
      <button className="menu-item" onClick={share} disabled={!ready}>
        <span className="nav-dot">
          <ShareIcon done={copied} />
        </span>
        <span aria-live="polite">{copied ? 'Link copied' : 'Share this circuit'}</span>
      </button>
      {box}
    </>
  );
}
