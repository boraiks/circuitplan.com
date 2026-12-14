import { useEffect, useRef, useState } from 'react';
import { readSchematic } from '../../../core/src/read-flow.ts';
import type { ReadStep } from '../../../core/src/read-flow.ts';
import { NotSchematicError, ReadingError } from '../../../core/src/reading.ts';
import type { ReadingResult } from '../../../core/src/reading.ts';
import { catalog } from '../data.ts';
import { SOURCE_URL, TO_GITHUB } from '../Footer.tsx';
import { SPONSOR_PAGE } from '../sponsors.ts';
import { OPEN_ACCEPT, useFileDrop } from './drop.ts';
import { givePhoto } from './give.ts';
import { rotateImage, turnImage } from './image.ts';
import type { PreparedImage } from './image.ts';
import { PastePanel } from './PastePanel.tsx';
import { useReadProgress } from './progress.ts';
import { checkPhoto } from './quality.ts';
import { findReaders, ReadFailed } from './reader.ts';
import type { Readers } from './reader.ts';
import type { ReadError } from '../../../server/protocol.ts';

interface Props {
  photo: PreparedImage;
  imageError: string;
  // A new picture, or a schematic file instead.
  onFiles: (files: File[]) => void;
  // Copy prompt mode is open.
  pasting: boolean;
  onPasting: (on: boolean) => void;
  // demo: the result is the example circuit, not what is in the photo. upright: the photo
  // turned upright, where the page lay turned in it and was read that way.
  onRead: (result: ReadingResult, demo: boolean, upright?: PreparedImage) => void;
}

type Phase = 'idle' | ReadStep | 'done';

const STEPS: Record<ReadStep, string> = {
  reading: 'Reading your schematic',
  checking: 'Checking the parts',
  turning: 'The page lies turned, reading it upright',
  rereading: 'Some spots are unclear, looking closer',
  comparing: 'Comparing the reads',
};

const UNREADABLE = "Couldn't make out a schematic in this photo. Try a sharper, straighter photo with the whole circuit in view, or a screenshot.";
const NOT_SCHEMATIC = "This doesn't look like a schematic. Take a photo of the circuit drawing on your lab sheet.";
const FAILED: Record<ReadError, string> = {
  off: 'Reading is off right now. Read it with your own AI chat instead.',
  limit: "Today's free reads are used up. Read it with your own AI chat instead, or come back tomorrow.",
  busy: 'The reader is busy. Try again in a minute.',
  unreadable: UNREADABLE,
  'bad-request': "This photo couldn't be sent. Try another one.",
  failed: 'Reading failed. Try again, or read it with your own AI chat.',
};

