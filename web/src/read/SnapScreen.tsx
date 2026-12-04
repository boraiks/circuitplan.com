import { useEffect, useRef, useState } from 'react';
import { readSchematic } from '../../../core/src/read-flow.ts';
import type { ReadStep } from '../../../core/src/read-flow.ts';
import { ReadingError } from '../../../core/src/reading.ts';
import type { ReadingResult } from '../../../core/src/reading.ts';
import { catalog } from '../data.ts';
import { useImageDrop } from './drop.ts';
import { rotateImage } from './image.ts';
import type { PreparedImage } from './image.ts';
import { PastePanel } from './PastePanel.tsx';
import { checkPhoto } from './quality.ts';
import { findReaders, ReadFailed } from './reader.ts';
import type { Readers } from './reader.ts';
import type { ReadError } from '../../../server/protocol.ts';

interface Props {
  photo: PreparedImage;
  imageError: string;
  onImage: (file: File) => void;
  // Copy prompt mode is open.
  pasting: boolean;
  onPasting: (on: boolean) => void;
  // demo: the result is the example circuit, not what is in the photo.
  onRead: (result: ReadingResult, demo: boolean) => void;
}

type Phase = 'idle' | ReadStep | 'done';

const STEPS: Record<ReadStep, string> = {
  reading: 'Reading the schematic',
  checking: 'Checking parts and pins against our parts list',
  rereading: 'Some spots are unclear, so looking closer',
  comparing: 'Comparing the reads',
};
const ORDER: ReadStep[] = ['reading', 'checking', 'rereading', 'comparing'];

const UNREADABLE = "Couldn't make out a schematic in this photo. Try a sharper, straighter photo with the whole circuit in view, or a screenshot.";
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
// the second choice. The steps shown are
// the real ones: the reader (a vision model, or the demo) reads the picture, the answer is
// checked against the verified catalog here in the browser, and only if something was
// unclear is it read a second time and the two reads compared.
export function SnapScreen({ photo, imageError, onImage, pasting, onPasting, onRead }: Props) {
  const [phase, setPhase] = useState<Phase>('idle');
  const [twice, setTwice] = useState(false);
  const [told, setTold] = useState(false);
  const [error, setError] = useState('');
  // Undefined while the site is being asked if its reader is on.
  const [readers, setReaders] = useState<Readers | undefined>();
  // Advice on the photo; undefined while it is being looked at.
  const [advice, setAdvice] = useState<string[] | undefined>();
  const abort = useRef<AbortController | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const drop = useImageDrop(onImage);

  // A new photo starts over; leaving the screen stops a reading in progress.
  useEffect(() => {
    abort.current?.abort();
    setPhase('idle');
    setError('');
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
      onImage(new File([await rotateImage(photo)], 'schematic.png', { type: 'image/png' }));
    } catch {
      setError("That image couldn't be turned.");
    }
  };

  const read = async () => {
    if (!readers) return;
    const ctrl = new AbortController();
    abort.current = ctrl;
    setError('');
    setTwice(false);
    const at = (step: ReadStep) => {
      if (ctrl.signal.aborted) return;
      if (step === 'rereading') setTwice(true);
      setPhase(step);
    };
    const { first, twin, second } = readers;
    try {
      const result = await readSchematic(
        {
          first: () => first.read(photo, ctrl.signal),
          twin: twin && (() => twin.read(photo, ctrl.signal)),
          second: second && (() => second.read(photo, ctrl.signal)),
          photo: first.demo ? undefined : photo,
        },
        catalog,
        at,
      );
      if (ctrl.signal.aborted) return;
      // Long enough for the last step to register; checking and comparing are instant.
      setPhase('done');
      await new Promise((r) => setTimeout(r, 450));
      if (!ctrl.signal.aborted) onRead(result, first.demo);
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
      setPhase('idle');
      setError(
        e instanceof ReadingError ? UNREADABLE : e instanceof ReadFailed ? FAILED[e.why] : 'Reading failed. Check your connection and try again.',
      );
    }
  };

  const cancel = () => {
    abort.current?.abort();
    setPhase('idle');
  };

  const demo = !!readers?.first.demo;
  const shown = twice ? ORDER : ORDER.slice(0, 2);
  const now = phase === 'done' ? shown.length : ORDER.indexOf(phase as ReadStep);

  return (
    <main className="main snap">
      <section className={`panel photo-panel${drop.over ? ' over' : ''}`} aria-label="Your photo" {...drop.handlers}>
        <div className="photo-frame">
          <img src={photo.url} alt="Your schematic" className="photo" />
          <span className="scan-corners" aria-hidden="true" />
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
        <section className="panel step-panel">
          <div>
            <h1 className="part-title">Is the whole circuit in the picture?</h1>
          </div>

          {/* Only worth the space when there is something to do about it. */}
          {!!advice?.length && (
            <ul className="photo-advice">
              {advice.map((a) => (
                <li key={a}>{a}</li>
              ))}
            </ul>
          )}

          {phase !== 'idle' && (
            <ol className="read-steps" aria-live="polite">
              {shown.map((step, i) => (
                <li key={step} data-state={i < now ? 'done' : i === now ? 'now' : 'todo'}>
                  {STEPS[step]}
                </li>
              ))}
            </ol>
          )}

          {(error || imageError) && (
            <div className="field-error" role="alert">
              {error || imageError}
            </div>
          )}

          <div className="snap-actions">
            {phase === 'idle' ? (
              <button className="btn next" disabled={!readers} onClick={demo ? () => onPasting(true) : read}>
                {demo ? 'Read with my AI chat' : 'Read this schematic'}
              </button>
            ) : (
              <button className="btn" onClick={cancel} disabled={phase === 'done'}>
                Cancel
              </button>
            )}
          </div>
          {readers && !demo && (
            <div className="detail photo-note">
              Your photo is sent only to be read. CircuitPlan doesn't keep it.{' '}
              {told ? (
                <span role="status">Claude, an AI by Anthropic, reads it. Anthropic normally deletes it within 30 days and doesn't train on it.</span>
              ) : (
                <button onClick={() => setTold(true)}>Who reads it?</button>
              )}
            </div>
          )}
          <div className="snap-links">
            <button onClick={rotate} disabled={phase !== 'idle'}>
              Rotate
            </button>
            <button onClick={() => picker.current?.click()} disabled={phase !== 'idle'}>
              Choose another
            </button>
            <button onClick={demo ? read : () => onPasting(true)} disabled={phase !== 'idle' || !readers}>
              {demo ? 'Show a demo with the example' : 'Read with my AI chat'}
            </button>
            <input
              ref={picker}
              type="file"
              accept="image/*"
              hidden
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) onImage(file);
              }}
            />
          </div>
        </section>
      )}
    </main>
  );
}
