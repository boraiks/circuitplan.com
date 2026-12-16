// Before a finished build is left: keep it first, if the student wants to. The last step's
// button used to leave at once, and one tap too many lost the board.

import { useEffect, useRef } from 'react';
import type { Circuit } from '../../core/src/circuit.ts';
import { ShareIcon, useShare } from './ShareButton.tsx';

interface Props {
  circuit: Circuit;
  open: boolean;
  onClose: () => void;
  onPrint: () => void;
  onPicture?: () => void;
  onNew: () => void;
}

export function FinishDialog({ circuit, open, onClose, onPrint, onPicture, onNew }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { share, box, ready, copied } = useShare(circuit);
  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={dialog} className="finish-dialog" aria-labelledby="finish-title" onClose={onClose} onClick={(e) => e.target === dialog.current && onClose()}>
      <h2 id="finish-title">Done with this circuit?</h2>
      <p>Keep it before you go: it is only in this tab.</p>
      <div className="finish-choices">
        <button className="btn" onClick={share} disabled={!ready}>
          <ShareIcon done={copied} /> {copied ? 'Link copied' : 'Share a link'}
        </button>
        {onPicture && (
          <button className="btn" onClick={onPicture}>
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
              <path d="M8 2v8m0 0L5 7m3 3 3-3M3 11v1.5A1.5 1.5 0 0 0 4.5 14h7a1.5 1.5 0 0 0 1.5-1.5V11" />
            </svg>
            Download a picture
          </button>
        )}
        <button className="btn" onClick={onPrint}>
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round">
            <path d="M4 6V2h8v4M4 12H2.5V6.5h11V12H12M4 9.5h8V14H4z" />
          </svg>
          Print or save as PDF
        </button>
      </div>
      {box}
      <div className="finish-leave">
        <button className="btn back" onClick={onClose}>
          Stay here
        </button>
        <button className="btn next" onClick={onNew}>
          New schematic
        </button>
      </div>
    </dialog>
  );
}