// Stage 1, Snap: the photo the student chose, and one button to read it. Where the site's own
// reader is off, that button opens copy prompt mode (PastePanel.tsx) and the demo reading is
// the second choice. The step shown is the real one: the reader (a vision model, or the demo)
// reads the picture, the answer is checked against the verified catalog here in the browser, and
// only if something was unclear is it read again and the reads compared.
export function SnapScreen({ photo, imageError, onFiles, pasting, onPasting, onRead }: Props) {
  const [phase, setPhase] = useState<Phase>('idle');
  const percent = useReadProgress(phase);
  const [told, setTold] = useState(false);
  // Asked for every photo anew.
  const [give, setGive] = useState(false);
  const [error, setError] = useState('');
  // Undefined while the site is being asked if its reader is on.
  const [readers, setReaders] = useState<Readers | undefined>();
  // Advice on the photo; undefined while it is being looked at.
  const [advice, setAdvice] = useState<string[] | undefined>();
  const abort = useRef<AbortController | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const drop = useFileDrop(onFiles);

  // A new photo starts over; leaving the screen stops a reading in progress.
  useEffect(() => {
    abort.current?.abort();
    setPhase('idle');
    setError('');
    setGive(false);
  }, [photo]);
  useEffect(() => () => abort.current?.abort(), []);

  useEffect(() => {
    let gone = false;
    findReaders().then((r) => !gone && setReaders(r));
    return () => {
      gone = true;
    };
  }, []);

  useEffect(() => {
    let gone = false;
    setAdvice(undefined);
    checkPhoto(photo)
      .then((found) => !gone && setAdvice(found))
      .catch(() => !gone && setAdvice([]));
    return () => {
      gone = true;
    };
  }, [photo]);

  const rotate = async () => {
    try {
      onFiles([new File([await rotateImage(photo)], 'schematic.png', { type: 'image/png' })]);
    } catch {
      setError("That image couldn't be turned.");
    }
  };

  const read = async () => {
    if (!readers) return;
    const ctrl = new AbortController();
    abort.current = ctrl;
    setError('');
    const at = (step: ReadStep) => {
      if (!ctrl.signal.aborted) setPhase(step);
    };
    const { orient, first, twin, second } = readers;
    const readersOf = (picture: PreparedImage) => ({
      first: () => first.read(picture, ctrl.signal),
      twin: twin && (() => twin.read(picture, ctrl.signal)),
      second: second && (() => second.read(picture, ctrl.signal)),
      photo: first.demo ? undefined : picture,
    });
    // The photo turned upright, when the page lay turned in it.
    let upright: PreparedImage | undefined;
    try {
      const result = await readSchematic(
        {
          ...readersOf(photo),
          orient: orient && !first.demo ? () => orient.read(photo, ctrl.signal) : undefined,
          turned: first.demo ? undefined : async (turn) => readersOf((upright = await turnImage(photo, turn))),
        },
        catalog,
        at,
      );
      const shown = (result.turn && upright) || photo;
      const drop = () => shown !== photo && URL.revokeObjectURL(shown.url);
      if (upright && shown !== upright) URL.revokeObjectURL(upright.url);
      if (ctrl.signal.aborted) return drop();
      if (give && !first.demo) void givePhoto(shown, result.circuit);
      // Long enough for the last step to register; checking and comparing are instant.
      setPhase('done');
      await new Promise((r) => setTimeout(r, 450));
      if (!ctrl.signal.aborted) onRead(result, first.demo, shown === photo ? undefined : shown);
      else drop();
    } catch (e) {
      if (upright) URL.revokeObjectURL(upright.url);
      if ((e as Error).name === 'AbortError') return;
      if (give && !first.demo && (e instanceof ReadingError || (e instanceof ReadFailed && e.why === 'unreadable'))) void givePhoto(photo, undefined);
      setPhase('idle');
      setError(
        e instanceof NotSchematicError ? NOT_SCHEMATIC : e instanceof ReadingError ? UNREADABLE : e instanceof ReadFailed ? FAILED[e.why] : 'Reading failed. Check your connection and try again.',
      );
    }
  };

  const cancel = () => {
    abort.current?.abort();
    setPhase('idle');
  };

  const demo = !!readers?.first.demo;

  return (
    <main className="main snap">
      <section className={`panel photo-panel${drop.over ? ' over' : ''}`} aria-label="Your photo" {...drop.handlers}>
        <div className="photo-frame">
          <img src={photo.url} alt="Your schematic" className="photo" />
          <span className="scan-corners" aria-hidden="true" />
        </div>
        {/* They keep their place while they are out of use, so that the photo doesn't jump. */}
        <div className="photo-tools" data-off={phase !== 'idle' || pasting ? '' : undefined}>
          <button onClick={rotate}>
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
              <path d="M13 8a5 5 0 1 1-1.6-3.7M11.6 1.6v2.9H8.7" />
            </svg>
            Rotate
          </button>
          <button onClick={() => picker.current?.click()}>
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
              <path d="M2 3.5h12v9H2zM2 10.5l3.4-3 2.6 2.2 2.4-1.8 3.6 2.8" />
            </svg>
            Change
          </button>
          <input
            ref={picker}
            type="file"
            accept={OPEN_ACCEPT}
            multiple
            hidden
            onChange={(e) => {
              const files = [...(e.target.files ?? [])];
              e.target.value = '';
              if (files.length) onFiles(files);
            }}
          />
        </div>
        {phase !== 'idle' && (
          <div className="scan" aria-hidden="true">
            <span className="scan-line" />
          </div>
        )}
      </section>
      {pasting ? (
        <section className="panel step-panel">
          <PastePanel key={photo.url} photo={photo} onRead={(result) => onRead(result, false)} onBack={() => onPasting(false)} />
          {imageError && (
            <div className="field-error" role="alert">
              {imageError}
            </div>
          )}
        </section>
      ) : (
        <section className="panel step-panel snap-panel">
          {phase === 'idle' ? (
            <>
              <h1 className="part-title">Is the whole circuit in it?</h1>
              {/* Only worth the space when there is something to do about it. */}
              {advice?.[0] && <div className="photo-advice">{advice[0]}</div>}
              {(error || imageError) && (
                <div className="field-error" role="alert">
                  {error || imageError}
                </div>
              )}
              {error === FAILED.limit && (
                <p className="snap-sponsor">
                  Sponsors raise this limit.{' '}
                  <a href={SPONSOR_PAGE} target="_blank" rel="noopener">
                    Sponsor
                  </a>
                </p>
              )}
              <div className="snap-actions">
                <button className="btn next" disabled={!readers} onClick={demo ? () => onPasting(true) : read}>
                  {demo ? 'Read with my AI chat' : 'Read this schematic'}
                </button>
                {error && !demo && (
                  <button className="btn" onClick={() => onPasting(true)}>
                    Read with my AI chat
                  </button>
                )}
              </div>
              {readers?.keep && !demo && (
                <label className="snap-keep">
                  <input type="checkbox" checked={give} onChange={(e) => setGive(e.target.checked)} />
                  Keep my photo to improve CircuitPlan
                </label>
              )}
              <div className="detail snap-note">
                {demo ? (
                  <button onClick={read}>Show a demo with the example</button>
                ) : told ? (
                  <span role="status">
                    An AI reads it. It is normally deleted within 30 days and not used for training.{' '}
                    <a href={`${SOURCE_URL}#privacy`} {...TO_GITHUB}>
                      Privacy
                    </a>{' '}
                    <button onClick={() => onPasting(true)}>Use my own AI chat</button>
                  </span>
                ) : (
                  <>
                    {give ? 'Kept for a year. Hide any names.' : "We don't keep your photo."} <button onClick={() => setTold(true)}>Who reads it?</button>
                  </>
                )}
              </div>
            </>
          ) : (
            <div className="snap-reading">
              <p className="reading-now" role="status" data-state={phase}>
                {phase === 'done' ? 'Done' : STEPS[phase]}
              </p>
              <div className="read-progress" role="progressbar" aria-label="Reading" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
                <span style={{ width: `${percent}%` }} />
              </div>
              <p className="detail">
                <strong className="read-percent">{percent}%</strong> · Usually about a minute. Keep this page open.
              </p>
              <button className="btn" onClick={cancel} disabled={phase === 'done'}>
                Cancel
              </button>
            </div>
          )}
        </section>
      )}
    </main>
  );
}
