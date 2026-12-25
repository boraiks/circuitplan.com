import { Suspense, useEffect, useRef } from 'react';
import type { ReactNode, Ref } from 'react';
import { lazily } from '../lazily.ts';
import { ConnectIcon } from '../connect/ConnectIcon.tsx';
import { OPEN_ACCEPT, useFileDrop } from '../read/drop.ts';

// Phones get a camera button; on a computer it would only open the same file picker.
const touch = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;

export interface Props {
  onFiles: (files: File[]) => void;
  onDraw: () => void;
  onConnect: () => void;
  // Why the last file, picture or link did not open.
  error: string;
}

// The drawing on the paper and the board building it need the catalog and the 3D (PaperToBoardLive),
// so they come after the start page, which shows this frame meanwhile: the buttons already work.
const Live = lazily(() => import('./PaperToBoardLive.tsx').then((m) => m.PaperToBoardLive));

export function PaperToBoard(props: Props) {
  return (
    <Suspense fallback={<Stage {...props} />}>
      <Live {...props} />
    </Suspense>
  );
}

// Left: a sheet of paper, which is also where your own schematic goes. Right: the board.
export function Stage({ onFiles, onDraw, onConnect, error, drawing, board, box }: Props & { drawing?: ReactNode; board?: ReactNode; box?: Ref<HTMLDivElement> }) {
  const camera = useRef<HTMLInputElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const drop = useFileDrop(onFiles);
  // A picture pasted from further down the page: the sheet comes back into view, with what it says.
  const sheet = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (error) sheet.current?.scrollIntoView({ block: 'nearest' });
  }, [error]);

  const pick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = [...(e.target.files ?? [])];
    e.target.value = '';
    if (files.length) onFiles(files);
  };

  return (
    <div className="stage" ref={box}>
      <div className="sheet-wrap">
      <div ref={sheet} className={`sheet${drop.over ? ' over' : ''}`} {...drop.handlers}>
        <div className="sheet-drawing" aria-hidden="true">
          {drawing}
        </div>
        {/* Right above the button just pressed. The drawing gives up the room, so nothing else moves.
            Always there, as a screen reader says what appears in it. */}
        <div className="sheet-error" role="alert">
          {error && <p>{error}</p>}
        </div>
        <div className="sheet-actions">
          <button className="sheet-go" onClick={() => (touch ? camera : picker).current?.click()}>
            <svg width="22" height="19" viewBox="0 0 48 40" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="4" strokeLinejoin="round">
              <path d="M8 9h7l3-6h12l3 6h7a5 5 0 0 1 5 5v18a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5V14a5 5 0 0 1 5-5Z" />
              <circle cx="24" cy="22.5" r="7.5" />
            </svg>
            {touch ? 'Take a photo of yours' : 'Use your schematic'}
          </button>
          <button className="sheet-go sheet-connect" onClick={onConnect}>
            <ConnectIcon />
            Connect modules
          </button>
          <span className="sheet-hint">
            {touch ? (
              <>
                or <button onClick={() => picker.current?.click()}>choose a picture</button>
              </>
            ) : (
              'or drop it here'
            )}
            , or <button onClick={onDraw}>draw it</button>
          </span>
          {!touch && <span className="sheet-files">LTspice, KiCad and SPICE netlist files open too, read without AI.</span>}
        </div>
        {drop.over && <div className="sheet-drop">Let go to open it</div>}
        <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={pick} />
        <input ref={picker} type="file" accept={OPEN_ACCEPT} multiple hidden onChange={pick} />
      </div>
      </div>

      <div className="stage-link" aria-hidden="true">
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 10h11m-4.5-4.5L15 10l-4.5 4.5" />
        </svg>
      </div>

      <div className="stage-board" role="img" aria-label="A breadboard being built step by step">
        {board}
      </div>
    </div>
  );
}
